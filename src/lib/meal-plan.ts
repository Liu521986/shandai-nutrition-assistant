import { calculateMealBudget, HEALTH_WEIGHTS, numeric, rankFoods, round, type Candidate, type Food, type Meal, type MealBudget, type Score, type Dimension } from '@/lib/recommendation';
import { rankFoodsWithContext, type ContextProfile } from '@/lib/contextual-recommendation';

export const ROLE_LABELS = { staple: '主食', protein: '荤菜/蛋白主菜', vegetable: '素菜/蔬菜', snack: '小食', meal: '一餐主食' };
export type Role = keyof typeof ROLE_LABELS;
export const ROLE_PORTIONS: Record<Role, number[]> = { staple: [100, 150, 200], protein: [75, 100, 125], vegetable: [150, 200, 250], snack: [100, 150], meal: [200, 300] };
const roles: Role[] = ['staple', 'protein', 'vegetable'];
// Explicit ingredient hints supplement this SQL's broad dish/diet categories.
const proteinNames = /肉|牛|猪|羊|鸡|鸭|鹅|鱼|虾|蟹|贝|蚝|鱿|鸡蛋|鸭蛋|鹅蛋|卤蛋|荷包蛋|蒸蛋|蛋羹|豆腐|腐竹|豆干|毛豆|肝|肚|腱|叉烧/;
const excludedProteinSnacks = /蛋糕|蛋挞|蛋黄酥|饼干|油条|油饼|麻花|南瓜饼/;
const vegetableNames = /白菜|娃娃菜|包菜|青菜|生菜|菠菜|空心菜|油麦菜|芹菜|西兰花|菜花|花菜|苋菜|芥蓝|茼蒿|韭菜|茄子|黄瓜|冬瓜|丝瓜|苦瓜|西葫芦|番茄|西红柿|萝卜|豆角|荷兰豆|四季豆|豇豆|莴笋|竹笋|芦笋|菌|菇|木耳|海带|紫菜|莲藕/;
// Sauce names are not meat ingredients. Diet labels describe suitability, not meal roles.
const ingredientName = (name: string) => name.replace(/鸡腿菇|鸡枞菌|羊肚菌|牛肝菌/g, '菇').replace(/蚝油|鱼香|鸡汁|鸡精|鲍汁/g, '');
export function vegetableKind(food: Food): 'starchy' | 'non-starchy' | null {
  const name = ingredientName(String(food.name ?? ''));
  if (!['热菜', '凉菜', '汤羹'].includes(String(food.dish_category)) || proteinNames.test(name) || /排骨|培根|香肠|火腿|肉末|蛋/.test(name)) return null;
  if (/莲藕|藕片|藕丝|土豆|马铃薯|山药|芋头|南瓜|玉米|地三鲜/.test(name)) return 'starchy';
  return vegetableNames.test(name) ? 'non-starchy' : null;
}
// 偏“小食”的主食关键词（与数据库拆分双保险，避免套餐把玉米棒当主食）
const SNACK_NAMES = /玉米|紫薯|红薯|吐司|面包|牛角包|烧麦|煎饺|韭菜盒子|肉夹馍|灌饼|手抓饼|烧饼|鸡蛋饼|蛋包饭|紫菜包饭|全麦.*饼/;
export function isSnackFood(food: Food): boolean {
  const name = String(food.name ?? '');
  return food.dish_category === '小食' || (food.dish_category === '主食' && SNACK_NAMES.test(name));
}

// 一餐型主食：本身就是一顿饭（面/粉/饺子/包子/馄饨/炒饭等），不应再配两道菜进套餐
const MEAL_STAPLES = /面|粉|饺子|包子|馄饨|汤包|凉皮|肠粉|炒饭|煲仔饭|腊肉饭|盖饭|意大利面|意面/;
export function isMealStaple(food: Food): boolean {
  return food.dish_category === '主食' && MEAL_STAPLES.test(String(food.name ?? ''));
}

// 整粒豆类/杂豆（鹰嘴豆、扁豆等）虽在数据里标为「主食」，但不作为米饭/面类主食推荐
const LEGUME_NAMES = /鹰嘴豆|鸡豆|小扁豆|扁豆|红豆|赤豆|绿豆|黑豆|黄豆|大豆|芸豆|蚕豆|豌豆|青豆|花豆|眉豆|白豆|腰豆|纳豆/;

