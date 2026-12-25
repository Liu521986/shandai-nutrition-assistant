// 一周采购—备餐—加热清单：生成 7 天套餐 → 聚合采购清单 → 备餐步骤 → 加热说明 → 预算。
// 复用主推荐引擎 recommendPlan；本文件在其上叠加「周级编排」：需求解析、主食固定、剩菜/主食合并提示。
import { isMealStaple, recommendPlan, ROLE_PORTIONS, type Role } from './meal-plan';
import { aggregateShopping, type ShopItem, type IngredientCategory } from './ingredients';
import { calculateMealBudget, portionFor, strings, type Food, type Meal, type Profile } from './recommendation';

export type WeekItem = { name: string; role: Role; portion: { food_name: string; weight_g: number; carbs_g: number; sodium_mg: number; protein_g: number | null; calories: number } };
export type WeekMeal = { time: string; names: string[]; items: WeekItem[]; totals: { carbs_g: number; sodium_mg: number; protein_g: number; calories: number } };
export type WeekDay = { date: string; meals: WeekMeal[] };
export type WeekPlan = WeekDay[];

export type WeeklyRequirements = {
  stapleLock: string | null;  // 明确指定的主食菜名（如「米饭」）
  stableStaple: boolean;      // 希望一周主食尽量固定（未指定具体主食）
  avoid: string[];            // 不吃/避免的菜名关键词
  prefer: string[];           // 想多吃的菜名关键词
  light: boolean;             // 少油/少盐/清淡
  raw: string[];              // 原始分词（用于展示）
};

export const EMPTY_REQUIREMENTS: WeeklyRequirements = { stapleLock: null, stableStaple: false, avoid: [], prefer: [], light: false, raw: [] };

