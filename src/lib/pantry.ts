// “此刻可吃”决策：用冰箱/现有食材匹配菜库中能做的菜。
// 启发式匹配（菜名 → 隐含食材 → 与现有食材比对），非精确食谱数据。
import { numeric, strings, type Food } from './recommendation';
import { impliedIngredients, covers, normalizeIngredient } from './ingredients';

export type NowEatResult = {
  food: Food;
  matched: string[];
  missing: string[];
  coverage: number;
  canMakeNow: boolean;
  price: number;        // 粗略人均成本（元），用于可负担排序
  priceLevel: '低' | '中' | '高';
  reqFit: number;       // 0..1，越高越符合「少油/少盐/清淡」等需求
  reqConflicts: string[]; // 与需求冲突的说明（偏油/偏咸/含辣/油炸）
};

// 粗略成本估计：蛋白菜 > 蔬菜 > 主食/小吃。
function roughPrice(food: Food): number {
  const diet = String(food.diet_type ?? '');
  const cat = String(food.dish_category ?? '');
  const base = diet === '纯荤' ? 6 : diet === '半荤半素' ? 4.5 : 2.5;
  if (cat === '主食') return Math.min(base, 2.5);
  if (cat === '小吃') return 2;
  return base;
}

// 根据用户表达的需求（少油/少盐/清淡/不吃辣/不油炸）给出软性契合度，只影响排序，不影响硬性“能否做”。
function requirementFit(food: Food, requirements: string[]): { fit: number; conflicts: string[] } {
  if (!requirements.length) return { fit: 1, conflicts: [] };
  const joined = requirements.join(' ');
  const name = String(food.name ?? '');
  const methods = strings(food.cooking_methods);
  const base = numeric(food.base_weight);
  const fatPer100 = base ? (numeric(food.fat) ?? 0) * 100 / base : null;
  const sodiumPer100 = base ? (numeric(food.sodium) ?? 0) * 100 / base : null;
  const conflicts: string[] = [];
  let penalty = 0;

  if (/少油|低油|不油腻/.test(joined)) {
    const oily = methods.some(m => /炸|煎|爆|油焖|红烧/.test(m)) || (fatPer100 !== null && fatPer100 > 15);
    if (oily) { penalty += 2; conflicts.push('偏油'); }
  }
  if (/少盐|低盐|低钠|淡口/.test(joined)) {
    const salty = /咸|酱|卤|腌|腊|榨菜|梅菜|豆豉/.test(name) || (sodiumPer100 !== null && sodiumPer100 > 600);
    if (salty) { penalty += 2; conflicts.push('偏咸'); }
  }
  if (/不辣|不要辣|不吃辣|免辣/.test(joined)) {
    const spicy = /辣|麻/.test(name) || methods.some(m => /辣|麻/.test(m));
    if (spicy) { penalty += 3; conflicts.push('含辣'); }
  }
  if (/不炸|不要油炸|不吃油炸|免炸/.test(joined)) {
    if (methods.some(m => /炸/.test(m))) { penalty += 3; conflicts.push('油炸'); }
  }
  if (/清淡/.test(joined)) {
    const heavy = methods.some(m => /炸|煎|爆|油焖|红烧/.test(m)) || /辣|麻|红烧|酱|咸/.test(name) || (fatPer100 !== null && fatPer100 > 10);
    if (heavy) penalty += 1;
  }
  const fit = Math.max(0, 1 - penalty / 10);
  return { fit: Number(fit.toFixed(2)), conflicts: [...new Set(conflicts)] };
}

export function matchNow(available: string[], foods: Food[], requirements: string[] = []): NowEatResult[] {
  const avail = available.map(normalizeIngredient).filter(Boolean);
  const results: NowEatResult[] = [];
  for (const food of foods) {
    const name = typeof food.name === 'string' ? food.name.trim() : '';
    if (!name) continue;
    const required = impliedIngredients(name);
    if (!required.length) continue;
    const matched = required.filter(kw => covers(kw, avail));
    const missing = required.filter(kw => !covers(kw, avail));
    const coverage = required.length ? matched.length / required.length : 0;
    const price = roughPrice(food);
    const req = requirementFit(food, requirements);
    // 至少命中 1 个主料才进入候选；覆盖 ≥2/3 视为“现在就能做”。
    results.push({
      food, matched, missing, coverage: Number(coverage.toFixed(2)),
      canMakeNow: coverage >= 0.66 && matched.length >= 1,
      price, priceLevel: price <= 3.5 ? '低' : price <= 6 ? '中' : '高',
      reqFit: req.fit, reqConflicts: req.conflicts,
    });
  }
  results.sort((a, b) =>
    (b.canMakeNow ? 1 : 0) - (a.canMakeNow ? 1 : 0) ||
    b.reqFit - a.reqFit ||
    b.coverage - a.coverage ||
    a.missing.length - b.missing.length ||
    a.price - b.price ||
    String(a.food.name).localeCompare(String(b.food.name), 'zh-CN'));
  return results;
}