export function foodRoles(food: Food): Role[] {
  const base = numeric(food.base_weight);
  if (!base || numeric(food.protein) === null) return [];
  const name = String(food.name ?? '');
  if (isSnackFood(food)) return ['snack'];
  if (food.dish_category === '主食') {
    if (LEGUME_NAMES.test(name)) return []; // 豆类不算主食
    return [isMealStaple(food) ? 'meal' : 'staple'];
  }
  const cat = String(food.dish_category ?? '');
  const diet = String(food.diet_type ?? '');
  if (vegetableKind(food)) return ['vegetable'];
  if (diet === '纯素' && ['热菜', '汤羹'].includes(cat) && /豆腐|腐竹|豆干|毛豆/.test(name)) return ['protein'];
  // 蛋白质主菜：只取热菜/汤羹里的荤/半荤，避免把凉拌荤菜当主菜
  if ((cat === '热菜' || cat === '汤羹') && (diet === '纯荤' || diet === '半荤半素') && proteinNames.test(name) && !excludedProteinSnacks.test(name)) return ['protein'];
  // 纯素 热菜/汤羹/凉菜 归为素菜
  if ((cat === '热菜' || cat === '汤羹' || cat === '凉菜') && diet === '纯素') return ['vegetable'];
  return [];
}
export type PlanItem = Candidate & { role: Role };
export type Plan = { key: string; items: PlanItem[]; totals: { weight_g: number; carbs_g: number; sodium_mg: number; protein_g: number; calories: number }; score: Score };
export function planKey(names: string[]) { return JSON.stringify([...names].sort()); }
export const NEAR_SCORE_MARGIN = 3;

// Course ranking references, not individual dietary requirements. Hard caps are checked separately.
export function carbQuality(amount: number, budget: MealBudget['carbs']) {
  const eaten = budget.consumed + budget.unassigned;
  const lower = Math.min(budget.available, Math.max(0, 0.60 * budget.target - eaten));
  const upper = Math.min(budget.available, Math.max(0, 0.85 * budget.target - eaten));
  if (amount > budget.available || amount < 0) return 0;
  if (amount < lower) return amount / lower;
  if (amount <= upper) return 1;
  return 1 - 0.5 * (amount - upper) / (budget.available - upper);
}
export function sodiumQuality(amount: number, budget: MealBudget['sodium']) {
  if (amount > budget.available || amount < 0) return 0;
  const total = amount + budget.consumed + budget.unassigned;
  if (budget.target === 0) return total === 0 ? 1 : 0;
  if (total <= 0.70 * budget.target) return 1;
  return Math.max(0, (budget.target - total) / (0.30 * budget.target));
}
export function fatQuality(per100: number | null) {
  if (per100 === null || !Number.isFinite(per100) || per100 < 0) return 0;
  return per100 <= 5 ? 1 : Math.max(0, (20 - per100) / 15);
}
// 主食与菜品搭配协调性：重口咸菜配米饭/馒头等干主食，清淡菜才配粥；甜味/粗粮主食不配重口菜。
function stapleCompat(staple: PlanItem, others: PlanItem[]): number {
  const name = staple.portion.food_name;
  const sweet = /南瓜|红薯|紫薯|玉米|甜/.test(name);
  const isPorridge = /粥/.test(name);
  const heavy = others.some(o => {
    const n = o.portion.food_name;
    if (/红烧|酱|咸|腊|卤|腌|榨菜|梅菜|豆豉|辣|麻/.test(n)) return true;
    return o.portion.weight_g > 0 && (o.portion.sodium_mg / o.portion.weight_g * 100) > 350;
  });
  if (!heavy) return 0;
  if (sweet) return -6;
  if (isPorridge) return -5;
  return 3; // 米饭/馒头等干主食配重口菜更协调
}
type Weights = Record<Dimension, number>;
type Prepared = { item: PlanItem; points: Record<Dimension, number>; distance: number; stableKey: string };
function prepare(item: PlanItem): Prepared {
  const index = ROLE_PORTIONS[item.role].indexOf(item.portion.weight_g);
  return { item, points: Object.fromEntries(item.score.healthDetails.map(d => [d.dimension, d.points])) as Record<Dimension, number>,
    distance: Math.abs(index - 1), stableKey: JSON.stringify([item.portion.food_name, item.portion.weight_g]) };
}
// The exact same rounded component scores are used for search and displayed results.
function baseCombinationScore(a: Prepared, b: Prepared, c: Prepared) {
  return {
    gi: round((a.points.gi + b.points.gi + c.points.gi) / 3),
    fiber: round((a.points.fiber + b.points.fiber + c.points.fiber) / 3),
    potassium: round((a.points.potassium + b.points.potassium + c.points.potassium) / 3),
    fat: round((a.points.fat + b.points.fat + c.points.fat) / 3),
    taste: round((a.item.score.taste + b.item.score.taste + c.item.score.taste) / 3),
    diversity: round((a.item.score.diversity + b.item.score.diversity + c.item.score.diversity) / 3),
    scene: round((a.item.score.scene + b.item.score.scene + c.item.score.scene) / 3),
    context: round((Number(a.item.score.contextBonus ?? 0) + Number(b.item.score.contextBonus ?? 0) + Number(c.item.score.contextBonus ?? 0)) / 3),
  };
}
function scoreCombination(base: ReturnType<typeof baseCombinationScore>, carbs: number, sodium: number, budget: MealBudget, weights: Weights) {
  const points = {
    gi: base.gi, fiber: base.fiber, potassium: base.potassium, fat: base.fat,
    carbs: round(weights.carbs * carbQuality(carbs, budget.carbs)),
    sodium: round(weights.sodium * sodiumQuality(sodium, budget.sodium)),
  };
  const health = round(points.gi + points.fiber + points.potassium + points.fat + points.carbs + points.sodium);
    const { taste, diversity, scene, context } = base;
  return { points, health, taste, diversity, scene, context, total: round(Math.min(100, health + taste + diversity + scene + context)) };
}

