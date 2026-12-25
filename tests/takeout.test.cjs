const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
function load(file) {
  const exports = {};
  const js = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  vm.runInNewContext(js, { exports, require: name => name === './recommendation' ? load('src/lib/recommendation.ts') : require(name), Date, URL, URLSearchParams, console });
  return exports;
}
const alg = load('src/lib/recommendation.ts'), takeout = load('src/lib/takeout.ts'), intake = load('src/lib/intake-summary.ts');
const date = '2026-11-24', profile = { disease: 'diabetes', tastes: ['清淡'], favorite_foods: ['清蒸鱼'], carb_limit: 180, sodium_limit: 1800 };
const prefs = { ...takeout.DEFAULT_TAKEOUT_PREFERENCES, budget: 50 };
function dish(name, overrides = {}) { return { id: name, name, description: '', price: 20, portion: '一份', ingredients: [], ingredientsComplete: false, allergens: [], tastes: [], nutrition: takeout.emptyNutrients(), nutritionSource: 'unknown', nutritionNote: '', weightG: null, available: null, sourceUrl: null, fetchedAt: new Date().toISOString(), ...overrides }; }
function restaurant(dishes, overrides = {}) { return { id: 'r', name: '店', address: '', latitude: null, longitude: null, distanceM: 100, source: 'fixture', fetchedAt: new Date().toISOString(), dishes, mapUrl: null, meituanUrl: null, deliveryKnown: null, ...overrides }; }
function context(overrides = {}) { return { profile, meals: [], date, time: '中午', preferences: prefs, feedback: [], ...overrides }; }
test('menu parsing reads only explicit currency/price columns, not sales or recommendation counts', () => {
  const rows = takeout.parseMenuLines('招牌虾滑 ￥58\n华夫饼 | 28 | 推荐 30 次\n销量 99\n咖啡拿铁 | 未标价');
  assert.equal(JSON.stringify(rows.map(r => [r.name, r.price])), JSON.stringify([['招牌虾滑', 58], ['华夫饼', 28], ['销量 99', null], ['咖啡拿铁', null]]));
});
test('unknown nutrients remain null and client claims cannot upgrade evidence', () => {
  const d = takeout.normalizeDish({ name: '清炒菜心', nutritionSource: 'merchant', nutrition: { carbs_g: 0, sodium_mg: 0 } }, 'x', 'user');
  assert.equal(d.nutritionSource, 'estimated');
  assert.equal(d.nutrition.carbs_g, 0);
  assert.equal(takeout.normalizeDish({ name: '菜' }, 'x', 'user').nutrition.sodium_mg, null);
});
test('safe URLs reject insecure schemes, credentials, IP literals and unapproved Meituan hosts', () => {
  for (const url of ['http://example.com', 'javascript:alert(1)', 'https://a@b.com', 'https://127.0.0.1', 'https://meituan.com.evil.test']) assert.equal(takeout.safeLink(url, 'meituan'), null);
  assert.equal(takeout.safeLink('https://waimai.meituan.com/store/1', 'meituan'), 'https://waimai.meituan.com/store/1');
});
test('strict limits reject known over-budget dishes; unknown items are never called within budget', () => {
  const b = { carbs_g: 1, sodium_mg: 1, protein_g: null, calories: null };
  const items = [dish('高钠菜', { nutrition: b, nutritionSource: 'merchant' }), dish('信息未知')];
  const result = takeout.rankTakeout([restaurant(items)], context());
  assert.equal(result.ranked.length, 2);
  assert.ok(result.ranked.some(x => x.budgetStatus === 'label_within'));
  assert.ok(result.ranked.some(x => x.budgetStatus === 'unknown'));
  assert.match(result.ranked.find(x => x.budgetStatus === 'unknown').warnings.join(' '), /无法验证/);
  const strict = takeout.rankTakeout([restaurant(items)], context({ preferences: { ...prefs, strictNutrition: true } }));
  assert.equal(strict.ranked.length, 1);
  assert.equal(strict.ranked[0].dish.name, '高钠菜');
});
test('disease signals are cautious warnings and never infer low sodium or GI from dish names', () => {
  const r = takeout.rankTakeout([restaurant([dish('清蒸低钠鸡胸肉')])], context());
  assert.match(r.ranked[0].warnings.join(' '), /无法验证本餐碳水和钠额度/);
  assert.equal(r.ranked[0].budgetStatus, 'unknown');
});
test('unknown allergen composition and incomplete vegetarian menus are excluded under strict requirements', () => {
  const items = [dish('菜'), dish('花生豆腐', { ingredients: ['花生', '豆腐'], ingredientsComplete: true })];
  assert.equal(JSON.stringify(takeout.rankTakeout([restaurant(items)], context({ preferences: { ...prefs, allergens: ['花生'] } })).ranked.map(x => x.dish.name)), '[]');
  assert.equal(JSON.stringify(takeout.rankTakeout([restaurant(items)], context({ preferences: { ...prefs, vegetarian: true } })).ranked.map(x => x.dish.name)), JSON.stringify(['花生豆腐']));
});
test('confirmed per-item ingredients enable same-store plate combinations; guesses do not', () => {
  const items = [dish('杂粮饭', { ingredients: ['杂粮饭'], ingredientsComplete: true }), dish('清蒸鸡肉', { ingredients: ['鸡肉'], ingredientsComplete: true }), dish('西兰花', { ingredients: ['西兰花'], ingredientsComplete: true })];
  const ctx = context({ preferences: { ...prefs, budget: 70 } });
  assert.ok(takeout.buildTakeoutPlans(takeout.rankTakeout([restaurant(items)], ctx).ranked, ctx).length > 0);
  const guessed = items.map(i => ({ ...i, ingredientsComplete: false }));
  assert.equal(takeout.buildTakeoutPlans(takeout.rankTakeout([restaurant(guessed)], ctx).ranked, ctx).length, 0);
});
test('portion scaled known nutrition and prices stay in actual selling units', () => {
  const items = [dish('饭', { nutrition: { carbs_g: 40, sodium_mg: 100, protein_g: 5, calories: 200 }, nutritionSource: 'merchant' }), dish('菜', { nutrition: { carbs_g: 2, sodium_mg: 80, protein_g: 3, calories: 50 }, nutritionSource: 'merchant' })];
  const ctx = context({ preferences: { ...prefs, budget: 39 } });
  const result = takeout.rankTakeout([restaurant(items)], ctx);
  assert.equal(takeout.buildTakeoutPlans(result.ranked, ctx).length, 0);
});
test('unknown and estimated nutrients never become exact daily intake totals', () => {
  assert.equal(intake.sumIntake([{ carbs_g: 20 }, { carbs_g: null }], 'carbs_g').total, null);
  assert.equal(intake.sumIntake([{ carbs_g: 20, nutrition_source: 'estimated' }], 'carbs_g').exact, false);
  assert.equal(intake.sumIntake([{ carbs_g: 20, nutrition_source: 'unknown' }], 'carbs_g').exact, false);
  assert.equal(alg.calculateMealBudget([{ eaten_date: date, meal_time: '中午', carbs_g: 10, sodium_mg: 100, nutrition_source: 'estimated' }], profile, date, '中午').budget, undefined);
});
test('feedback dislikes, unavailable flags, radius, and user budget are applied before ranking', () => {
  const items = [dish('鸡肉', { price: 80 }), dish('鱼肉')];
  const feedback = [{ dish_key: 'r:鱼肉', food_name: '鱼肉', restaurant_id: 'r', preference: 'dislike', favorite: false, unavailable: false }];
  const result = takeout.rankTakeout([restaurant(items)], context({ feedback, preferences: { ...prefs, budget: 30 } }));
  assert.equal(result.ranked.length, 0);
});
test('disease-aware ranking penalizes diabetes and hypertension risk signals without inventing nutrients', () => {
  const items = [dish('甜辣炸鸡汉堡'), dish('清蒸鸡胸肉配西兰花'), dish('腊肉炒饭')];
  const diabetes = takeout.rankTakeout([restaurant(items)], context({ profile: { ...profile, disease: 'diabetes' } }));
  const hypertension = takeout.rankTakeout([restaurant(items)], context({ profile: { ...profile, disease: 'hypertension' } }));
  assert.ok(diabetes.ranked.find(x => x.dish.name === '甜辣炸鸡汉堡').warnings.some(w => /含糖|精制|煎炸/.test(w)));
  assert.ok(hypertension.ranked.find(x => x.dish.name === '腊肉炒饭').warnings.some(w => /重酱|腌制|加工肉/.test(w)));
  assert.equal(diabetes.ranked.find(x => x.dish.name === '清蒸鸡胸肉配西兰花').dish.nutrition.carbs_g, null);
});

