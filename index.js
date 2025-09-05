
const express = require("express");
const cors = require("cors");
const OpenAI = require("openai");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const fs = require("fs");
const path = require("path");
const mysql = require("mysql2/promise");
require("dotenv").config();

let localRecipes = [];
try {
  localRecipes = require("./recipes.json");
} catch (e) {
  console.warn("recipes.json not found, /api/local-recipes will be empty.");
}

const app = express();
app.use(cors());
app.use(express.json());

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });


let pool;
(async () => {
  pool = await mysql.createPool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    connectionLimit: 10,
    charset: "utf8mb4",
  });
  console.log("MySQL pool created");
})().catch((err) => {
  console.error("MySQL pool error:", err);
  process.exit(1);
});

function signToken(payload) {
  return jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: "7d" });
}

function authMiddleware(req, res, next) {
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;
  if (!token) return res.status(401).json({ message: "Missing token" });
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = decoded;
    next();
  } catch (err) {
    return res.status(401).json({ message: "Invalid or expired token" });
  }
}


// Register
app.post("/auth/register", async (req, res) => {
  try {
    const { name, email, password } = req.body || {};
    if (!name || !email || !password) {
      return res.status(400).json({ message: "name, email and password are required" });
    }

    const emailNorm = String(email).toLowerCase().trim();

  
    const [rows] = await pool.query("SELECT id FROM users WHERE email = ?", [emailNorm]);
    if (rows.length > 0) return res.status(400).json({ message: "User already exists" });

    // Hash and insert
    const hashed = await bcrypt.hash(password, 10);
    const [result] = await pool.query(
      "INSERT INTO users (name, email, password) VALUES (?, ?, ?)",
      [name.trim(), emailNorm, hashed]
    );

    const userId = result.insertId.toString();
    const token = signToken({ id: userId, email: emailNorm });

    return res.json({ token, user: { id: userId, name: name.trim(), email: emailNorm } });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Server error" });
  }
});

// Login
app.post("/auth/login", async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ message: "email and password are required" });
    }

    const emailNorm = String(email).toLowerCase().trim();
    const [rows] = await pool.query(
      "SELECT id, name, email, password FROM users WHERE email = ?",
      [emailNorm]
    );
    if (rows.length === 0) return res.status(400).json({ message: "Invalid credentials" });

    const user = rows[0];
    const ok = await bcrypt.compare(password, user.password);
    if (!ok) return res.status(400).json({ message: "Invalid credentials" });

    const token = signToken({ id: String(user.id), email: user.email });
    return res.json({ token, user: { id: String(user.id), name: user.name, email: user.email } });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Server error" });
  }
});


app.get("/auth/me", authMiddleware, async (req, res) => {
  try {
    const [rows] = await pool.query(
      "SELECT id, name, email, created_at FROM users WHERE id = ?",
      [req.user.id]
    );
    if (rows.length === 0) return res.status(404).json({ message: "User not found" });

    const u = rows[0];
    res.json({
      user: {
        id: String(u.id),
        name: u.name,
        email: u.email,
        createdAt: u.created_at,
      },
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Server error" });
  }
});


app.post("/api/generate", async (req, res) => {
  const { userInput } = req.body;
  if (!userInput) return res.status(400).json({ error: "userInput is required" });

  try {
    const response = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      temperature: 0.9,
      top_p: 0.9,
      presence_penalty: 0.4,
      frequency_penalty: 0.2,
      messages: [
        {
          role: "system",
          content:
            "You are a culinary assistant. Generate a NEW, detailed recipe strictly tailored to the user's request. Always return a recipe with title, ingredients, and step-by-step method.",
        },
        { role: "user", content: userInput },
      ],
    });

    const recipe = response.choices?.[0]?.message?.content?.trim() || "Could not generate recipe.";
    res.json({ recipe });
  } catch (error) {
    console.error("Error in /api/generate:", error.message || error);
    res.status(500).json({ recipe: "Sorry, something went wrong while generating your recipe." });
  }
});

app.get("/api/local-recipes", (req, res) => {
  const { keyword, limit } = req.query;
  let filtered = localRecipes;

  if (keyword) {
    const kw = String(keyword).toLowerCase();
    filtered = filtered.filter((r) => {
      return (
        r.name?.toLowerCase().includes(kw) ||
        (Array.isArray(r.ingredients) && r.ingredients.some((ing) => String(ing).toLowerCase().includes(kw))) ||
        (Array.isArray(r.tags) && r.tags.some((tag) => String(tag).toLowerCase().includes(kw)))
      );
    });
  }

  const result = limit ? filtered.slice(0, parseInt(limit)) : filtered.slice(0, 10);
  res.json({ recipes: result });
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`TasteGPT server running on http://localhost:${PORT}`);
});
