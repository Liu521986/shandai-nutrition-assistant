// Course prototype scoring policy, not a clinically validated nutrition prescription.
export const PORTION_G = 200;
export const POLICY_VERSION = 'disease-weighted-meal-budget-v2';
export const MEAL_TIMES = ['早上', '中午', '下午', '晚上'] as const;
export type MealTime = typeof MEAL_TIMES[number];
export const MEAL_TIME_LABELS = { '早上': '早餐', '中午': '午餐', '下午': '下午加餐（共用午餐额度）', '晚上': '晚餐' };
export const MEAL_BUDGET_SHARES: Record<MealTime, number> = { '早上': 0.3, '中午': 0.4, '下午': 0.4, '晚上': 0.3 };
export function isMealTime(value: unknown): value is MealTime { return MEAL_TIMES.includes(value as MealTime); }
export function defaultMealTime(): MealTime {
  const hour = new Date().getHours();
  return hour < 10 ? '早上' : hour < 14 ? '中午' : hour < 17 ? '下午' : '晚上';
}
export type Disease = 'none' | 'diabetes' | 'hypertension' | 'both';
export type Dimension = 'gi' | 'fiber' | 'carbs' | 'sodium' | 'potassium' | 'fat';
export const HEALTH_WEIGHTS: Record<Disease, Record<Dimension, number>> = {
  none: { gi: 10, fiber: 10, carbs: 15, sodium: 15, potassium: 10, fat: 10 },
  diabetes: { gi: 22, fiber: 16, carbs: 20, sodium: 6, potassium: 3, fat: 3 },
  hypertension: { gi: 4, fiber: 4, carbs: 6, sodium: 30, potassium: 22, fat: 4 },
  both: { gi: 15, fiber: 10, carbs: 15, sodium: 18, potassium: 9, fat: 3 },
};
export const DIMENSION_LABELS: Record<Dimension, string> = {
  gi: 'GI', fiber: '膳食纤维', carbs: '碳水余量', sodium: '钠', potassium: '钾', fat: '脂肪',
};
export const DISEASE_LABELS: Record<Disease, string> = {
  none: '无慢病', diabetes: '糖尿病', hypertension: '高血压', both: '糖尿病与高血压共病',
};
export type Food = Record<string, unknown>;
export type Meal = { food_name: string; eaten_date: string; created_at?: string; meal_time?: unknown; carbs_g: unknown; sodium_mg: unknown; protein_g?: unknown; nutrition_source?: unknown; feedback?: unknown; feedback_taste?: unknown; feedback_portion?: unknown; feedback_match?: unknown };
export type Profile = { disease?: unknown; tastes?: unknown; carb_limit?: unknown; sodium_limit?: unknown };
export type Portion = { food_name: string; weight_g: number; carbs_g: number; sodium_mg: number; calories: number; protein_g: number | null };
export type Score = {
  total: number; health: number; taste: number; diversity: number; scene: number;
  healthDetails: { dimension: Dimension; label: string; points: number; max: number; missing: boolean }[];
  fatiguePenalty: number; fatiguedTastes: string[]; repetitionPenalty: number;
  balanceBonus: number; tasteMatches: string[]; sceneReason: string; missingNutrients: string[];
  contextBonus?: number; contextReasons?: string[];
};
export type Candidate = { portion: Portion; score: Score };
const clamp = (n: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n));
export const round = (n: number) => Number(n.toFixed(2));
export function numeric(value: unknown): number | null {
  if (value === null || value === undefined || typeof value === 'boolean' || (typeof value === 'string' && !value.trim())) return null;
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const n = Number(value); return Number.isFinite(n) && n >= 0 ? n : null;
}
export function strings(value: unknown): string[] { return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []; }
export function cleanName(value: string) { return value.replace(/^\[AI推荐\]\s*/, '').trim(); }
export function localDate(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
export function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(value + 'T12:00:00Z'); return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value;
}
export function daysBefore(date: string, days: number) {
  const d = new Date(date + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - days); return d.toISOString().slice(0, 10);
}
export function portionFor(food: Food, weight = PORTION_G): Portion | null {
  const base = numeric(food.base_weight), carbs = numeric(food.carbs), sodium = numeric(food.sodium), calories = numeric(food.calories), protein = numeric(food.protein);
  if (!base || typeof food.name !== 'string' || !food.name.trim() || carbs === null || sodium === null || calories === null) return null;
  if (!Number.isFinite(weight) || weight <= 0) return null;
  const scale = weight / base;
  const values = [carbs * scale, sodium * scale, calories * scale];
  if (values.some(v => !Number.isFinite(v))) return null;
  // Retain full precision until after budget checks; rounding must never admit an excess.
  const proteinG = protein === null ? null : protein * scale;
  return { food_name: food.name.trim(), weight_g: weight, carbs_g: values[0], sodium_mg: values[1], calories: values[2], protein_g: proteinG !== null && Number.isFinite(proteinG) ? proteinG : null };
}
function per100(food: Food, key: string) {
  const n = numeric(food[key]), base = numeric(food.base_weight);
  if (n === null || !base) return null;
  const result = n * 100 / base; return Number.isFinite(result) ? result : null;
}
function budgetQuality(amount: number, remaining: number) { return remaining === 0 ? (amount === 0 ? 1 : 0) : clamp(1 - amount / remaining); }
export function calculateMealBudget(meals: Meal[], profile: Profile, date: string, time: string) {
  const carbLimit = numeric(profile.carb_limit), sodiumLimit = numeric(profile.sodium_limit);
  if (carbLimit === null || sodiumLimit === null) return { error: '请先在健康档案中填写有效的碳水和钠上限。' };
  if (!isMealTime(time)) return { error: '请选择有效用餐时段。' };
  const today = meals.filter(m => m.eaten_date === date);
  if (today.some(m => numeric(m.carbs_g) === null || numeric(m.sodium_mg) === null)) return { error: '当天饮食的碳水或钠数据缺失，暂时无法可靠计算剩余额度。' };
  if (today.some(m => ['estimated', 'reference'].includes(String(m.nutrition_source)))) return { error: '当天饮食含参考配方或估算营养，不能据此承诺精确剩余额度；可继续使用参考选餐。' };
  const pool = (t: unknown) => t === '下午' ? '中午' : t;
  const known = today.filter(m => isMealTime(m.meal_time) && pool(m.meal_time) === pool(time));
  const unknown = today.filter(m => !isMealTime(m.meal_time));
  const sum = (rows: Meal[], key: 'carbs_g' | 'sodium_mg') => rows.reduce((n, m) => n + numeric(m[key])!, 0);
  const share = MEAL_BUDGET_SHARES[time];
  const nutrient = (limit: number, key: 'carbs_g' | 'sodium_mg') => {
    const target = limit * share, consumed = sum(known, key), unassigned = sum(unknown, key);
    const dailyRemaining = Math.max(0, limit - sum(today, key));
    // Unassigned legacy records may belong to this meal: reserve their intake until classified.
    return { target, consumed, unassigned, dailyRemaining,
      available: Math.min(dailyRemaining, Math.max(0, target - consumed - unassigned)) };
  };
  return { budget: { time, share, unassignedCount: unknown.length,
    carbs: nutrient(carbLimit, 'carbs_g'), sodium: nutrient(sodiumLimit, 'sodium_mg') } };
}
export type MealBudget = NonNullable<ReturnType<typeof calculateMealBudget>['budget']>;

