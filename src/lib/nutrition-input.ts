import { numeric } from '@/lib/recommendation';

export type NutritionDraft = { food_name: string; weight_g: number | null; carbs_g: number | null; sodium_mg: number | null; calories: number | null; protein_g: number | null };

// Accept a numeric value, optionally with the field's expected unit.
// Tolerates common model wording: 约45克、45克左右、45-55克（区间取中值）。
function amount(value: unknown, unit: string) {
  if (value === null || value === undefined || typeof value === 'boolean') return null;
  if (typeof value === 'number') return numeric(value);
  if (typeof value !== 'string') return null;
  const s = value.trim()
    .replace(/^(?:约|大约|大概|差不多)\s*/, '')
    .replace(/\s*(?:左右|上下|以内|以上|以下)\s*$/, '');
  const range = s.match(new RegExp(`^(\\d+(?:\\.\\d+)?)\\s*(?:${unit})?\\s*[-~—～到至]\\s*(\\d+(?:\\.\\d+)?)\\s*(?:${unit})?$`, 'i'));
  if (range) {
    const mid = (Number(range[1]) + Number(range[2])) / 2;
    return Number.isFinite(mid) && mid >= 0 ? mid : null;
  }
  const match = s.match(new RegExp(`^(\\d+(?:\\.\\d+)?|\\.\\d+)\\s*(?:${unit})?$`, 'i'));
  return match ? numeric(match[1]) : null;
}

export function normalizeNutrition(value: unknown): NutritionDraft {
  const data = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  return {
    food_name: typeof data.food_name === 'string' ? data.food_name.trim() : '',
    weight_g: amount(data.weight_g, 'g|克'), carbs_g: amount(data.carbs_g, 'g|克'),
    sodium_mg: amount(data.sodium_mg, 'mg|毫克'), calories: amount(data.calories, 'kcal|千卡|大卡'),
    protein_g: amount(data.protein_g, 'g|克'),
  };
}