export function addDays(date: string, days: number): string {
  const d = new Date(date + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const STAPLE_WORDS = ['杂粮饭', '糙米饭', '米饭', '馒头', '面条', '粥', '包子', '饺子', '紫薯', '红薯', '玉米', '燕麦'];

// 把自由文本需求解析成结构化偏好（启发式，不猜测未知语义）。
export function parseWeeklyRequirements(text: string): WeeklyRequirements {
  const raw = (text || '').split(/[,，、;；。\s]+/).map(s => s.trim()).filter(Boolean);
  const joined = text || '';
  let stapleLock: string | null = null;
  let stableStaple = false;
  const avoid: string[] = [];
  const prefer: string[] = [];
  const light = /少油|少盐|清淡|低油|低盐|不油腻|低钠/.test(joined);

  if (/主食|天天|每天|一直|顿顿/.test(joined)) {
    const found = STAPLE_WORDS.find(w => joined.includes(w));
    if (found) stapleLock = found;
    else if (/固定|不换|都吃|一样|一致|不想.*换|换主食|天天吃|每天吃|顿顿吃/.test(joined)) stableStaple = true;
  }

  for (const token of raw) {
    if (/^(?:不吃|不要|忌|避免|免|别吃|不喜)/.test(token)) {
      const rest = token.replace(/^(?:不吃|不要|忌|避免|免|别吃|不喜)/, '');
      if (rest) avoid.push(rest);
    } else if (/^(?:想吃|喜欢|多点|爱吃|多来)/.test(token)) {
      const rest = token.replace(/^(?:想吃|喜欢|多点|爱吃|多来)/, '');
      if (rest) prefer.push(rest);
    } else if (/^(?:不辣|不吃辣|不要辣|免辣)/.test(token)) {
      avoid.push('辣');
    }
  }
  return { stapleLock, stableStaple, avoid: [...new Set(avoid)], prefer: [...new Set(prefer)], light, raw };
}

function sumMeal(items: WeekItem[]) {
  const sum = (k: 'carbs_g' | 'sodium_mg' | 'protein_g' | 'calories') => items.reduce((n, i) => n + (i.portion[k] ?? 0), 0);
  return { carbs_g: sum('carbs_g'), sodium_mg: sum('sodium_mg'), protein_g: sum('protein_g'), calories: sum('calories') };
}

// 把整周每餐的主食替换为固定主食，并按新份量重算营养合计（不动推荐引擎，只做周级锁定）。
function lockStaple(plan: WeekPlan, foods: Food[], stapleName: string, meals: Meal[], profile: Profile): WeekPlan {
  const stapleFood = foods.find(f => f.name === stapleName && isMealStaple(f));
  if (!stapleFood) return plan;
  return plan.map(day => ({
    ...day,
    meals: day.meals.map(meal => {
      const idx = meal.items.findIndex(i => i.role === 'staple');
      if (idx === -1 || meal.names.includes(stapleName)) return meal;
      const { budget } = calculateMealBudget(meals, profile, day.date, meal.time);
      if (!budget) return meal;
      const originalWeight = meal.items[idx].portion.weight_g;
      const weights = [...ROLE_PORTIONS.staple].sort((a, b) => Math.abs(a - originalWeight) - Math.abs(b - originalWeight));
      for (const weight of weights) {
        const portion = portionFor(stapleFood, weight);
        if (!portion) continue;
        const items = meal.items.map((it, i) => i === idx ? { ...it, name: portion.food_name, portion } : it);
        const totals = sumMeal(items);
        if (totals.carbs_g <= budget.carbs.available && totals.sodium_mg <= budget.sodium.available) {
          return { ...meal, items, names: items.map(i => i.name), totals };
        }
      }
      return meal;
    }),
  }));
}

// 把「不吃X」「少油少盐」等需求映射成推荐引擎可用的 avoid 名单。
function effectiveAvoid(foods: Food[], avoid: string[], requirements: WeeklyRequirements): string[] {
  const set = new Set(avoid.map(s => s.replace(/^\[AI推荐\]\s*/, '')));
  for (const kw of requirements.avoid) {
    for (const f of foods) {
      const n = String(f.name ?? '');
      if (n.includes(kw)) set.add(n);
    }
  }
  if (requirements.light) {
    const heavy = /炸|油焖|红烧|香辣|麻辣|剁椒|酱爆|腊|卤|腌|榨菜|梅菜/;
    for (const f of foods) {
      const n = String(f.name ?? '');
      const m = strings(f.cooking_methods);
      if (heavy.test(n) || m.some(x => /炸|煎|爆/.test(x))) set.add(n);
    }
  }
  return [...set];
}

// 生成未来 7 天（早/中/晚）套餐；复用现有推荐引擎并按历史滚动去重，再叠加周级需求编排。
export function generateWeekPlan(foods: Food[], meals: Meal[], profile: Profile, startDate: string, avoid: string[] = [], requirements: WeeklyRequirements = EMPTY_REQUIREMENTS): WeekPlan {
  const week: WeekPlan = [];
  let history: string[][] = [];
  const avoidList = effectiveAvoid(foods, avoid, requirements);
  const allowedFoods = foods.filter(food => typeof food.name !== 'string' || !avoidList.includes(food.name));
  const prefer = allowedFoods.flatMap(({name}) => typeof name === 'string' && requirements.prefer.some(word => name.includes(word)) ? [name] : []);
  for (let d = 0; d < 7; d++) {
    const date = addDays(startDate, d);
    const day: WeekDay = { date, meals: [] };
    for (const time of ['早上', '中午', '晚上'] as const) {
      const result = recommendPlan(foods, meals, profile, date, time, history, avoidList, prefer);
      if (result.plan) {
        day.meals.push({ time, names: result.plan.items.map(i => i.portion.food_name),
          items: result.plan.items.map(i => ({ name: i.portion.food_name, role: i.role, portion: i.portion })),
          totals: result.plan.totals });
        history = [...history, result.plan.items.map(i => i.portion.food_name)].slice(-30);
      }
    }
    week.push(day);
  }
  if (requirements.stapleLock) return lockStaple(week, allowedFoods, requirements.stapleLock, meals, profile);
  if (requirements.stableStaple) {
    const counts = new Map<string, number>();
    for (const day of week) for (const meal of day.meals) for (const it of meal.items)
      if (it.role === 'staple') counts.set(it.name, (counts.get(it.name) ?? 0) + 1);
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    if (top) return lockStaple(week, allowedFoods, top[0], meals, profile);
  }
  return week;
}

export type PrepStep = { icon: string; title: string; detail: string };
export type ReheatNote = { category: string; method: string };
export type WeeklyPrep = {
  plan: WeekPlan;
  shopping: ShopItem[];
  byCategory: { category: IngredientCategory; items: ShopItem[] }[];
  totalBudget: number;
  prepSteps: PrepStep[];
  reheatNotes: ReheatNote[];
  tips: string[];
  staplePlan: { name: string; count: number; note: string } | null;
  batchDishes: { name: string; count: number; note: string }[];
};

const REHEAT: ReheatNote[] = [
  { category: '主食', method: '杂粮饭/紫薯：微波炉中高火 1–2 分钟，或蒸锅 5 分钟，喷少许水防干。' },
  { category: '汤羹', method: '汤类务必煮沸后食用；微波需盖盖防溅，加热中途搅拌。' },
  { category: '热菜', method: '冷藏菜微波加热至中心 75°C 以上（约 2–3 分钟），中途翻动；绿叶菜建议当餐吃完。' },
  { category: '凉菜', method: '凉菜冷藏取出后室温回温即可，不反复加热。' },
];

export function buildWeeklyPrep(plan: WeekPlan): WeeklyPrep {
  const allNames = plan.flatMap(d => d.meals.flatMap(m => m.names));
  const shopping = aggregateShopping(allNames);
  const byCategory = (['蛋白', '蔬菜', '主食', '调味'] as IngredientCategory[])
    .map(category => ({ category, items: shopping.filter(i => i.category === category) }))
    .filter(g => g.items.length);
  const totalBudget = Math.round(shopping.reduce((n, i) => n + i.price, 0) * 10) / 10;

  const prepSteps: PrepStep[] = [
    { icon: '🧾', title: '按清单采购', detail: '先买耐放的蛋白和主食，绿叶菜买 2–3 天量即可，避免浪费。' },
    { icon: '🔪', title: '分装冷藏/冷冻', detail: '肉类按每餐份量分成小袋冷冻；蔬菜洗净沥干后装袋冷藏。' },
    { icon: '🍚', title: '批量备主食', detail: '一次性蒸/煮好 2–3 天的主食（杂粮饭、紫薯、玉米），分份冷藏。' },
    { icon: '🥬', title: '蔬菜预处理', detail: '耐放蔬菜（西兰花、胡萝卜）焯水后分份冷藏，食用前快炒或加热。' },
    { icon: '🥘', title: '提前腌制', detail: '肉类用姜、料酒、少量低钠酱油提前腌制分份，缩短当天烹饪时间。' },
  ];
  const tips = [
    '优先用豆制品/鸡蛋替代部分肉类，单人周预算可明显下降。',
    '蔬菜选应季低价品种，冷冻蔬菜（豌豆、玉米、冻西兰花）便宜且耐放。',
    '调味用葱姜蒜、醋、菌菇提鲜，可少用盐和酱油。',
  ];

  // 主食合并：同一主食占多数时，提示批量准备、避免每天重复蒸煮。
  const stapleCounts = new Map<string, number>();
  for (const day of plan) for (const meal of day.meals) for (const it of meal.items)
    if (it.role === 'staple') stapleCounts.set(it.name, (stapleCounts.get(it.name) ?? 0) + 1);
  let staplePlan: WeeklyPrep['staplePlan'] = null;
  if (stapleCounts.size) {
    const totalStaples = [...stapleCounts.values()].reduce((n, v) => n + v, 0);
    const [name, count] = [...stapleCounts.entries()].sort((a, b) => b[1] - a[1])[0];
    if (totalStaples > 0 && count >= Math.ceil(totalStaples * 0.5)) {
      staplePlan = { name, count, note: `本周多数餐以「${name}」为主食（${count} 次），可一次多煮几份、分份冷藏/冷冻随餐加热，避免每天重复蒸煮，采购时按总量一次买齐。` };
    }
  }

  // 一锅多做：同一道菜出现 ≥2 次，提示一次做两份、剩余冷藏。
  const dishCounts = new Map<string, number>();
  for (const n of allNames) dishCounts.set(n, (dishCounts.get(n) ?? 0) + 1);
  const batchDishes = [...dishCounts.entries()].filter(([, c]) => c >= 2)
    .sort((a, b) => b[1] - a[1]).slice(0, 6)
    .map(([name, count]) => ({ name, count, note: `「${name}」本周出现 ${count} 次，适合一锅多做：一次做两份，冷藏一份第二天加热食用，可省一次备餐。` }));

  return { plan, shopping, byCategory, totalBudget, prepSteps, reheatNotes: REHEAT, tips, staplePlan, batchDishes };
}
