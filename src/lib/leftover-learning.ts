export type LeftoverType = 'not_served' | 'uneaten' | 'inedible' | 'spoiled';
export type LeftoverEntry = {
  id: string;
  date: string;
  dish: string;
  person: string;
  servedG: number;
  remainingG: number;
  type: LeftoverType;
  reason: string;
  confidence: 'manual' | 'photo-estimate';
};

export function summarizeLeftovers(entries: LeftoverEntry[]) {
  const edibleWaste = entries.filter(e => e.type === 'uneaten' && e.servedG > 0 && e.remainingG >= 0 && e.remainingG <= e.servedG);
  const byDish = new Map<string, { dish: string; count: number; servedG: number; remainingG: number; ratio: number; suggestionG: number; commonReason: string }>();
  for (const e of edibleWaste) {
    const key = e.dish.trim().toLocaleLowerCase();
    const row = byDish.get(key) ?? { dish: e.dish, count: 0, servedG: 0, remainingG: 0, ratio: 0, suggestionG: 0, commonReason: '' };
    row.count += 1; row.servedG += e.servedG; row.remainingG += e.remainingG;
    byDish.set(key, row);
  }
  const dishes = [...byDish.values()].map(row => {
    row.ratio = row.servedG ? row.remainingG / row.servedG : 0;
    row.suggestionG = Math.max(0, Math.round(row.servedG / row.count * (1 - row.ratio * 0.6)));
    const reasons = edibleWaste.filter(e => e.dish.trim().toLocaleLowerCase() === row.dish.trim().toLocaleLowerCase()).map(e => e.reason).filter(Boolean);
    row.commonReason = reasons.sort((a, b) => reasons.filter(v => v === b).length - reasons.filter(v => v === a).length)[0] ?? '';
    return row;
  }).sort((a, b) => b.ratio - a.ratio);
  const categories = { not_served: 0, uneaten: 0, inedible: 0, spoiled: 0 };
  for (const entry of entries) categories[entry.type] += 1;
  return { dishes, categories, totalEntries: entries.length, edibleWasteG: edibleWaste.reduce((n, e) => n + e.remainingG, 0) };
}