export function recommendPlan(foods: Food[], meals: Meal[], profile: ContextProfile, date: string, time: string, history: string[][] = [], avoid: string[] = [], prefer: string[] = []) {
  const allocation = calculateMealBudget(meals, profile, date, time);
  if (!allocation.budget) return { plan: null, message: allocation.error, budget: null };
  const budget = allocation.budget;
  const avoidSet = new Set(avoid.map(s => s.replace(/^\[AI推荐\]\s*/, '')));
  const baseline = rankFoods([], meals, profile, date, time, []);
  const weights = HEALTH_WEIGHTS[baseline.disease];
  const exclusions = new Set(history.map(planKey));
  const lastNames = new Set(history.at(-1) ?? []);
  const shownCounts = new Map<string, number>();
  for (const name of history.slice(-10).flat()) shownCounts.set(name, (shownCounts.get(name) ?? 0) + 1);
  const starchyNames = new Set(foods.filter(f => vegetableKind(f) === 'starchy').map(f => f.name));
  const catByName = new Map(foods.filter(f => typeof f.name === 'string').map(f => [f.name as string, String(f.dish_category ?? '')]));
  const pools = roles.map((role, index) => {
    const eligible = foods.filter(f => foodRoles(f).includes(role));
    // Same-role history preserves the meaning of three consecutive recommendations.
    const roleHistory = history.slice(-3).map(names => names[index]);
    const all = ROLE_PORTIONS[role].flatMap(weight => {
      // Include all foods for history lookup, then keep only this role's candidates.
      const result = rankFoodsWithContext(foods, meals, profile as ContextProfile, date, time, roleHistory, weight, false, prefer);
      const eligibleNames = new Set(eligible.map(f => f.name));
      const byName = new Map(eligible.map(f => [f.name, f]));
      return result.ranked.filter(c => eligibleNames.has(c.portion.food_name) && c.portion.protein_g !== null && !avoidSet.has(c.portion.food_name)).map(c => {
        const food = byName.get(c.portion.food_name)!;
        const fat = numeric(food.fat), base = numeric(food.base_weight)!;
        const healthDetails = c.score.healthDetails.map(d => d.dimension === 'fat' ? {...d, points: round(weights.fat * fatQuality(fat === null ? null : fat * 100 / base))} : d);
        const health = round(healthDetails.reduce((n, d) => n + d.points, 0));
        return {...c, role, score: {...c.score, healthDetails, health, total: round(health + c.score.taste + c.score.diversity + c.score.scene + Number(c.score.contextBonus ?? 0))}};
      });
    });
    return all;
  });
  if (pools.some(p => !p.length)) return { plan: null, budget, message: '当前额度内缺少主食、蛋白质来源或蔬菜候选，无法组成完整套餐。请检查本餐记录与菜库。' };
  // Finite-domain constraint search: prune partial sums, then score every feasible triple.
  // Never truncate to a top-N pool: that can discard the only feasible combination.
  type Choice = { items: PlanItem[]; scored: ReturnType<typeof scoreCombination>; key: string; distance: number; stableKey: string; shown: number; starchy: number };
  let minOverlap = Infinity, feasible = 0;
  // Retain one best choice per exact score, then apply a window from the global maximum.
  // This avoids an order-dependent pairwise "within 3 points" comparison.
  const scoreChoices = new Map<number, Choice>();
  const compare = (a: Choice, b: Choice) => a.shown - b.shown || a.starchy - b.starchy ||
    b.scored.total - a.scored.total || b.scored.health - a.scored.health || a.distance - b.distance ||
    (a.stableKey < b.stableKey ? -1 : a.stableKey > b.stableKey ? 1 : 0);
  // Density-based components and preferences do not change with portion size.
  const baseScores = new Map<string, ReturnType<typeof baseCombinationScore>>();
  const prepared = pools.map(pool => pool.map(prepare));
  for (const a of prepared[0]) for (const b of prepared[1]) {
    const abC = a.item.portion.carbs_g + b.item.portion.carbs_g, abS = a.item.portion.sodium_mg + b.item.portion.sodium_mg;
    if (abC > budget.carbs.available || abS > budget.sodium.available || a.item.portion.food_name === b.item.portion.food_name) continue;
    for (const c of prepared[2]) {
      const items = [a.item, b.item, c.item];
      const carbs = abC + c.item.portion.carbs_g, sodium = abS + c.item.portion.sodium_mg;
      if (carbs > budget.carbs.available || sodium > budget.sodium.available) continue;
      if (c.item.portion.food_name === a.item.portion.food_name || c.item.portion.food_name === b.item.portion.food_name) continue;
      const key = planKey(items.map(i => i.portion.food_name));
      if (exclusions.has(key)) continue;
      feasible++;
      const overlap = items.reduce((n, i) => n + Number(lastNames.has(i.portion.food_name)), 0);
      if (overlap > minOverlap) continue;
      if (overlap < minOverlap) { minOverlap = overlap; scoreChoices.clear(); }
      let baseScore = baseScores.get(key);
      if (!baseScore) { baseScore = baseCombinationScore(a, b, c); baseScores.set(key, baseScore); }
      let scored = scoreCombination(baseScore, carbs, sodium, budget, weights);
      const bCat = catByName.get(b.item.portion.food_name);
      const cCat = catByName.get(c.item.portion.food_name);
      let comboAdjust = stapleCompat(a.item, [b.item, c.item]);
      if (bCat === '汤羹' && cCat === '汤羹') comboAdjust -= 4;
      if (bCat === '凉菜' && cCat === '凉菜') comboAdjust -= 4;
      if (comboAdjust) scored = { ...scored, total: round(Math.max(0, Math.min(100, scored.total + comboAdjust))) };
      const distance = a.distance + b.distance + c.distance;
      const stableKey = JSON.stringify([a.stableKey, b.stableKey, c.stableKey]);
      const choice: Choice = {items, scored, key, distance, stableKey,
        shown: items.reduce((n, i) => n + (shownCounts.get(i.portion.food_name) ?? 0), 0),
        starchy: Number(starchyNames.has(c.item.portion.food_name))};
      const previous = scoreChoices.get(scored.total);
      if (!previous || compare(choice, previous) < 0) scoreChoices.set(scored.total, choice);
    }
  }
  if (!scoreChoices.size) return { plan: null, budget, message: '暂无符合本餐碳水、钠额度且近期未展示的完整套餐。不会放宽额度或重复同一组合。' };
  const topScore = Math.max(...scoreChoices.keys());
  const selected = [...scoreChoices.values()].filter(c => c.scored.total >= topScore - NEAR_SCORE_MARGIN).sort(compare)[0];
  const best = selected.items, bestScore = selected.scored, bestKey = selected.key;
  const sum = (key: 'weight_g' | 'carbs_g' | 'sodium_mg' | 'protein_g' | 'calories') => best!.reduce((n, i) => n + (i.portion[key] ?? 0), 0);
  const totals = { weight_g: sum('weight_g'), carbs_g: sum('carbs_g'), sodium_mg: sum('sodium_mg'), protein_g: sum('protein_g'), calories: sum('calories') };
  const avg = (key: 'taste' | 'diversity' | 'scene' | 'fatiguePenalty' | 'repetitionPenalty' | 'balanceBonus') => round(best!.reduce((n, i) => n + i.score[key], 0) / 3);
  const healthDetails = best[0].score.healthDetails.map(d => ({...d,
    missing: best!.some(i => i.score.healthDetails.find(x => x.dimension === d.dimension)!.missing),
    points: bestScore!.points[d.dimension] }));
  const score: Score = { total: bestScore.total, health: bestScore.health, taste: bestScore.taste, diversity: bestScore.diversity, scene: bestScore.scene, healthDetails,
    contextBonus: bestScore.context,
    fatiguePenalty: avg('fatiguePenalty'), repetitionPenalty: avg('repetitionPenalty'), balanceBonus: avg('balanceBonus'),
    fatiguedTastes: [...new Set(best.flatMap(i => i.score.fatiguedTastes))], tasteMatches: [...new Set(best.flatMap(i => i.score.tasteMatches))],
    sceneReason: '按三道菜的餐时适配平均计分', missingNutrients: healthDetails.filter(d => d.missing).map(d => d.label) };
  return { plan: {key: bestKey, items: best, totals, score}, budget, message: '', feasible,
    selection: { overlap: minOverlap, topScore, scoreGap: round(topScore - bestScore.total), recentAppearances: selected.shown,
      vegetableKind: selected.starchy ? 'starchy' : 'non-starchy' },
    disease: baseline.disease, diseaseLabel: baseline.diseaseLabel, policyVersion: 'meal-plan-v3-variety' };
}