// Explicit questionnaire aliases only. Unrecognized AI prose is not guessed into tags.
const TASTE_ALIASES: Record<string, string[]> = {
  '清淡': ['淡', '原味', '清蒸', '清炒'], '偏好清淡': ['淡', '原味', '清蒸', '清炒'],
  '清淡/原味': ['淡', '原味'], '喜欢清淡': ['淡', '原味'],
  '重口味': ['辣', '麻', '咸', '麻辣', '香辣', '酱香'],
  '少油少盐': ['淡'], '偏好甜口': ['甜'],
};
function preferenceTags(tastes: unknown) { return new Set(strings(tastes).flatMap(t => TASTE_ALIASES[t.trim()] ?? [t.trim()])); }
function sceneFor(food: Food, time: string): { points: number; reason: string } {
  const name = String(food.name), category = food.dish_category, methods = strings(food.cooking_methods);
  const fat = per100(food, 'fat');
  if (time === '早上') {
    if (/(包子|馒头|粥|鸡蛋|蒸蛋|蛋羹|全麦|小笼)/.test(name) && !methods.includes('炸')) return { points: 10, reason: '早餐常见菜品' };
    if (category === '主食') return { points: 7, reason: '早餐主食' };
    return { points: category === '小吃' ? 2 : 4, reason: '早餐一般适配' };
  }
  if (time === '中午') {
    if (category === '热菜') return { points: food.diet_type === '纯素' ? 8 : 10, reason: '午餐热菜' };
    return { points: category === '主食' ? 7 : category === '汤羹' ? 6 : 3, reason: '午餐类别适配' };
  }
  if (time === '晚上') {
    if (fat !== null && fat <= 5 && !methods.includes('炸') && methods.some(m => ['蒸', '煮', '炖'].includes(m))) {
      return { points: category === '汤羹' ? 10 : 8, reason: '晚餐低脂蒸煮炖偏好' };
    }
    return { points: methods.includes('炸') ? 2 : 4, reason: '晚餐一般适配' };
  }
  return { points: 5, reason: '下午采用中性场景分' };
}