test('recent high-risk patterns add cautious repetition warnings rather than changing recorded intake', () => {
  const meals = [
    { eaten_date: date, meal_time: '早上', food_name: '奶茶', carbs_g: 10, sodium_mg: 10, nutrition_source: 'merchant' },
    { eaten_date: '2026-11-22', meal_time: '中午', food_name: '可乐', carbs_g: 10, sodium_mg: 10, nutrition_source: 'merchant' },
  ];
  const result = takeout.rankTakeout([restaurant([dish('奶茶')])], context({ profile: { ...profile, disease: 'diabetes' }, meals }));
  assert.ok(result.ranked[0].warnings.some(w => /近7天已有多次含糖/.test(w)));
});
test('seven-day insight trends identify structural gaps and risk signals without treating them as nutrient measurements', () => {
  const meals = [
    { eaten_date: date, meal_time: '中午', food_name: '奶茶', carbs_g: null, sodium_mg: null },
    { eaten_date: '2026-11-22', meal_time: '中午', food_name: '可乐', carbs_g: null, sodium_mg: null },
    { eaten_date: '2026-11-21', meal_time: '晚上', food_name: '可乐', carbs_g: null, sodium_mg: null },
  ];
  const result = takeout.rankTakeout([restaurant([dish('鸡胸肉配西兰花')])], context({ meals }));
  assert.equal(result.insights.riskCounts.sugary, 3);
  assert.ok(result.insights.gaps.includes('vegetable'));
  assert.ok(result.insights.messages.some(message => /含糖线索较多/.test(message)));
  assert.ok(result.ranked[0].reasons.some(reason => /补足近7天/.test(reason)));
});

