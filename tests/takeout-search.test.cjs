const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
const moduleExports = {};
const js = ts.transpileModule(fs.readFileSync(path.join(root, 'src/lib/takeout-search.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
vm.runInNewContext(js, { exports: moduleExports, require: () => ({}), console });
const { filterTakeoutSearch, mapDishTags } = moduleExports;
const dish = name => ({ name });
const store = (name, dishes) => ({ name, dishes });

test('dish query excludes unrelated tags from broad nearby POI results', () => {
  const results = filterTakeoutSearch([
    store('烤鸭店', [dish('北京烤鸭')]),
    store('轻食餐厅', [dish('鸡肉沙拉'), dish('烤鸭')]),
  ], '沙拉');
  assert.equal(results.length, 1);
  assert.equal(results[0].name, '轻食餐厅');
  assert.deepEqual(results[0].dishes.map(item => item.name), ['鸡肉沙拉']);
});

test('store-name query retains the restaurant but does not list unmatched dishes', () => {
  const results = filterTakeoutSearch([store('虎头军煎饼', [dish('烤鸭煎饼'), dish('豆浆')])], '虎头军');
  assert.equal(results.length, 1);
  assert.deepEqual(results[0].dishes, []);
});

test('POI tags preserve compound dish names and discard unsupported fillings at pancake shops', () => {
  assert.equal(JSON.stringify(mapDishTags('烤鸭,烤鸭煎饼,鸡蛋,鸡蛋煎饼,手抓饼', '虎头军煎饼')), JSON.stringify(['烤鸭煎饼', '鸡蛋煎饼', '手抓饼']));
});

test('generic food categories from POI tags are not presented as specific products', () => {
  assert.equal(JSON.stringify(mapDishTags('汉堡,香辣鸡腿堡,炸鸡,吮指原味鸡,披萨,超级至尊披萨,寿司,三文鱼寿司', '肯德基')),
    JSON.stringify(['香辣鸡腿堡', '吮指原味鸡', '超级至尊披萨', '三文鱼寿司']));
});

test('generic cuisine labels are not presented as dishes', () => {
  assert.equal(JSON.stringify(mapDishTags('美食,特色菜,招牌牛肉面,沙拉', '普通餐厅')), JSON.stringify(['招牌牛肉面']));
});
