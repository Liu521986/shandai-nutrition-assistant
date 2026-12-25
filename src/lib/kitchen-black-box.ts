export type NutrientKind = 'sodium' | 'sugar' | 'fat';
export type ReadingSource = 'manual' | 'bluetooth';

export type Condiment = {
  id: string;
  name: string;
  sodiumMgPer100g: number;
  sugarGPer100g: number;
  fatGPer100g: number;
  labelVerified?: boolean;
};

export type SeasoningEvent = {
  id: string;
  condimentId: string;
  potName: string;
  beforeG: number;
  afterG: number;
  source: ReadingSource;
  createdAt: string;
  confirmed?: boolean;
};

export type DinerPortion = {
  id: string;
  name: string;
  eatenG: number;
};

export const DEFAULT_CONDIMENTS: Condiment[] = [
  { id: 'salt', name: '食盐', sodiumMgPer100g: 39300, sugarGPer100g: 0, fatGPer100g: 0 },
  { id: 'light-soy', name: '生抽', sodiumMgPer100g: 5500, sugarGPer100g: 4, fatGPer100g: 0 },
  { id: 'dark-soy', name: '老抽', sodiumMgPer100g: 3700, sugarGPer100g: 8, fatGPer100g: 0 },
  { id: 'oyster-sauce', name: '蚝油', sodiumMgPer100g: 4500, sugarGPer100g: 12, fatGPer100g: 0 },
  { id: 'doubanjiang', name: '豆瓣酱', sodiumMgPer100g: 7000, sugarGPer100g: 8, fatGPer100g: 12 },
  { id: 'sugar', name: '白糖', sodiumMgPer100g: 0, sugarGPer100g: 100, fatGPer100g: 0 },
  { id: 'oil', name: '食用油', sodiumMgPer100g: 0, sugarGPer100g: 0, fatGPer100g: 100 },
  { id: 'hotpot-dip', name: '火锅蘸料', sodiumMgPer100g: 3500, sugarGPer100g: 9, fatGPer100g: 22 },
];

const finiteNonNegative = (value: number) => Number.isFinite(value) && value >= 0;
const round = (value: number, digits = 1) => Number(value.toFixed(digits));

export function eventAmount(event: SeasoningEvent) {
  if (!finiteNonNegative(event.beforeG) || !finiteNonNegative(event.afterG)) return 0;
  return round(Math.max(0, event.beforeG - event.afterG), 1);
}

export function reconstructIntake(
  condiments: Condiment[],
  events: SeasoningEvent[],
  portions: DinerPortion[],
  outputWeightG: number,
  residuePercent = 0,
) {
  const catalog = new Map(condiments.map(item => [item.id, item]));
  const validEvents = events.map(event => {
    const condiment = catalog.get(event.condimentId);
    const amountG = eventAmount(event);
    const retention = Math.max(0, Math.min(1, 1 - (finiteNonNegative(residuePercent) ? residuePercent : 0) / 100));
    const validLabel = condiment && [condiment.sodiumMgPer100g, condiment.sugarGPer100g, condiment.fatGPer100g].every(finiteNonNegative);
    return {
      ...event,
      name: condiment?.name ?? '未知调味品',
      amountG,
      sodiumMg: validLabel ? amountG * condiment.sodiumMgPer100g / 100 * retention : 0,
      sugarG: validLabel ? amountG * condiment.sugarGPer100g / 100 * retention : 0,
      fatG: validLabel ? amountG * condiment.fatGPer100g / 100 * retention : 0,
      valid: Boolean(validLabel) && amountG > 0 && event.confirmed !== false,
    };
  });
  const valid = validEvents.filter(event => event.valid);
  const totals = {
    sodiumMg: round(valid.reduce((sum, event) => sum + event.sodiumMg, 0)),
    sugarG: round(valid.reduce((sum, event) => sum + event.sugarG, 0), 2),
    fatG: round(valid.reduce((sum, event) => sum + event.fatG, 0), 2),
  };
  const sourceMap = new Map<string, { id: string; name: string; amountG: number; sodiumMg: number }>();
  for (const event of valid) {
    const previous = sourceMap.get(event.condimentId);
    sourceMap.set(event.condimentId, { id: event.condimentId, name: event.name, amountG: (previous?.amountG ?? 0) + event.amountG, sodiumMg: (previous?.sodiumMg ?? 0) + event.sodiumMg });
  }
  const sodiumSources = [...sourceMap.values()].filter(source => source.sodiumMg > 0)
    .map(source => ({ ...source, amountG: round(source.amountG), sodiumMg: round(source.sodiumMg), percent: totals.sodiumMg > 0 ? round(source.sodiumMg / totals.sodiumMg * 100) : 0 }))
    .sort((a, b) => b.sodiumMg - a.sodiumMg);
  const safeOutput = finiteNonNegative(outputWeightG) && outputWeightG > 0 ? outputWeightG : 0;
  const assignedG = portions.reduce((sum, person) => sum + (finiteNonNegative(person.eatenG) ? person.eatenG : 0), 0);
  const allocationValid = valid.length > 0 && safeOutput > 0 && assignedG <= safeOutput && portions.every(person => finiteNonNegative(person.eatenG));
  const diners = portions.map(portion => {
    const eatenG = finiteNonNegative(portion.eatenG) ? portion.eatenG : 0;
    const share = allocationValid ? eatenG / safeOutput : 0;
    return {
      ...portion,
      eatenG,
      share: round(share * 100),
      sodiumMg: allocationValid ? round(totals.sodiumMg * share) : null,
      sugarG: allocationValid ? round(totals.sugarG * share, 2) : null,
      fatG: allocationValid ? round(totals.fatG * share, 2) : null,
    };
  });
  const issues: string[] = [];
  if (!valid.length) issues.push('尚无有效调味记录。');
  if (!safeOutput) issues.push('请填写出锅净重，才能分摊到个人。');
  if (valid.length !== events.length) issues.push('存在无效称重：瓶重必须减少，且调味品需在目录中。');
  if (safeOutput && assignedG > safeOutput) issues.push('成员食用重量超过出锅重量，已暂停个人分摊。');
  if (portions.some(person => !finiteNonNegative(person.eatenG))) issues.push('成员食用重量必须是有效的非负数。');
  if (valid.some(event => event.amountG > 200)) issues.push('单次倾倒超过 200 克，请核对是否拿错瓶子、换瓶或秤漂移。');
  if (events.some(event => event.confirmed === false)) issues.push('有秤检测到的重量变化尚未确认加入锅中。');
  if (valid.some(event => !catalog.get(event.condimentId)?.labelVerified)) issues.push('部分调味品使用常见参考值，请按实际包装标签校准。');
  if (safeOutput && assignedG < safeOutput * 0.5) issues.push('仍有较多成品未分配，个人结果只覆盖已填写的食用量。');
  const confidence = issues.length ? 'low' : 'medium';
  return { events: validEvents, totals, sodiumSources, diners, allocationValid, outputWeightG: safeOutput, assignedG: round(assignedG), unassignedG: round(Math.max(0, safeOutput - assignedG)), issues, confidence };
}