test('recommendation confidence reflects evidence coverage, while feedback can only adjust preference ranking', () => {
  const items = [dish('清蒸鸡胸肉'), dish('清蒸鸡胸肉配西兰花', { nutritionSource: 'merchant', nutrition: { carbs_g: 2, sodium_mg: 100, protein_g: 25, calories: 150 }, ingredients: ['鸡胸肉', '西兰花'], ingredientsComplete: true, available: true })];
  const result = takeout.rankTakeout([restaurant(items)], context({ feedback: [{ dish_key: 'r:清蒸鸡胸肉', food_name: '清蒸鸡胸肉', restaurant_id: 'r', preference: 'like', favorite: true, unavailable: false }] }));
  const sparse = result.ranked.find(item => item.dish.name === '清蒸鸡胸肉');
  const supported = result.ranked.find(item => item.dish.name.includes('西兰花'));
  assert.ok(supported.confidence > sparse.confidence);
  assert.ok(sparse.breakdown.preference > 0);
  assert.equal(sparse.budgetStatus, 'unknown');
});

test('only unique exact standard-food matches produce clearly marked portion estimates', () => {
  const source = [restaurant([dish('清蒸鱼'), dish('清蒸低钠鸡胸肉'), dish('米饭')])];
  const foods = [
    { name: '清蒸鱼', base_weight: 100, carbs: 0, sodium: 120, protein: 18, calories: 105 },
    { name: '米饭', base_weight: 100, carbs: 25, sodium: 2, protein: 2.6, calories: 116 },
    { name: '米饭', base_weight: 100, carbs: 26, sodium: 3, protein: 2.7, calories: 120 },
  ];
  const enriched = takeout.enrichTakeoutNutrition(source, foods)[0].dishes;
  assert.equal(enriched[0].nutritionSource, 'estimated');
  assert.equal(enriched[0].nutrition.sodium_mg, 240);
  assert.match(enriched[0].nutritionNote, /不是商家营养标注/);
  assert.equal(enriched[1].nutritionSource, 'estimated');
  assert.deepEqual({ ...enriched[1].nutrition }, { carbs_g: 16, sodium_mg: 1100, protein_g: 36, calories: 520 });
  assert.equal(enriched[2].nutritionSource, 'estimated');
  assert.deepEqual({ ...enriched[2].nutrition }, { carbs_g: 58, sodium_mg: 10, protein_g: 6, calories: 280 });
});

