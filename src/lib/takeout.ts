import { calculateMealBudget, cleanName, daysBefore, numeric, strings, type Meal, type MealTime, type Profile } from './recommendation';

export const TAKEOUT_POLICY = 'takeout-evidence-v1';
export type NutritionSource = 'merchant' | 'reference' | 'estimated' | 'unknown';
export type Nutrients = { carbs_g: number | null; sodium_mg: number | null; protein_g: number | null; calories: number | null };
export type TakeoutDish = {
  id: string; name: string; description: string; price: number | null; portion: string;
  ingredients: string[]; ingredientsComplete: boolean; allergens: string[]; tastes: string[];
  nutrition: Nutrients; nutritionSource: NutritionSource; nutritionNote: string; weightG: number | null;
  available: boolean | null; sourceUrl: string | null; fetchedAt: string;
};
export type Restaurant = {
  id: string; name: string; address: string; latitude: number | null; longitude: number | null;
  distanceM: number | null; source: string; fetchedAt: string; dishes: TakeoutDish[];
  mapUrl: string | null; meituanUrl: string | null; deliveryKnown: boolean | null;
};
export type TakeoutPreferences = {
  budget: number | null; radiusM: number; dislikes: string[]; allergens: string[];
  vegetarian: boolean; strictNutrition: boolean; hypoMeds: boolean;
};
export const DEFAULT_TAKEOUT_PREFERENCES: TakeoutPreferences = {
  budget: 40, radiusM: 3000, dislikes: [], allergens: [], vegetarian: false, strictNutrition: false, hypoMeds: false,
};
export type TakeoutFeedback = { dish_key: string; food_name: string; restaurant_id: string; preference: 'like' | 'dislike' | null; favorite: boolean; unavailable: boolean; taste_rating?: number | null; portion_rating?: number | null; value_rating?: number | null; health_fit_rating?: number | null; delivery_rating?: number | null; would_order_again?: boolean | null; comment?: string | null };
export type TakeoutContext = {
  profile: Profile & { favorite_foods?: unknown }; meals: Meal[]; date: string; time: MealTime;
  preferences: TakeoutPreferences; feedback: TakeoutFeedback[];
};
export type RecommendationType = 'health_priority' | 'structure_balance' | 'preference_match' | 'evidence_priority' | 'convenience';
export type TakeoutInsights = {
  windowDays: number; riskCounts: { sugary: number; salty: number; refined: number; fried: number };
  roleCounts: { staple: number; protein: number; vegetable: number };
  gaps: ('staple' | 'protein' | 'vegetable')[]; messages: string[];
};
export type RankedDish = {
  confidence: number; recommendationType: RecommendationType;
  key: string; restaurantId: string; restaurantName: string; dish: TakeoutDish; score: number;
  breakdown: { evidence: number; preference: number; balance: number; practicality: number; variety: number };
  reasons: string[]; warnings: string[]; roles: string[];
  budgetStatus: 'label_within' | 'reference_within' | 'estimated_within' | 'unknown';
};
export type TakeoutPlan = { key: string; restaurantId: string; restaurantName: string; items: RankedDish[]; score: number; price: number | null; nutrition: Nutrients; status: RankedDish['budgetStatus']; warnings: string[] };
export const emptyNutrients = (): Nutrients => ({ carbs_g: null, sodium_mg: null, protein_g: null, calories: null });
export function text(value: unknown, max = 200): string { return typeof value === 'string' ? value.trim().slice(0, max) : ''; }
export function object(value: unknown): Record<string, unknown> { return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}; }
export function list(value: unknown): string[] { return strings(value).map(v => v.trim().slice(0, 60)).filter(Boolean).slice(0, 30); }
export function safeLink(value: unknown, kind: 'source' | 'meituan' = 'source'): string | null {
  try {
    const url = new URL(text(value, 1500));
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    if (kind === 'meituan' && !['meituan.com', 'meituan.net', 'dpurl.cn', 'dianping.com'].some(h => url.hostname === h || url.hostname.endsWith('.' + h))) return null;
    if (url.hostname === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(url.hostname) || url.hostname.includes(':')) return null;
    return url.toString();
  } catch { return null; }
}
export function normalizePreferences(value: unknown): TakeoutPreferences {
  const p = object(value), radius = numeric(p.radiusM), budget = numeric(p.budget);
  return { budget: budget !== null && budget > 0 && budget <= 10000 ? budget : null,
    radiusM: radius !== null ? Math.max(500, Math.min(10000, radius)) : 3000,
    dislikes: list(p.dislikes), allergens: list(p.allergens), vegetarian: p.vegetarian === true,
    strictNutrition: p.strictNutrition === true, hypoMeds: p.hypoMeds === true };
}
export function normalizeDish(value: unknown, id: string, source: string, trusted = false): TakeoutDish | null {
  const d = object(value), name = text(d.name, 120);
  if (!name) return null;
  const n = object(d.nutrition);
  // Only a server-managed catalog or authorized provider can assert merchant nutrition.
  const supplied = ['merchant', 'reference', 'estimated'].includes(String(d.nutritionSource)) ? d.nutritionSource as NutritionSource : 'unknown';
  const nutritionSource: NutritionSource = !trusted && supplied !== 'unknown' ? 'estimated' : supplied;
  const bound = (v: unknown, max: number) => { const x = numeric(v); return x !== null && x <= max ? x : null; };
  const nutrition = nutritionSource === 'unknown' ? emptyNutrients() : {
    carbs_g: bound(n.carbs_g, 2000), sodium_mg: bound(n.sodium_mg, 100000), protein_g: bound(n.protein_g, 2000), calories: bound(n.calories, 20000),
  };
  return { id, name, description: text(d.description, 1000), price: bound(d.price, 100000), portion: text(d.portion, 100),
    ingredients: list(d.ingredients), ingredientsComplete: d.ingredientsComplete === true, allergens: list(d.allergens), tastes: list(d.tastes),
    nutrition, nutritionSource, nutritionNote: text(d.nutritionNote, 1000) || (nutritionSource === 'estimated' ? '用户提供或模型提取，未经商家营养标注核验。' : source),
    weightG: bound(d.weightG, 20000), available: typeof d.available === 'boolean' ? d.available : null,
    sourceUrl: safeLink(d.sourceUrl), fetchedAt: new Date().toISOString() };
}
export function dishKey(restaurantId: string, dishId: string) { return restaurantId + ':' + dishId; }
export function parseMenuLines(menu: string): { name: string; price: number | null; description: string }[] {
  return menu.split(/\r?\n/).map(row => {
    const line = row.trim().replace(/^[-*]\s+/, '');
    const parts = line.split(/[|｜]/).map(x => x.trim());
    // Parse only explicit currency or a dedicated pipe-separated price column. Sales/likes are never prices.
    const priceText = parts.length > 1 ? parts[1].replace(/^[¥￥]\s*/, '').replace(/\s*元$/, '') : line.match(/(?:[¥￥]\s*(\d+(?:\.\d{1,2})?)|(\d+(?:\.\d{1,2})?)\s*元)\s*$/)?.slice(1).find(Boolean);
    const price = priceText && /^\d+(?:\.\d{1,2})?$/.test(priceText) ? numeric(priceText) : null;
    const name = text(parts.length > 1 ? parts[0] : price !== null ? line.replace(/(?:[¥￥]\s*\d+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?\s*元)\s*$/, '') : line, 120);
    return { name, price, description: parts.slice(2).join('；').slice(0, 1000) };
  }).filter(d => d.name).slice(0, 80);
}
function containsAny(content: string, terms: string[]) { return terms.some(t => t && content.includes(t)); }
function normalizedName(value: string) { return cleanName(value).replace(/[（(].*?[）)]/g, '').replace(/\s+/g, ''); }
const proteinPattern = /牛肉|鸡肉|鸡腿|鸡胸|鸡翅|鸡排|炸鸡|烧鸡|猪肉|瘦肉|鱼片|清蒸鱼|鳕鱼|虾仁|鸡蛋|蒸蛋|蛋羹|豆腐|豆干|牛腱/;
const vegPattern = /西兰花|青菜|白菜|生菜|菠菜|油麦菜|黄瓜|冬瓜|番茄|西红柿|菜花|茼蒿|芹菜|菌菇|香菇|木耳/;
const staplePattern = /米饭|杂粮饭|糙米饭|面条|面食|馒头|红薯|紫薯|玉米|土豆|粥|荞麦面/;
const meatPattern = /猪|牛肉|牛腱|羊肉|鸡肉|鸡腿|鸡胸|鸡翅|鸡排|炸鸡|烧鸡|鸭肉|鸭腿|鱼肉|鱼片|鳕鱼|虾|蟹|贝|肉末|排骨|培根|火腿|蚝油|鸡汁|鱼露/;
const refinedCarbPattern = /白饭|白米饭|炒饭|炒面|面条|面粉|粉丝|粉条|馒头|包子|饺子|馄饨|粥|甜点|蛋糕|面包|汉堡|披萨/;
const processedMeatPattern = /腊肉|腊肠|香肠|培根|火腿|午餐肉|肉丸|腌肉|咸肉/;
const sugaryPattern = /奶茶|可乐|汽水|果汁|果茶|糖醋|蜜汁|甜酱|糖浆|焦糖|蜂蜜|巧克力|甜品|蛋糕/;
const heavySaucePattern = /红烧|酱爆|干锅|麻辣|香辣|卤|腌|咸|榨菜|酸菜|泡菜|重酱|浓汤|火锅底料|照烧/;
export function dishFeatures(dish: TakeoutDish) {
  const content = [dish.name, dish.description, ...dish.ingredients].join(' ');
  const ingredientContent = dish.ingredients.join(' ');
  const roles: string[] = [];
  if (staplePattern.test(content) || /饭|面|粉|饺子|馄饨|包子/.test(dish.name)) roles.push('staple');
  if (proteinPattern.test(content)) roles.push('protein');
  if (vegPattern.test(content)) roles.push('vegetable');
  return { content, roles, verifiedRoles: dish.ingredientsComplete ? [
    ...(staplePattern.test(ingredientContent) ? ['staple'] : []), ...(proteinPattern.test(ingredientContent) ? ['protein'] : []), ...(vegPattern.test(ingredientContent) ? ['vegetable'] : []),
  ] : [], sugary: sugaryPattern.test(content), salty: heavySaucePattern.test(content) || processedMeatPattern.test(content), fried: /油炸|炸鸡|炸猪排|薯条|天妇罗|锅包肉|煎饼/.test(content), meat: meatPattern.test(content), refinedCarb: refinedCarbPattern.test(content), processedMeat: processedMeatPattern.test(content), heavySauce: heavySaucePattern.test(content) };
}
export function takeoutInsights(ctx: TakeoutContext): TakeoutInsights {
  const recent = ctx.meals.filter(m => m.eaten_date >= daysBefore(ctx.date, 6) && m.eaten_date <= ctx.date);
  const riskCounts = { sugary: 0, salty: 0, refined: 0, fried: 0 }, roleCounts = { staple: 0, protein: 0, vegetable: 0 };
  for (const meal of recent) {
    const value = normalizedName(meal.food_name);
    if (sugaryPattern.test(value)) riskCounts.sugary++;
    if (heavySaucePattern.test(value) || processedMeatPattern.test(value)) riskCounts.salty++;
    if (refinedCarbPattern.test(value)) riskCounts.refined++;
    if (/炸|油炸|薯条|煎/.test(value)) riskCounts.fried++;
    if (staplePattern.test(value)) roleCounts.staple++;
    if (proteinPattern.test(value)) roleCounts.protein++;
    if (vegPattern.test(value)) roleCounts.vegetable++;
  }
  const enoughHistory = recent.length >= 3;
  const gaps = enoughHistory ? (Object.keys(roleCounts) as (keyof typeof roleCounts)[]).filter(role => roleCounts[role] === 0) : [];
  const messages: string[] = [];
  if (enoughHistory && roleCounts.vegetable === 0) messages.push('近7天已记录菜品未识别到蔬菜线索，本餐优先展示含蔬菜的候选');
  if (enoughHistory && roleCounts.protein === 0) messages.push('近7天已记录菜品未识别到明确蛋白来源，建议核对鸡肉、鱼、蛋或豆制品');
  if (riskCounts.sugary >= 2 && ['diabetes', 'both'].includes(String(ctx.profile.disease))) messages.push('近7天含糖线索较多，本餐降低甜饮和甜酱优先级');
  if (riskCounts.salty >= 2 && ['hypertension', 'both'].includes(String(ctx.profile.disease))) messages.push('近7天高钠风险线索较多，本餐降低腌制、加工肉和重酱菜优先级');
  if (riskCounts.refined >= 2 && ['diabetes', 'both'].includes(String(ctx.profile.disease))) messages.push('近7天精制主食线索较多，本餐优先核对主食份量');
  return { windowDays: 7, riskCounts, roleCounts, gaps, messages };
}
function confidenceFor(dish: TakeoutDish, budgetStatus: RankedDish['budgetStatus']) {
  let value = dish.nutritionSource === 'merchant' ? 55 : dish.nutritionSource === 'reference' ? 42 : dish.nutritionSource === 'estimated' ? 28 : 12;
  if (dish.ingredientsComplete) value += 18;
  if (dish.price !== null) value += 8;
  if (dish.available !== null) value += 7;
  if (budgetStatus === 'label_within') value += 8;
  return Math.min(98, value);
}
const allergenAliases: Record<string, string[]> = {
  '花生': ['花生'], '坚果': ['坚果', '核桃', '杏仁', '腰果'], '牛奶': ['奶', '乳', '芝士', '黄油'], '鸡蛋': ['蛋'],
  '大豆': ['大豆', '豆腐', '豆干', '豆浆', '酱油'], '小麦': ['小麦', '面粉', '面条', '馒头', '面包'], '虾蟹': ['虾', '蟹'], '鱼': ['鱼'], '芝麻': ['芝麻', '麻酱'],
};
export type NutritionEstimate = { nutrients: Nutrients; weightG: number; method: string };
const portionEstimate = (carbs_g: number, sodium_mg: number, protein_g: number, calories: number, weightG: number, method: string): NutritionEstimate => ({
  nutrients: { carbs_g, sodium_mg, protein_g, calories }, weightG, method,
});
export function estimateTakeoutNutrition(dish: TakeoutDish): NutritionEstimate {
  const name = normalizedName([dish.name, dish.description, ...dish.ingredients].join(' '));
  let estimate: NutritionEstimate;
  if (/奶茶|果茶|冰沙|可乐|汽水|含糖饮料/.test(name)) estimate = portionEstimate(62, 180, 4, 360, 500, '含糖饮品500ml标准份');
  else if (/果汁/.test(name)) estimate = portionEstimate(48, 35, 2, 230, 500, '果汁500ml标准份');
  else if (/蛋糕|甜点|甜品|面包|华夫饼/.test(name)) estimate = portionEstimate(58, 420, 8, 480, 180, '烘焙甜点180g标准份');
  else if (/披萨/.test(name)) estimate = portionEstimate(72, 1500, 27, 780, 350, '披萨350g标准份');
  else if (/汉堡/.test(name)) estimate = portionEstimate(45, 1050, 24, 560, 250, '汉堡250g标准份');
  else if (/炒饭/.test(name)) estimate = portionEstimate(78, 1250, 18, 680, 450, '炒饭450g标准份');
  else if (/盖饭|煲仔饭|拌饭|便当|套餐|饭/.test(name) && proteinPattern.test(name)) estimate = portionEstimate(68, 1200, 28, 650, 450, '含肉米饭套餐450g标准份');
  else if (/米饭|杂粮饭|糙米饭/.test(name)) estimate = portionEstimate(58, 10, 6, 280, 230, '熟米饭230g标准份');
  else if (/炒面|炒粉|炒河粉/.test(name)) estimate = portionEstimate(82, 1450, 22, 720, 500, '炒面或炒粉500g标准份');
  else if (/面|粉|米线|河粉|麻辣烫|冒菜/.test(name)) estimate = portionEstimate(76, 1650, 24, 650, 550, '汤面或粉550g标准份');
  else if (/饺子|馄饨|抄手/.test(name)) estimate = portionEstimate(58, 1050, 22, 520, 320, '带馅面食320g标准份');
  else if (/包子|馒头|烧卖|小笼/.test(name)) estimate = portionEstimate(52, 720, 15, 440, 260, '蒸制面点260g标准份');
  else if (/粥/.test(name)) estimate = portionEstimate(38, proteinPattern.test(name) ? 720 : 260, proteinPattern.test(name) ? 14 : 6, proteinPattern.test(name) ? 330 : 220, 450, '粥品450g标准份');
  else if (/汤|羹/.test(name)) estimate = portionEstimate(14, 1250, proteinPattern.test(name) ? 20 : 7, proteinPattern.test(name) ? 320 : 180, 450, '汤羹450g标准份');
  else if (/豆腐|豆干|素鸡/.test(name)) estimate = portionEstimate(16, 900, 22, 360, 320, '豆制品菜320g标准份');
  else if (/鸡蛋|蒸蛋|蛋羹|炒蛋/.test(name)) estimate = portionEstimate(12, 760, 22, 360, 280, '蛋类菜280g标准份');
  else if (/鱼|虾|蟹|贝/.test(name)) estimate = portionEstimate(12, 980, 38, 440, 320, '水产主菜320g标准份');
  else if (proteinPattern.test(name) || meatPattern.test(name)) estimate = portionEstimate(16, 1100, 36, 520, 320, '肉类主菜320g标准份');
  else if (vegPattern.test(name) || /时蔬|蔬菜|菜心|豆角|茄子|萝卜|莴笋|莲藕|南瓜/.test(name)) estimate = portionEstimate(18, 720, 7, 260, 320, '蔬菜类菜320g标准份');
  else estimate = portionEstimate(35, 1100, 20, 500, 350, '无法细分菜类，采用普通外卖菜350g保守标准份');
  const nutrients = { ...estimate.nutrients } as Record<keyof Nutrients, number>;
  const adjustments: string[] = [];
  if (/炸|油炸|煎|酥|锅包|天妇罗/.test(name)) { nutrients.carbs_g += 14; nutrients.sodium_mg += 180; nutrients.calories += 190; adjustments.push('煎炸'); }
  if (heavySaucePattern.test(name)) { nutrients.carbs_g += 8; nutrients.sodium_mg += 450; nutrients.calories += 80; adjustments.push('重酱/腌卤'); }
  if (processedMeatPattern.test(name)) { nutrients.sodium_mg += 500; nutrients.calories += 100; adjustments.push('加工肉'); }
  if (sugaryPattern.test(name) && !/奶茶|果茶|可乐|汽水|果汁|甜点|甜品|蛋糕/.test(name)) { nutrients.carbs_g += 18; nutrients.calories += 80; adjustments.push('甜酱'); }
  return { nutrients: { carbs_g: Math.round(nutrients.carbs_g), sodium_mg: Math.round(nutrients.sodium_mg), protein_g: Math.round(nutrients.protein_g), calories: Math.round(nutrients.calories) },
    weightG: estimate.weightG, method: estimate.method + (adjustments.length ? `，并计入${adjustments.join('、')}调整` : '') };
}
export function enrichTakeoutNutrition(restaurants: Restaurant[], foods: Record<string, unknown>[]): Restaurant[] {
  const catalog = foods.map(food => {
    const name = typeof food.name === 'string' ? normalizedName(food.name) : '';
    const base = numeric(food.base_weight);
    if (!name || !base || numeric(food.carbs) === null || numeric(food.sodium) === null || numeric(food.calories) === null) return null;
    return { food, name, base };
  }).filter((item): item is { food: Record<string, unknown>; name: string; base: number } => item !== null);
  const findReference = (dish: TakeoutDish) => {
    const matches = catalog.filter(item => item.name === normalizedName(dish.name));
    return matches.length === 1 ? matches[0] : undefined;
  };
  return restaurants.map(restaurant => ({ ...restaurant, dishes: restaurant.dishes.map(dish => {
    if (dish.nutritionSource !== 'unknown' || Object.values(dish.nutrition).some(value => value !== null)) return dish;
    const reference = findReference(dish);
    if (reference) {
      const scale = 200 / reference.base, value = (key: string) => {
        const amount = numeric(reference.food[key]);
        return amount === null ? null : Number((amount * scale).toFixed(1));
      };
      return { ...dish, nutrition: { carbs_g: value('carbs'), sodium_mg: value('sodium'), protein_g: value('protein'), calories: value('calories') },
        nutritionSource: 'estimated' as NutritionSource, weightG: 200,
        nutritionNote: `依据膳待标准菜品库唯一同名菜「${String(reference.food.name)}」按约200g整份估算；商家实际份量、配方和调味未核验，不是商家营养标注。` };
    }
    const estimate = estimateTakeoutNutrition(dish);
    return { ...dish, nutrition: estimate.nutrients, nutritionSource: 'estimated' as NutritionSource, weightG: estimate.weightG,
      nutritionNote: `未找到唯一同名标准菜；依据菜名识别的${estimate.method}估算。商家实际份量、主辅料、用油和调味未核验，数值用于保守筛选，不是商家营养标注。` };
  }) }));
}
export function rankTakeout(restaurants: Restaurant[], ctx: TakeoutContext) {
  const allocation = calculateMealBudget(ctx.meals, ctx.profile, ctx.date, ctx.time);
  const budget = allocation.budget ?? null;
  const recent = ctx.meals.filter(m => m.eaten_date >= daysBefore(ctx.date, 6) && m.eaten_date <= ctx.date);
  const prefs = ctx.preferences;
  const feedback = new Map(ctx.feedback.map(f => [f.dish_key, f]));
  const insights = takeoutInsights(ctx);
  const positiveFeedback = ctx.feedback.filter(f => f.preference === 'like' || f.favorite).map(f => normalizedName(f.food_name));
  const learnedAffinity = (name: string) => Math.min(4, positiveFeedback.filter(food => food === name || food.includes(name) || name.includes(food)).length * 2);
  const favorites = strings(ctx.profile.favorite_foods).map(normalizedName);
  const tastes = strings(ctx.profile.tastes).filter(t => t.length < 12);
  const ranked: RankedDish[] = [];
  const recentDishNames = recent.map(m => normalizedName(m.food_name));
  const recentRiskCounts = recent.reduce((counts, meal) => {
    const value = normalizedName(meal.food_name);
    if (sugaryPattern.test(value)) counts.sugary++;
    if (heavySaucePattern.test(value) || processedMeatPattern.test(value)) counts.salty++;
    if (refinedCarbPattern.test(value)) counts.refined++;
    return counts;
  }, { sugary: 0, salty: 0, refined: 0 });
  let excluded = 0;
  for (const restaurant of restaurants) {
    if (restaurant.distanceM !== null && restaurant.distanceM > prefs.radiusM) continue;
  const restaurantFeedback = ctx.feedback.filter(f => f.restaurant_id === restaurant.id);
    for (const dish of restaurant.dishes) {
      const key = dishKey(restaurant.id, dish.id), f = feedback.get(key), features = dishFeatures(dish), n = dish.nutrition;
      const reasons: string[] = [], warnings: string[] = [];
      const allergyTerms = prefs.allergens.flatMap(a => allergenAliases[a] ?? [a]);
      if (dish.available === false || f?.unavailable || f?.preference === 'dislike' || containsAny(features.content, prefs.dislikes) || containsAny([...dish.allergens, features.content].join(' '), allergyTerms)) { excluded++; continue; }
      // Unknown ingredients cannot satisfy a strict allergy or vegetarian requirement.
      if ((prefs.allergens.length > 0 || prefs.vegetarian) && (!dish.ingredientsComplete || dish.ingredients.length === 0) || prefs.vegetarian && features.meat) { excluded++; continue; }
      if (prefs.budget !== null && dish.price !== null && dish.price > prefs.budget) { excluded++; continue; }
      const complete = n.carbs_g !== null && n.sodium_mg !== null;
      if (budget && (n.carbs_g !== null && n.carbs_g > budget.carbs.available || n.sodium_mg !== null && n.sodium_mg > budget.sodium.available)) { excluded++; continue; }
      let budgetStatus: RankedDish['budgetStatus'] = 'unknown';
      if (budget && complete) budgetStatus = dish.nutritionSource === 'merchant' ? 'label_within' : dish.nutritionSource === 'reference' ? 'reference_within' : 'estimated_within';
      if (prefs.strictNutrition && budgetStatus !== 'label_within') { excluded++; continue; }
      const evidence = budgetStatus === 'label_within' ? 30 : budgetStatus === 'reference_within' ? 20 : budgetStatus === 'estimated_within' ? 10 : 0;
      if (budgetStatus === 'label_within') reasons.push('按商家标注与本餐剩余额度比较未超出；仍以实际规格和摄入为准');
      else if (budgetStatus !== 'unknown') warnings.push('数值来自参考配方或估算，仅供比较，不能证明满足严格额度');
      else warnings.push('营养或当天摄入信息不完整，无法验证本餐碳水和钠额度');
      if (dish.nutritionSource === 'estimated') warnings.push('每份四项数值为标准份量估算，并非商家实测；实际份量、配方、烹调和调味可造成明显偏差');
      else if (dish.nutritionSource === 'unknown') warnings.push('商家未提供可用的每份营养数据');
      const name = normalizedName(dish.name);
      const tasteMatch = tastes.filter(t => containsAny([...dish.tastes, features.content].join(' '), [t]));
      let preference = Math.min(15, tasteMatch.length * 5) + (favorites.some(x => x === name) ? 5 : 0) + (f?.preference === 'like' || positiveFeedback.includes(name) ? 5 : 0) + learnedAffinity(name);
      preference = Math.min(25, preference);
      if (tasteMatch.length) reasons.push('匹配口味：' + tasteMatch.join('、'));
      if (f?.preference === 'like' || positiveFeedback.includes(name)) reasons.push('你之前喜欢或收藏过这道菜');
      let balance = features.roles.length * 4;
      const disease = String(ctx.profile.disease);
      const knownNutrition = n.carbs_g !== null && n.sodium_mg !== null;
      if (!knownNutrition) warnings.push('营养未知：以下仅按菜名、描述和制作方式做保守排序，不能证明适合糖尿病或高血压');
      if (features.sugary) { balance -= ['diabetes', 'both'].includes(disease) ? 12 : 5; warnings.push('名称或描述提示含糖饮品、甜酱或甜品，糖尿病需优先核对配方'); }
      if (features.refinedCarb && ['diabetes', 'both'].includes(disease)) { balance -= 6; warnings.push('名称提示精制主食或面点，碳水和份量未知，糖尿病需核对'); }
      if (features.salty || features.processedMeat) { balance -= ['hypertension', 'both'].includes(disease) ? 12 : 4; warnings.push('名称或描述提示重酱、腌制或加工肉，钠含量需向商家确认'); }
      if (features.fried) { balance -= ['diabetes', 'hypertension', 'both'].includes(disease) ? 5 : 3; warnings.push('描述涉及煎炸，油量和裹粉未知'); }
      if (['diabetes', 'both'].includes(disease) && recentRiskCounts.sugary >= 2 && features.sugary) { balance -= 4; warnings.push('近7天已有多次含糖线索，本次优先避免重复'); }
      if (['hypertension', 'both'].includes(disease) && recentRiskCounts.salty >= 2 && (features.salty || features.processedMeat)) { balance -= 4; warnings.push('近7天已有多次高钠风险线索，本次优先避免重复'); }
      if (features.roles.length === 1 && ['diabetes', 'hypertension', 'both'].includes(disease)) warnings.push('当前菜品结构线索单一，建议核对是否需要搭配非淀粉蔬菜和明确蛋白来源');
      const gapRoles = features.roles.filter(role => insights.gaps.includes(role as 'staple' | 'protein' | 'vegetable'));
      if (gapRoles.length) { balance += Math.min(5, gapRoles.length * 3); reasons.push('用于补足近7天缺少的饮食结构：' + gapRoles.join('、')); }
      // Do not award “low sodium” or GI points from dish names; do not reward zero-carb by default.
      if (ctx.time === '早上' && /粥|包子|鸡蛋|牛奶|全麦|馒头/.test(dish.name)) balance += 3;
      balance = Math.max(0, Math.min(20, balance));
      if (features.roles.length) reasons.push('菜名/配料提示包含' + features.roles.map(r => ({ staple: '主食', protein: '蛋白来源', vegetable: '蔬菜' }[r])).join('、') + '，不是营养测量结果');
      if (prefs.hypoMeds && dish.nutritionSource === 'unknown') warnings.push('你设置了易致低血糖用药：本菜碳水未知，请遵循原有进餐与用药安排');
      const restaurantRating = restaurantFeedback.find(f => numeric(f.delivery_rating) !== null || numeric(f.value_rating) !== null);
      const experienceBonus = restaurantRating ? Math.round(((numeric(restaurantRating.delivery_rating) ?? 3) + (numeric(restaurantRating.value_rating) ?? 3) - 6) * 1.5) : 0;
      let practicality = restaurant.distanceM === null ? 0 : Math.max(0, 10 * (1 - restaurant.distanceM / prefs.radiusM));
      practicality = Math.max(0, Math.min(15, practicality + experienceBonus));
      if (dish.price !== null) practicality += 5; else warnings.push('价格未知，无法确认符合金额预算');
      if (restaurant.deliveryKnown !== true) warnings.push('未确认可配送至你的位置，请在外卖平台核对');
      if (dish.available === null) warnings.push('当前是否在售未知');
      const age = Date.now() - Date.parse(dish.fetchedAt);
      if (!Number.isFinite(age) || age > 24 * 3600000) warnings.push('数据已超过一天或时间未知，请核对菜单');
      const repetitions = recent.filter(m => normalizedName(m.food_name) === name).length;
      const variety = Math.max(0, 10 - repetitions * 3);
      if (recentDishNames.includes(name)) warnings.push('近7天已记录过同名菜，降低重复推荐');
      if (!repetitions) reasons.push('近7天记录中未发现同名菜');
      const breakdown = { evidence, preference, balance, practicality: Math.round(practicality), variety };
      const confidence = confidenceFor(dish, budgetStatus);
      const recommendationType: RecommendationType = budgetStatus === 'label_within' ? 'evidence_priority' : gapRoles.length ? 'structure_balance' : preference >= 15 ? 'preference_match' : practicality >= 10 ? 'convenience' : 'health_priority';
      ranked.push({ key, restaurantId: restaurant.id, restaurantName: restaurant.name, dish, roles: features.roles, confidence, recommendationType,
        score: Object.values(breakdown).reduce((sum, v) => sum + v, 0), breakdown, reasons, warnings: [...new Set(warnings)], budgetStatus });
    }
  }
  ranked.sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));
  // Greedy diversity re-ranking keeps high-scoring alternatives visible without relaxing filters.
  const diverse: RankedDish[] = [], pending = [...ranked], seen = new Map<string, number>();
  while (pending.length) {
    pending.sort((a, b) => (b.score - (seen.get(b.restaurantId) ?? 0) * 5) - (a.score - (seen.get(a.restaurantId) ?? 0) * 5) || a.key.localeCompare(b.key));
    const next = pending.shift()!; diverse.push(next); seen.set(next.restaurantId, (seen.get(next.restaurantId) ?? 0) + 1);
  }
  return { ranked: diverse, budget, budgetMessage: allocation.error ?? '', excluded, policyVersion: TAKEOUT_POLICY, insights };
}
export function buildTakeoutPlans(ranked: RankedDish[], ctx: TakeoutContext): TakeoutPlan[] {
  const budget = calculateMealBudget(ctx.meals, ctx.profile, ctx.date, ctx.time).budget;
  const groups = new Map<string, RankedDish[]>();
  for (const item of ranked) groups.set(item.restaurantId, [...(groups.get(item.restaurantId) ?? []), item]);
  const plans: TakeoutPlan[] = [];
  for (const [id, all] of groups) {
    const pool = all.slice(0, 24); // Bounded search is disclosed; no claim of a global optimum.
    const choices: RankedDish[][] = pool.filter(i => dishFeatures(i.dish).verifiedRoles.length === 3).map(i => [i]);
    for (let a = 0; a < pool.length; a++) for (let b = a + 1; b < pool.length; b++) {
      const ab = [pool[a], pool[b]];
      if (new Set(ab.flatMap(i => dishFeatures(i.dish).verifiedRoles)).size === 3) choices.push(ab);
      for (let c = b + 1; c < pool.length; c++) {
        const trio = [...ab, pool[c]];
        if (new Set(trio.flatMap(i => dishFeatures(i.dish).verifiedRoles)).size === 3) choices.push(trio);
      }
    }
    const feasible: TakeoutPlan[] = [];
    for (const items of choices) {
      if (new Set(items.map(i => normalizedName(i.dish.name))).size !== items.length) continue;
      const price = items.every(i => i.dish.price !== null) ? items.reduce((s, i) => s + i.dish.price!, 0) : null;
      if (ctx.preferences.budget !== null && price !== null && price > ctx.preferences.budget) continue;
      const nutrition = Object.fromEntries(Object.keys(emptyNutrients()).map(key => {
        const k = key as keyof Nutrients;
        return [k, items.every(i => i.dish.nutrition[k] !== null) ? items.reduce((s, i) => s + i.dish.nutrition[k]!, 0) : null];
      })) as Nutrients;
      if (budget && (nutrition.carbs_g !== null && nutrition.carbs_g > budget.carbs.available || nutrition.sodium_mg !== null && nutrition.sodium_mg > budget.sodium.available)) continue;
      const complete = items.every(i => i.dish.nutrition.carbs_g !== null && i.dish.nutrition.sodium_mg !== null);
      const status: RankedDish['budgetStatus'] = items.every(i => i.budgetStatus === 'label_within') ? 'label_within'
        : !budget || !complete ? 'unknown'
        : items.some(i => i.dish.nutritionSource === 'estimated') ? 'estimated_within' : 'reference_within';
      if (ctx.preferences.strictNutrition && status !== 'label_within') continue;
      feasible.push({ key: items.map(i => i.key).sort().join('|'), restaurantId: id, restaurantName: items[0].restaurantName, items,
        score: Math.round(items.reduce((s, i) => s + i.score, 0) / items.length), price, nutrition, status,
        warnings: [...new Set([...items.flatMap(i => i.warnings), '按商家整份组合；不含未知配送费、包装费和优惠。配料信息仍应向商家核对。'])] });
    }
    feasible.sort((a, b) => b.score - a.score || a.items.length - b.items.length || a.key.localeCompare(b.key));
    plans.push(...feasible.slice(0, 2));
  }
  return plans.sort((a, b) => b.score - a.score || a.key.localeCompare(b.key)).slice(0, 12);
}
