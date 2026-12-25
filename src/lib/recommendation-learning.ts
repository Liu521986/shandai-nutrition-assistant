import type { Food } from '@/lib/recommendation';

export type RecommendationEvent = {
  food_name: string;
  event_type: string;
  position?: number | null;
  score?: number | null;
  created_at?: string | null;
};

export type LearnedPreferences = {
  prefer: string[];
  avoid: string[];
  weights: Record<string, number>;
};

const EVENT_WEIGHT: Record<string, number> = {
  recorded: 4,
  accepted: 3,
  liked: 3,
  clicked: 1,
  shown: 0,
  swapped: -2,
  rejected: -3,
  disliked: -4,
};

const canonical = (value: unknown) => typeof value === 'string' ? value.trim() : '';

// Feedback is a ranking signal only. It never bypasses nutrition or allergy filters.
export function learnPreferences(events: RecommendationEvent[], foods: Food[]): LearnedPreferences {
  const validNames = new Set(foods.map(food => canonical(food.name)).filter(Boolean));
  const weights = new Map<string, number>();
  for (const event of events) {
    const name = canonical(event.food_name);
    const base = EVENT_WEIGHT[event.event_type] ?? 0;
    if (!name || !base || !validNames.has(name)) continue;
    const position = Number.isFinite(event.position) ? Number(event.position) : 0;
    const displayFactor = event.event_type === 'shown' ? 0 : Math.max(0.5, 1 - position * 0.05);
    weights.set(name, (weights.get(name) ?? 0) + base * displayFactor);
  }
  const prefer: string[] = [], avoid: string[] = [];
  for (const [name, weight] of weights) {
    if (weight >= 3) prefer.push(name);
    if (weight <= -4) avoid.push(name);
  }
  prefer.sort((a, b) => (weights.get(b) ?? 0) - (weights.get(a) ?? 0));
  avoid.sort((a, b) => (weights.get(a) ?? 0) - (weights.get(b) ?? 0));
  return { prefer: prefer.slice(0, 30), avoid: avoid.slice(0, 30), weights: Object.fromEntries(weights) };
}
