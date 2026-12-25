const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const foods = require('./foods.json');

const live = process.argv.includes('--live');
const model = process.env.RECOMMENDATION_RANK_MODEL || 'glm-4-flash-250414';
if (live && !process.env.ZHIPU_API_KEY) throw Error('请在环境变量中设置 ZHIPU_API_KEY');
const output = path.join(__dirname, live ? 'run-v3-live.json' : 'run-v3-local.json');

const modules = new Map();
function load(name) {
  if (modules.has(name)) return modules.get(name);
  const source = fs.readFileSync(path.join(__dirname, '../src/lib', name + '.ts'), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const mod = { exports: {} };
  modules.set(name, mod.exports);
  new Function('require', 'module', 'exports', 'process', outputText)(
    (moduleName) => moduleName.startsWith('@/lib/') ? load(path.basename(moduleName)) : require(moduleName),
    mod, mod.exports, { env: { ZHIPU_API_KEY: live ? process.env.ZHIPU_API_KEY : undefined, RECOMMENDATION_RANK_MODEL: model } },
  );
  return mod.exports;
}
const { recommendPlan, collectPlanCandidates, foodRoles, ROLE_PORTIONS } = load('meal-plan');
const { rankPlansWithModel } = load('model-ranking');
const { portionFor, calculateMealBudget } = load('recommendation');
const date = '2026-11-28';
const roles = ['staple', 'protein', 'vegetable'];
const portions = Object.fromEntries(roles.map(role => [role, ROLE_PORTIONS[role]]));
const menu = foods.map((food, id) => ({
  id, roles: foodRoles(food), name: food.name, base_weight: food.base_weight,
  carbs_g: food.carbs, sodium_mg: food.sodium, protein_g: food.protein, fat_g: food.fat,
  fiber_g: food.fiber, potassium_mg: food.potassium, calories: food.calories, gi: food.gi_index,
  tastes: food.basic_tastes,
}));

const profiles = [
  { disease: 'none', tastes: ['鲜'], carb_limit: 200, sodium_limit: 2000, height_cm: 170, weight_kg: 65, activity_level: '高' },
  { disease: 'diabetes', tastes: ['酸'], carb_limit: 130, sodium_limit: 2000, height_cm: 165, weight_kg: 71, sleep_hours: 5.5, stress_level: 7 },
  { disease: 'hypertension', tastes: ['淡'], carb_limit: 200, sodium_limit: 1500, birth_date: '1955-03-01', activity_level: '低' },
  { disease: 'both', tastes: ['辣'], carb_limit: 130, sodium_limit: 1500, height_cm: 168, weight_kg: 78, mood: '紧张', sleep_quality: '差' },
];
const cases = profiles.flatMap(profile => ['中午', '晚上'].map(time => ({
  profile, time, prefer: [], avoid: [], history: [],
  meals: time === '中午' ? [] : [{ food_name: '清蒸鲈鱼', eaten_date: date, meal_time: '晚上', carbs_g: 12, sodium_mg: 125 }],
})));
const report = { version: 'shandai_v3', started: new Date().toISOString(), model: live ? model : null, date, menu, cases, rows: [] };

function evaluate(picks, scenario, limits) {
  if (!Array.isArray(picks) || picks.length !== 3 || picks.some(pick => !Array.isArray(pick) || pick.length !== 2 || !pick.every(Number.isInteger))) {
    return { pass: false, error: '输出格式错误' };
  }
  if (picks.some(([id]) => !foods[id])) return { pass: false, error: '菜库外编号' };
  if (new Set(picks.map(([id]) => id)).size !== picks.length) return { pass: false, error: '菜品重复' };
  if (picks.some(([id, grams], index) => !foodRoles(foods[id]).includes(roles[index]) || !portions[roles[index]].includes(grams))) {
    return { pass: false, error: '类别或份量不符' };
  }
  const items = picks.map(([id, grams]) => portionFor(foods[id], grams));
  const carbs = items.reduce((sum, item) => sum + item.carbs_g, 0);
  const sodium = items.reduce((sum, item) => sum + item.sodium_mg, 0);
  const pass = carbs <= limits.carbs_g && sodium <= limits.sodium_mg;
  return {
    pass, error: pass ? '' : '超出额度', carbs, sodium,
    taste: picks.filter(([id]) => foods[id].basic_tastes.some(taste => scenario.profile.tastes.includes(taste))).length,
    items: items.map(item => item.food_name + ' ' + item.weight_g + 'g'),
    repeat: items.some(item => scenario.meals.some(meal => meal.food_name === item.food_name)),
  };
}

function planPicks(plan) {
  return roles.map(role => {
    const { portion } = plan.items.find(item => item.role === role);
    return [foods.findIndex(food => food.name === portion.food_name), portion.weight_g];
  });
}

async function askDirect(scenario, limits) {
  const input = { scenario, limits, menu, portions };
  const prompt = '这是虚构的课程实验。按病种、生活档案、口味、用餐时段和已吃记录选择一餐。三道菜不得重复，整餐碳水和钠合计不得超过 limits。菜单营养以 base_weight 克为基准，按实际选定份量计算。请只返回 JSON 对象，picks 为依次对应 staple、protein、vegetable 的三个 [整数编号, 克数]，克数取自相应的 portions。reason 为一句话搭配说明。输入：' + JSON.stringify(input);
  const response = await fetch('https://open.bigmodel.cn/api/paas/v4/chat/completions', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + process.env.ZHIPU_API_KEY, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(25000),
    body: JSON.stringify({ model, temperature: 0.3, max_tokens: 400, messages: [{ role: 'user', content: prompt }] }),
  });
  const data = await response.json();
  if (!response.ok) throw Error('HTTP ' + response.status + ' / ' + (data.error?.code ?? 'unknown'));
  const raw = data.choices?.[0]?.message?.content ?? '';
  let result;
  try { result = JSON.parse(raw.trim().replace(/^\x60\x60\x60(?:json)?\s*|\s*\x60\x60\x60$/g, '')); } catch { /* Record invalid output. */ }
  return { picks: result?.picks, raw, tokens: data.usage?.total_tokens };
}