type FeasiblePlan = Extract<ReturnType<typeof recommendPlan>, { plan: Plan }>;

export function collectPlanCandidates(base: FeasiblePlan, foods: Food[], meals: Meal[], profile: ContextProfile, date: string, time: string, history: string[][], avoid: string[], prefer: string[]) {
  const candidates = [base];
  for (const { portion } of base.plan.items) {
    const alternative = recommendPlan(foods, meals, profile, date, time, history, [...avoid, portion.food_name], prefer);
    if (!alternative.plan) continue;
    const key = alternative.plan.key;
    if (!candidates.some(candidate => candidate.plan.key === key)) {
      candidates.push(alternative);
    }
  }
  return candidates;
}

// —— 换菜（单个/多个 role 换，保留其余），并考虑剩余菜的成分与搭配 ——
function compatByName(staple: string, others: string[]): number {
  const sweet = /南瓜|红薯|紫薯|玉米|甜/.test(staple);
  const isPorridge = /粥/.test(staple);
  const heavy = others.some(o => /红烧|酱|咸|腊|卤|腌|榨菜|梅菜|豆豉|辣|麻/.test(o));
  if (!heavy) return 0;
  if (sweet) return -6;
  if (isPorridge) return -5;
  return 3;
}

export type SwapOptions = { fixed: PlanItem[]; swapRoles: Role[]; history: string[][]; avoid: string[]; prefer: string[] };

