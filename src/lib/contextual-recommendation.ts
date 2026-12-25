import { numeric, round, rankFoods, type Food, type Profile, type Candidate, type Meal } from '@/lib/recommendation';

export type LifestyleContext = {
  height_cm?: unknown;
  weight_kg?: unknown;
  birth_date?: unknown;
  activity_level?: unknown;
  sleep_hours?: unknown;
  sleep_quality?: unknown;
  mood?: unknown;
  stress_level?: unknown;
  logged_date?: unknown;
};

export type ContextProfile = Profile & LifestyleContext;

export type RecommendationLifestyle = {
  sleepHours: number | null;
  sleepQuality: '差' | '较差' | null;
  stressLevel: number | null;
};

const clamp = (n: number, lo = -6, hi = 6) => Math.min(hi, Math.max(lo, n));
const per100 = (food: Food, key: string) => {
  const value = numeric(food[key]);
  const base = numeric(food.base_weight);
  return value === null || !base ? null : value * 100 / base;
};
const ageOf = (birthDate: unknown, now = new Date()) => {
  if (typeof birthDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) return null;
  const born = new Date(`${birthDate}T12:00:00Z`);
  if (!Number.isFinite(born.getTime()) || born > now) return null;
  let age = now.getUTCFullYear() - born.getUTCFullYear();
  const beforeBirthday = now.getUTCMonth() < born.getUTCMonth() || (now.getUTCMonth() === born.getUTCMonth() && now.getUTCDate() < born.getUTCDate());
  if (beforeBirthday) age--;
  return age >= 0 && age <= 120 ? age : null;
};

// This is a small contextual layer. It never overrides the disease score or hard meal budgets.
export function contextualAdjustment(food: Food, profile: ContextProfile): { bonus: number; reasons: string[] } {
  const height = numeric(profile.height_cm), weight = numeric(profile.weight_kg);
  const bmi = height && weight ? weight / ((height / 100) ** 2) : null;
  const age = ageOf(profile.birth_date);
  const activity = String(profile.activity_level ?? '');
  const sleep = numeric(profile.sleep_hours);
  const sleepQuality = String(profile.sleep_quality ?? '');
  const mood = String(profile.mood ?? '');
  const stress = numeric(profile.stress_level);
  const fiber = per100(food, 'fiber'), fat = per100(food, 'fat'), calories = per100(food, 'calories');
  const disease = String(profile.disease ?? 'none');
  const diabetesFocused = disease === 'diabetes' || disease === 'both';
  const hypertensionFocused = disease === 'hypertension' || disease === 'both';

  const protein = per100(food, 'protein'), sodium = per100(food, 'sodium');
  const gi = food.gi_index === '低' ? 1 : food.gi_index === '中' ? 0.5 : food.gi_index === '高' ? 0 : null;
  let bonus = 0;
  const reasons: string[] = [];
  const add = (points: number, reason: string) => { bonus += points; if (points > 0) reasons.push(reason); };

  if (bmi !== null && bmi >= 24) {
    if (calories !== null && calories <= 150) add(2, '按体重管理偏向低能量密度');
    if (fat !== null && fat <= 10) add(1, '体重管理偏向低脂');
  } else if (bmi !== null && bmi < 18.5) {
    if (protein !== null && protein >= 8) add(2, '体重偏低偏向蛋白质充足');
    if (calories !== null && calories >= 80) add(1, '体重偏低避免过低能量');
  }
  if (activity === '高' || activity === '中高') {
    if (protein !== null && protein >= 8) add(1, '运动量较高偏向蛋白质');
  } else if (activity === '低' || activity === '久坐') {
    if (calories !== null && calories <= 150) add(1, '活动量较低偏向适中能量');
  }
  if (age !== null && age >= 65) {
    if (protein !== null && protein >= 8) add(1, '年龄阶段偏向优质蛋白');
    if (fiber !== null && fiber >= 2) add(1, '年龄阶段偏向膳食纤维');
    if (sodium !== null && sodium <= 300 && hypertensionFocused) add(1, '年龄阶段偏向低钠');
  }
  if ((sleep !== null && sleep < 6.5 || ['差', '较差'].includes(sleepQuality)) && diabetesFocused) {
    if (gi === 1) add(2, '睡眠不足偏向低GI');
    if (fiber !== null && fiber >= 2) add(1, '睡眠不足偏向高纤维');
  }
  if ((['焦虑', '紧张', '压力大'].includes(mood) || (stress !== null && stress >= 7)) && diabetesFocused) {
    if (gi === 1) add(1, '压力较高偏向血糖波动更平稳');
    if (fiber !== null && fiber >= 2) add(1, '压力较高偏向高纤维');
  }
  return { bonus: round(clamp(bonus, 0, 8)), reasons: [...new Set(reasons)].slice(0, 3) };
}

export function rankFoodsWithContext(foods: Food[], meals: Meal[], profile: ContextProfile, date: string, time: string, history: string[], weight = 200, excludeHistory = true, prefer: string[] = []) {
  const result = rankFoods(foods, meals, profile, date, time, history, weight, excludeHistory, prefer);
  const ranked = result.ranked.map((candidate: Candidate) => {
    const adjustment = contextualAdjustment(foods.find(food => food.name === candidate.portion.food_name) ?? {}, profile);
    return { ...candidate, score: { ...candidate.score, total: round(Math.min(100, candidate.score.total + adjustment.bonus)), contextBonus: adjustment.bonus, contextReasons: adjustment.reasons } };
  }).sort((a, b) => b.score.total - a.score.total || b.score.health - a.score.health || a.portion.food_name.localeCompare(b.portion.food_name, 'zh-CN'));
  return { ...result, ranked };
}
