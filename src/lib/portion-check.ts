// “能不能吃 · 几口”快查：按疾病目标给出单次安全份量与“约几口”。
import { numeric } from './recommendation';

export type CheckResult = {
  found: boolean;
  estimated?: boolean;
  name: string;
  gi: string | null;
  per100: { carbs: number | null; sodium: number | null; calories: number | null };
  portionG: number;
  bites: number;
  reason: string;
};

export function checkPortion(food: Record<string, unknown> | null, name: string, disease: string): CheckResult {
  if (!food) {
    return { found: false, name, gi: null, per100: { carbs: null, sodium: null, calories: null }, portionG: 0, bites: 0, reason: '菜库里没找到这道菜，请换个更准确的菜名。' };
  }
  const base = numeric(food.base_weight);
  const carbs = numeric(food.carbs), sodium = numeric(food.sodium), calories = numeric(food.calories);
  const per = (n: number | null) => (n === null || !base) ? null : Number((n * 100 / base).toFixed(1));
  const per100 = { carbs: per(carbs), sodium: per(sodium), calories: per(calories) };
  const gi = food.gi_index ? String(food.gi_index) : null;

  const isDiab = disease === 'diabetes' || disease === 'both';
  const isHt = disease === 'hypertension' || disease === 'both';
  // 作为加餐/单品的“一次安全量”上限
  const carbCap = isDiab ? 15 : 40;     // 克
  const sodiumCap = isHt ? 300 : 900;   // 毫克

  let portionG = 200;
  const reasons: string[] = [];
  if (per100.carbs != null && per100.carbs > 0) {
    const capG = (carbCap / per100.carbs) * 100;
    if (capG < portionG) { portionG = capG; if (isDiab) reasons.push(`控糖：一次碳水建议 ≤ ${carbCap} g`); }
  }
  if (per100.sodium != null && per100.sodium > 0) {
    const capG = (sodiumCap / per100.sodium) * 100;
    if (capG < portionG) { portionG = capG; if (isHt) reasons.push(`低钠：一次钠建议 ≤ ${sodiumCap} mg`); }
  }
  portionG = Math.min(200, Math.max(10, Math.round(portionG)));
  const bites = Math.max(1, Math.round(portionG / 15));
  if (gi === '高' && isDiab) reasons.push('高 GI，尽量少食并搭配蔬菜/蛋白');

  const reason = reasons.filter(Boolean).join('；') || '按常规份量（≤ 200 g）即可，注意搭配蔬菜。';
  return { found: true, name, gi, per100, portionG, bites, reason };
}