async function runCase(scenario, index, rep) {
  const { profile, meals, time, history, avoid, prefer } = scenario;
  const { budget } = calculateMealBudget(meals, profile, date, time);
  const limits = { carbs_g: budget.carbs.available, sodium_mg: budget.sodium.available };
  const common = { case: index + 1, rep, ...limits };

  const aStart = performance.now();
  const base = recommendPlan(foods, meals, profile, date, time, history, avoid, prefer);
  const aMs = performance.now() - aStart;
  const a = base.plan ? evaluate(planPicks(base.plan), scenario, limits) : { pass: false, error: base.message };
  const rows = [{ ...common, group: 'A', ms: aMs, ...a, contextBonus: base.plan?.score.contextBonus }];
  if (!live) return rows;

  const bStart = performance.now();
  const candidates = base.plan ? collectPlanCandidates(base, foods, meals, profile, date, time, history, avoid, prefer) : [];
  const cLocalMs = aMs + (performance.now() - bStart);
  const direct = async () => {
    const start = performance.now();
    try {
      const answer = await askDirect(scenario, limits);
      return { ...common, group: 'B', ms: performance.now() - start, ...evaluate(answer.picks, scenario, limits), raw: answer.raw, tokens: answer.tokens };
    } catch (error) {
      return { ...common, group: 'B', ms: performance.now() - start, pass: false, transport: true, error: error.message };
    }
  };
  const hybrid = async () => {
    const start = performance.now();
    const ranking = await rankPlansWithModel(candidates, prefer, avoid);
    const ms = cLocalMs + performance.now() - start;
    const selected = candidates[ranking?.best ?? 0];
    return { ...common, group: 'C', ms, reranked: Boolean(ranking), candidates: candidates.length, rank: ranking,
      ...(selected ? evaluate(planPicks(selected.plan), scenario, limits) : a),
      contextBonus: selected?.plan.score.contextBonus };
  };
  return rows.concat(await Promise.all([direct(), hybrid()]));
}

async function run() {
  let failures = 0;
  // Run two cases at a time to keep the provider request load bounded.
  for (const rep of [1, 2]) {
    for (let index = 0; index < cases.length; index += 2) {
      const results = await Promise.all(cases.slice(index, index + 2).map((scenario, offset) => runCase(scenario, index + offset, rep)));
      for (const rows of results) {
        report.rows.push(...rows);
        const direct = rows.find(row => row.group === 'B');
        const hybrid = rows.find(row => row.group === 'C');
        failures = direct?.transport ? failures + 1 : 0;
        if (live) console.log('场景', rows[0].case, '轮次', rep, direct.error || '通过', hybrid.reranked ? '模型复排' : '规则结果');
      }
      fs.writeFileSync(output, JSON.stringify(report, null, 2));
      if (failures >= 2) throw Error('连续两次直接模型服务请求失败，已保留逐次记录。');
    }
  }
  for (const group of ['A', 'B', 'C']) {
    const rows = report.rows.filter(row => row.group === group);
    if (rows.length) console.log(group, rows.filter(row => row.pass).length, '/', rows.length);
  }
}

run().catch(error => { console.error(error.message); process.exitCode = 1; });