export function recommendMealSwap(foods: Food[], meals: Meal[], profile: ContextProfile, date: string, time: string, opts: SwapOptions) {
  const allocation = calculateMealBudget(meals, profile, date, time);
  if (!allocation.budget) return { plan: null, budget: null, message: allocation.error };
  const budget = allocation.budget;
  const fixedNames = new Set(opts.fixed.map(i => i.portion.food_name));
  const avoid = new Set(opts.avoid.map(s => s.replace(/^\[AI推荐\]\s*/, '')));
  const historyFlat = new Set(opts.history.flat().map(s => s.replace(/^\[AI推荐\]\s*/, '')));

  const fixedCarbs = opts.fixed.reduce((n, i) => n + i.portion.carbs_g, 0);
  const fixedSodium = opts.fixed.reduce((n, i) => n + i.portion.sodium_mg, 0);
  if (fixedCarbs > budget.carbs.available || fixedSodium > budget.sodium.available) {
    return { plan: null, budget, message: '保留的菜已超出本餐剩余额度，请换一套。' };
  }
  const remCarb = Math.max(0, budget.carbs.available - fixedCarbs);
  const remSodium = Math.max(0, budget.sodium.available - fixedSodium);

  const pools = new Map<Role, PlanItem[]>();
  for (const role of opts.swapRoles) {
    const eligible = foods.filter(f => foodRoles(f).includes(role));
    const eligibleNames = new Set(eligible.map(f => f.name));
    const list: PlanItem[] = [];
    for (const weight of ROLE_PORTIONS[role]) {
      const r = rankFoodsWithContext(foods, meals, profile as ContextProfile, date, time, [], weight, false, opts.prefer);
      for (const c of r.ranked) {
        if (!eligibleNames.has(c.portion.food_name)) continue;
        if (fixedNames.has(c.portion.food_name) || avoid.has(c.portion.food_name) || historyFlat.has(c.portion.food_name)) continue;
        if (c.portion.protein_g === null) continue;
        list.push({ ...c, role, score: { ...c.score, total: round(Math.max(0, Math.min(100, c.score.total))) } });
      }
    }
    pools.set(role, list.slice(0, 40));
  }
  const roles = opts.swapRoles;
  if (roles.some(r => !(pools.get(r) ?? []).length)) {
    return { plan: null, budget, message: '当前额度内没有可换的候选，无法替换所选菜品。' };
  }

  const holder: { value: { items: PlanItem[]; total: number; key: string } | null } = { value: null };
  const order: Role[] = ['staple', 'protein', 'vegetable', 'snack'];
  const pick = (idx: number, chosen: PlanItem[], cSum: number, sSum: number) => {
    if (idx === roles.length) {
      const all = [...opts.fixed, ...chosen].sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role));
      const staple = all.find(i => i.role === 'staple');
      const others = all.filter(i => i.role !== 'staple').map(i => i.portion.food_name);
      const compat = staple ? compatByName(staple.portion.food_name, others) : 0;
      const total = round(Math.max(0, Math.min(100, chosen.reduce((n, i) => n + i.score.total, 0) / roles.length + compat)));
      const key = planKey(all.map(i => i.portion.food_name));
      if (!holder.value || total > holder.value.total) holder.value = { items: all, total, key };
      return;
    }
    const role = roles[idx];
    for (const item of pools.get(role)!) {
      if (chosen.some(c => c.portion.food_name === item.portion.food_name)) continue;
      if (item.portion.carbs_g + cSum > remCarb || item.portion.sodium_mg + sSum > remSodium) continue;
      pick(idx + 1, [...chosen, item], cSum + item.portion.carbs_g, sSum + item.portion.sodium_mg);
    }
  };
  pick(0, [], 0, 0);
  const best = holder.value;
  if (!best) return { plan: null, budget, message: '剩余额度内无法替换所选菜品，请先调整或换一套。' };

  const items = best.items;
  const sum = (k: 'weight_g' | 'carbs_g' | 'sodium_mg' | 'protein_g' | 'calories') => items.reduce((n, i) => n + (i.portion[k] ?? 0), 0);
  const totals = { weight_g: sum('weight_g'), carbs_g: sum('carbs_g'), sodium_mg: sum('sodium_mg'), protein_g: sum('protein_g'), calories: sum('calories') };
  const avg = (k: 'taste' | 'diversity' | 'scene') => round(items.reduce((n, i) => n + i.score[k], 0) / items.length);
  const score: Score = { total: best.total, health: round(items.reduce((n, i) => n + i.score.health, 0) / items.length),
    taste: avg('taste'), diversity: avg('diversity'), scene: avg('scene'), healthDetails: items[0]?.score.healthDetails ?? [],
    fatiguePenalty: 0, repetitionPenalty: 0, balanceBonus: 0, fatiguedTastes: [], tasteMatches: [],
    sceneReason: '按剩余菜的营养与搭配重新挑选', missingNutrients: [] };
  return { plan: { key: best.key, items, totals, score }, budget, message: '' };
}

