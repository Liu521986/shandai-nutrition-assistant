export type NutritionSource = 'merchant' | 'reference' | 'estimated' | 'unknown';
export type NutritionTrust = { source: NutritionSource; note: string; estimatedMeals: number; referenceMeals: number; unknownMeals: number };
export function nutritionTrust(rows: { nutrition_source?: unknown }[]): NutritionTrust {
  let estimatedMeals = 0, referenceMeals = 0, unknownMeals = 0;
  for (const row of rows) {
    const source = String(row.nutrition_source ?? 'merchant');
    if (source === 'estimated') estimatedMeals++;
    else if (source === 'reference') referenceMeals++;
    else if (source === 'unknown') unknownMeals++;
  }
  const uncertain = estimatedMeals + referenceMeals + unknownMeals;
  return { source: unknownMeals ? 'unknown' : estimatedMeals ? 'estimated' : referenceMeals ? 'reference' : 'merchant', estimatedMeals, referenceMeals, unknownMeals,
    note: uncertain ? `本次统计包含${unknownMeals}条营养未知、${estimatedMeals}条估算和${referenceMeals}条参考配方记录；总量仅覆盖已知字段，不代表实际摄入全量。` : '所含餐次均有记录的营养数值；仍受份量与商家配方差异影响。' };
}
