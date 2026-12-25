#!/usr/bin/env node
/* Build one Supabase-ready food catalog migration in precedence order. */
import fs from 'node:fs';

const root = new URL('..', import.meta.url).pathname;
const files = [
  ['000_base.sql', 'Base tables and legacy seed data'],
  ['foods_catalog_v2.sql', 'Food metadata and recipe columns'],
  ['foods_catalog_usda_expansion.generated.sql', 'USDA ingredient/prepared-food records'],
  ['foods_recipe_catalog_expansion.sql', 'First standard recipe catalog; recipe rows override same-name USDA rows'],
  ['foods_recipe_catalog_expansion_2.sql', 'Second standard recipe catalog'],
  ['recommendation_learning.sql', 'Recommendation feedback loop and ranking events'],
];
const clean = source => source
  .replace(/^begin;\s*$/gim, '')
  .replace(/^commit;\s*$/gim, '')
  .trim();
const sections = files.map(([name, title]) => {
  const path = new URL(`../sql/${name}`, import.meta.url);
  if (!fs.existsSync(path)) throw new Error(`Missing ${path.pathname}`);
  return `-- ===== ${title}: ${name} =====\n${clean(fs.readFileSync(path, 'utf8'))}`;
});
const output = new URL('../sql/foods_catalog_complete.sql', import.meta.url);
fs.writeFileSync(output, `-- Complete food catalog migration for Supabase.\n-- Later recipe sections intentionally override same-name USDA rows.\nbegin;\n\n${sections.join('\n\n')}\n\ncommit;\n`);
console.log(`Wrote ${files.length} sections to ${output.pathname}`);