// —— 按类别单独推荐（主食/小食/热菜/汤羹/凉菜/小吃） ——
export type SingleOption = { portion: Candidate['portion']; score: Score; role: Role | null };
export function recommendSingle(foods: Food[], meals: Meal[], profile: ContextProfile, date: string, time: string, category: string, history: string[], avoid: string[], prefer: string[] = []): SingleOption[] {
  const excluded = new Set([...avoid.map(s => s.replace(/^\[AI推荐\]\s*/, '')), ...history.map(s => s.replace(/^\[AI推荐\]\s*/, ''))]);
  const eligible = foods.filter(f => {
    if (category === '主食') return f.dish_category === '主食' && !LEGUME_NAMES.test(String(f.name ?? '')); // 配菜型 + 一餐型主食都要；排除豆类
    if (category === '小食') return isSnackFood(f);
    if (category === '热菜' || category === '汤羹' || category === '凉菜' || category === '小吃') return f.dish_category === category;
    return false;
  });
  const eligibleNames = new Set(eligible.map(f => f.name));
  const weight = category === '主食' || category === '小食' ? 150 : 200;
  const r = rankFoodsWithContext(foods, meals, profile as ContextProfile, date, time, history, weight, false, prefer);
  return r.ranked
    .filter(c => eligibleNames.has(c.portion.food_name) && !excluded.has(c.portion.food_name))
    .slice(0, 4)
    .map(c => ({ portion: c.portion, score: c.score, role: null }));
}
