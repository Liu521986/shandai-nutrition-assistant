#!/usr/bin/env node
/*
 * Build a reviewable foods import from USDA FoodData Central records.
 * Usage: node scripts/build-foods-import.mjs fdc-records.json foods-import.sql
 *
 * Every training row requires a numeric GI. Values without a direct matching GI study
 * must be explicitly marked estimated and include the derivation in gi_note.
 */
import fs from 'node:fs';

const [inputPath, outputPath = 'foods-import.sql'] = process.argv.slice(2);
if (!inputPath) throw new Error('Usage: node scripts/build-foods-import.mjs fdc-records.json [foods-import.sql]');
const records = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
if (!Array.isArray(records)) throw new Error('Input must be a JSON array.');

const esc = value => String(value ?? '').replaceAll("'", "''");
const sqlText = value => `'${esc(value)}'`;
const json = value => `${sqlText(JSON.stringify(value ?? []))}::jsonb`;
const required = ['name', 'dish_category', 'diet_type', 'base_weight', 'carbs', 'sodium', 'calories', 'source_name', 'source_url', 'source_record_id', 'source_confidence', 'nutrition_basis'];
const canonicalNames = new Set(records.map(row => row?.name));
if (canonicalNames.size !== records.length) throw new Error('Duplicate or missing canonical name.');
const sourceRecordIds = new Set();
const seenAliases = new Map();
const rows = records.map((row, index) => {
  for (const field of required) if (row[field] === undefined || row[field] === null || row[field] === '') throw new Error(`Row ${index + 1}: missing ${field}`);
  if (!['主食', '热菜', '凉菜', '汤羹', '小食', '小吃'].includes(row.dish_category)) throw new Error(`Row ${row.name}: invalid dish category`);
  if (sourceRecordIds.has(String(row.source_record_id))) throw new Error(`Duplicate source record: ${row.source_record_id}`);
  sourceRecordIds.add(String(row.source_record_id));
  if (!['high', 'medium', 'low', 'unverified'].includes(row.source_confidence)) throw new Error(`Row ${row.name}: invalid confidence`);
  if (!['per_100g_edible', 'per_serving', 'recipe_estimate'].includes(row.nutrition_basis)) throw new Error(`Row ${row.name}: invalid nutrition basis`);
  if (!Array.isArray(row.cooking_methods) || !Array.isArray(row.basic_tastes) || !Array.isArray(row.flavor_profiles) || !Array.isArray(row.aliases ?? []) || !Array.isArray(row.ingredients ?? []) || !Array.isArray(row.suitable_meals ?? [])) throw new Error(`Row ${row.name}: expected arrays for food metadata`);
  for (const field of ['base_weight', 'carbs', 'sodium', 'calories', 'protein', 'fat', 'fiber', 'potassium']) {
    if (row[field] !== null && row[field] !== undefined && (!Number.isFinite(Number(row[field])) || Number(row[field]) < (field === 'base_weight' ? Number.EPSILON : 0))) throw new Error(`Row ${row.name}: invalid ${field}`);
  }
  for (const alias of row.aliases ?? []) {
    if (!alias || alias === row.name) throw new Error(`Row ${row.name}: empty or self alias`);
    const previous = seenAliases.get(alias);
    if (previous) throw new Error(`Duplicate alias: ${alias} (${previous}, ${row.name})`);
    if (canonicalNames.has(alias)) throw new Error(`Alias collides with canonical name: ${alias}`);
    seenAliases.set(alias, row.name);
  }
  if (row.gi_value === null || row.gi_value === undefined || !Number.isFinite(Number(row.gi_value))) throw new Error(`Row ${row.name}: GI value is required for training data`);
  if (!['measured', 'representative', 'estimated'].includes(row.gi_evidence ?? 'unknown')) throw new Error(`Row ${row.name}: GI training evidence must be measured, representative, or estimated`);
  if (!row.gi_note) throw new Error(`Row ${row.name}: GI evidence note is required`);
  if (row.gi_value < 0 || row.gi_value > 150) throw new Error(`Row ${row.name}: invalid GI`);
  if (!row.gi_source_name || !row.gi_source_url) throw new Error(`Row ${row.name}: GI source required`);
  return `  (${[
    sqlText(row.name), sqlText(row.dish_category), json(row.cooking_methods), sqlText(row.diet_type), row.gi_index ? sqlText(row.gi_index) : 'null',
    row.base_weight, row.carbs, row.sodium, row.protein ?? 'null', row.calories, row.fat ?? 'null',
    row.fiber ?? 'null', row.potassium ?? 'null', json(row.basic_tastes), json(row.flavor_profiles),
    json(row.aliases), json(row.ingredients), json(row.suitable_meals), sqlText(row.source_name),
    sqlText(row.source_url), sqlText(row.source_record_id), sqlText(row.source_confidence), sqlText(row.nutrition_basis), row.gi_value ?? 'null',
    row.gi_source_name ? sqlText(row.gi_source_name) : 'null', row.gi_source_url ? sqlText(row.gi_source_url) : 'null', sqlText(row.gi_evidence ?? 'unknown'), row.gi_note ? sqlText(row.gi_note) : 'null', 'current_date',
  ].join(', ')})`;
});
const sql = `-- USDA FoodData Central SR Legacy food facts, CC0. Values are per 100 g edible portion.\n-- GI values are direct measurements, representative values, or explicitly derived proxies;
-- estimated values must not be presented as direct clinical measurements.
\nbegin;\n\ninsert into public.foods (name,dish_category,cooking_methods,diet_type,gi_index,base_weight,carbs,sodium,protein,calories,fat,fiber,potassium,basic_tastes,flavor_profiles,aliases,ingredients,suitable_meals,source_name,source_url,source_record_id,source_confidence,nutrition_basis,gi_value,gi_source_name,gi_source_url,gi_evidence,gi_note,verified_at)
\nvalues\n${rows.join(',\n')}\non conflict (name) do update set\n  aliases = excluded.aliases, ingredients = excluded.ingredients, suitable_meals = excluded.suitable_meals,\n  dish_category = excluded.dish_category, cooking_methods = excluded.cooking_methods, diet_type = excluded.diet_type,\n  gi_index = excluded.gi_index, base_weight = excluded.base_weight, carbs = excluded.carbs, sodium = excluded.sodium,\n  protein = excluded.protein, calories = excluded.calories, fat = excluded.fat, fiber = excluded.fiber, potassium = excluded.potassium,\n  basic_tastes = excluded.basic_tastes, flavor_profiles = excluded.flavor_profiles,\n  source_name = excluded.source_name, source_url = excluded.source_url, source_record_id = excluded.source_record_id,\n  source_confidence = excluded.source_confidence, nutrition_basis = excluded.nutrition_basis,\n  gi_value = excluded.gi_value, gi_source_name = excluded.gi_source_name, gi_source_url = excluded.gi_source_url,
gi_evidence = excluded.gi_evidence, gi_note = excluded.gi_note,
\n  verified_at = current_date;\n\ncommit;\n`;
fs.writeFileSync(outputPath, sql);
console.log(`Wrote ${rows.length} reviewed rows to ${outputPath}`);