test('dish-category model estimates all four nutrients and applies cooking risk adjustments', () => {
  const samples = [
    ['鸡肉盖饭', { carbs_g: 68, sodium_mg: 1200, protein_g: 28, calories: 650 }, 450],
    ['香辣炸鸡', { carbs_g: 38, sodium_mg: 1730, protein_g: 36, calories: 790 }, 320],
    ['清炒菜心', { carbs_g: 18, sodium_mg: 720, protein_g: 7, calories: 260 }, 320],
    ['珍珠奶茶', { carbs_g: 62, sodium_mg: 180, protein_g: 4, calories: 360 }, 500],
    ['神秘招牌菜', { carbs_g: 35, sodium_mg: 1100, protein_g: 20, calories: 500 }, 350],
  ];
  for (const [name, expected, weight] of samples) {
    const estimated = takeout.estimateTakeoutNutrition(dish(name));
    assert.deepEqual({ ...estimated.nutrients }, expected);
    assert.equal(estimated.weightG, weight);
  }
});

test('every unknown menu dish receives complete estimated nutrition before ranking', () => {
  const prepared = takeout.enrichTakeoutNutrition([restaurant([dish('鸡肉盖饭'), dish('神秘招牌菜')])], []);
  for (const item of prepared[0].dishes) {
    assert.equal(item.nutritionSource, 'estimated');
    assert.ok(Object.values(item.nutrition).every(Number.isFinite));
    assert.match(item.nutritionNote, /标准份|菜名识别/);
  }
  const ranked = takeout.rankTakeout(prepared, context());
  assert.ok(ranked.ranked.every(item => item.budgetStatus === 'estimated_within'));
});

test('standard-food estimates are compared with personal meal budgets but never qualify as merchant labels', () => {
  const raw = restaurant([dish('清蒸鱼')]);
  const foods = [{ name: '清蒸鱼', base_weight: 100, carbs: 0, sodium: 120, protein: 18, calories: 105 }];
  const prepared = takeout.enrichTakeoutNutrition([raw], foods);
  const r = takeout.rankTakeout(prepared, context());
  assert.equal(r.ranked[0].dish.nutritionSource, 'estimated');
  assert.equal(r.ranked[0].budgetStatus, 'estimated_within');
  assert.match(r.ranked[0].warnings.join(' '), /估算/);
  assert.equal(takeout.rankTakeout(prepared, context({ preferences: { ...prefs, strictNutrition: true } })).ranked.length, 0);
});

test('menu idempotency key is stable and per restaurant dish identity is distinct', () => {
  assert.equal(takeout.dishKey('r', '1'), 'r:1');
  assert.notEqual(takeout.dishKey('r1', '2'), takeout.dishKey('r', '12'));
});
