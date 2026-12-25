const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const ts = require('typescript');
const moduleExports = {};
const source = fs.readFileSync(path.join(__dirname, '../src/lib/leftover-learning.ts'), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
vm.runInNewContext(code, { exports: moduleExports, Map, Math });
const { summarizeLeftovers } = moduleExports;
const row = (id, dish, type, servedG, remainingG, reason = '') => ({ id, date: '2026-05-10', dish, person: '我', type, servedG, remainingG, reason, confidence: 'manual' });
test('learns from edible leftovers only and separates other waste categories', () => {
  const result = summarizeLeftovers([
    row('1', '米饭', 'uneaten', 200, 80, 'portion'),
    row('2', '米饭', 'uneaten', 200, 60, 'portion'),
    row('3', '米饭', 'uneaten', 200, 40, 'taste'),
    row('4', '青菜', 'not_served', 0, 100),
    row('5', '鱼', 'inedible', 0, 30),
    row('6', '牛奶', 'spoiled', 0, 200),
  ]);
  assert.equal(result.dishes.length, 1);
  assert.equal(result.dishes[0].ratio, 0.3);
  assert.equal(result.dishes[0].count, 3);
  assert.equal(result.categories.not_served, 1);
  assert.equal(result.categories.uneaten, 3);
  assert.equal(result.categories.inedible, 1);
  assert.equal(result.categories.spoiled, 1);
  assert.equal(result.edibleWasteG, 180);
});
test('does not learn invalid portions or zero servings', () => {
  const result = summarizeLeftovers([row('1', '菜', 'uneaten', 100, 150), row('2', '菜', 'uneaten', 0, 0)]);
  assert.equal(result.dishes.length, 0);
  assert.equal(result.edibleWasteG, 0);
});