export function rankFoods(foods: Food[], meals: Meal[], profile: Profile, date: string, time: string, history: string[], weight = PORTION_G, excludeHistory = true, prefer: string[] = []) {
  const disease: Disease = ['none', 'diabetes', 'hypertension', 'both'].includes(String(profile.disease)) ? profile.disease as Disease : 'none';
  const context = { disease, diseaseLabel: DISEASE_LABELS[disease], portionG: PORTION_G, policyVersion: POLICY_VERSION };
    const ranked: Candidate[] = [];
  const byName = new Map<string, Food>();
  for (const food of foods) {
    if (typeof food.name !== 'string') continue;
    const canonical = String(food.name).trim();
    byName.set(canonical, food);
    for (const alias of strings(food.aliases)) byName.set(alias.trim(), food);
  }
  const canonicalName = (value: string) => {
    const food = byName.get(cleanName(value));
    return typeof food?.name === 'string' ? food.name.trim() : cleanName(value);
  };
  const preferSet = new Set(prefer.map(canonicalName));
  const allocation = calculateMealBudget(meals, profile, date, time);
  if (!allocation.budget) return { ...context, ranked, message: allocation.error };
  const budget = allocation.budget;
  const recent = meals.filter(m => m.eaten_date >= daysBefore(date, 6) && m.eaten_date <= date)
    .sort((a, b) => b.eaten_date.localeCompare(a.eaten_date) || (b.created_at ?? '').localeCompare(a.created_at ?? ''));
  const remainingCarbs = budget.carbs.available, remainingSodium = budget.sodium.available;
  const latest = recent[0] ? byName.get(cleanName(recent[0].food_name)) : undefined;
  const excluded = new Set(excludeHistory ? history.map(canonicalName) : []);
  const lastThree = history.slice(-3).map(name => byName.get(canonicalName(name)));
  const fatigued = lastThree.length === 3 && lastThree.every(Boolean)
    ? strings(lastThree[0]!.basic_tastes).filter(t => lastThree.every(f => strings(f!.basic_tastes).includes(t))) : [];
  const preferences = preferenceTags(profile.tastes);
    const learnedTasteWeights = new Map<string, number>();
  for (const meal of recent) {
    const rating = numeric(meal.feedback_taste) ?? (String(meal.feedback) === 'like' ? 5 : String(meal.feedback) === 'dislike' ? 1 : null);
    if (rating === null) continue;
    const learnedFood = byName.get(canonicalName(meal.food_name));
    if (!learnedFood) continue;
    const signal = rating >= 4 ? 1 : rating <= 2 ? -1 : 0;
    if (!signal) continue;
    for (const tag of [...strings(learnedFood.basic_tastes), ...strings(learnedFood.flavor_profiles)]) {
      learnedTasteWeights.set(tag, (learnedTasteWeights.get(tag) ?? 0) + signal);
    }
  }


  const weights = HEALTH_WEIGHTS[disease];
  let invalidCount = 0, overBudgetCount = 0;
  for (const food of foods) {
    const portion = portionFor(food, weight);
    if (!portion) { invalidCount++; continue; }
    if (excluded.has(portion.food_name)) continue;
    if (portion.carbs_g > remainingCarbs || portion.sodium_mg > remainingSodium) { overBudgetCount++; continue; }
    const fiber = per100(food, 'fiber'), potassium = per100(food, 'potassium'), fat = per100(food, 'fat'), sodium = per100(food, 'sodium')!;
    const giValue = numeric(food.gi_value);
    const gi = giValue !== null ? clamp((100 - giValue) / 55) : food.gi_index === '低' ? 1 : food.gi_index === '中' ? 0.5 : food.gi_index === '高' ? 0 : null;
    const quality: Record<Dimension, number | null> = {
      gi, fiber: fiber === null ? null : clamp(fiber / 3), carbs: budgetQuality(portion.carbs_g, remainingCarbs),
      sodium: Math.min(clamp(1 - sodium / 600), budgetQuality(portion.sodium_mg, remainingSodium)),
      potassium: potassium === null ? null : clamp(potassium / 300), fat: fat === null ? null : clamp(1 - fat / 20),
    };
    const healthDetails = (Object.keys(weights) as Dimension[]).map(dimension => ({ dimension, label: DIMENSION_LABELS[dimension],
      points: round(weights[dimension] * (quality[dimension] ?? 0)), max: weights[dimension], missing: quality[dimension] === null }));
    const health = round(healthDetails.reduce((n, d) => n + d.points, 0));
    const tags = new Set([...strings(food.basic_tastes), ...strings(food.flavor_profiles)]);
    const tasteMatches = [...tags].filter(t => preferences.has(t));
    const fatiguedTastes = [...new Set(fatigued.filter(t => strings(food.basic_tastes).includes(t)))];
    const fatiguePenalty = Math.min(10, fatiguedTastes.length * 6);
            const feedbackTaste = recent.some(m => canonicalName(m.food_name) === portion.food_name && (String(m.feedback) === 'like' || numeric(m.feedback_taste) !== null && numeric(m.feedback_taste)! >= 4)) ? 3
      : recent.some(m => canonicalName(m.food_name) === portion.food_name && (String(m.feedback) === 'dislike' || numeric(m.feedback_taste) !== null && numeric(m.feedback_taste)! <= 2)) ? -6 : 0;
    const learnedTags = [...tags].reduce((sum, tag) => sum + (learnedTasteWeights.get(tag) ?? 0), 0);
    const learnedTaste = clamp(learnedTags, -3, 3);
    const taste = clamp((preferences.size ? Math.min(10, tasteMatches.length * 5) : 5) - fatiguePenalty + (preferSet.has(portion.food_name) ? 3 : 0) + feedbackTaste + learnedTaste, 0, 10);
    const repeated = recent.filter(m => canonicalName(m.food_name) === portion.food_name);
    const repetitionPenalty = Math.min(10, repeated.reduce((sum, m) => sum + (m.eaten_date === date ? 5 : m.eaten_date >= daysBefore(date, 2) ? 3 : 1), 0));
    let balanceBonus = 0;
    if (latest && ['纯荤', '半荤半素'].includes(String(latest.diet_type)) && food.diet_type === '纯素') balanceBonus = 5;
    else if (latest?.diet_type === '纯素' && food.diet_type === '半荤半素') balanceBonus = 5;
    else if (latest?.diet_type === '纯素' && food.diet_type === '纯荤') balanceBonus = 3;
    const diversity = clamp(5 + balanceBonus - repetitionPenalty, 0, 10);
    const scene = sceneFor(food, time);
    const total = round(clamp(health + taste + diversity + scene.points, 0, 100));
    ranked.push({ portion, score: { total, health, taste, diversity, scene: scene.points, healthDetails, fatiguePenalty,
      fatiguedTastes, repetitionPenalty, balanceBonus, tasteMatches, sceneReason: scene.reason,
      missingNutrients: healthDetails.filter(d => d.missing).map(d => d.label) } });
  }
  ranked.sort((a, b) => b.score.total - a.score.total || b.score.health - a.score.health || a.portion.food_name.localeCompare(b.portion.food_name, 'zh-CN'));
  return { ...context, ranked, remainingCarbs, remainingSodium, budget, invalidCount, overBudgetCount,
    message: ranked.length ? '' : '暂无符合本餐可用碳水、钠额度且本轮未推荐的 200 g 菜品。不会自动放宽额度或重复本轮菜品。' };
}
