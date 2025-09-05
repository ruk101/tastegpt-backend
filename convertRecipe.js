const fs = require('fs');
const csv = require('csv-parser');

const results = [];
let limit = 300; // Adjust as needed

fs.createReadStream('RAW_recipes.csv')
  .pipe(csv())
  .on('data', (data) => {
    try {
      // Parse and push only if steps and ingredients exist
      const steps = JSON.parse(data.steps.replace(/'/g, '"'));
      const ingredients = JSON.parse(data.ingredients.replace(/'/g, '"'));
      const tags = data.tags ? JSON.parse(data.tags.replace(/'/g, '"')) : [];

      results.push({
        id: data.id,
        name: data.name,
        minutes: Number(data.minutes),
        ingredients,
        steps,
        tags,
        nutrition: JSON.parse(data.nutrition.replace(/'/g, '"')),
        description: data.description,
      });
    } catch (e) {
      // Skip any rows with JSON parse errors
    }
  })
  .on('end', () => {
    fs.writeFileSync('recipes.json', JSON.stringify(results, null, 2));
    console.log(`✅ Successfully converted ${results.length} recipes to recipes.json`);
  });
