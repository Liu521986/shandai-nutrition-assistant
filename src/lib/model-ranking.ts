import type { Plan } from '@/lib/meal-plan';
import type { SingleOption } from '@/lib/meal-plan';

export type RankedPlan = { plan: Plan; score?: number };
export type ModelRanking = { best: number; alternatives: number[]; reason: string };

type ModelCandidate = {
  id: number;
  dishes: string[];
  score: number;
  health: number;
  taste: number;
  diversity: number;
  carbs_g: number;
  sodium_mg: number;
};

function parseResponse(raw: string): unknown {
  const cleaned = raw.replace(/```(?:json)?/g, '').trim();
  const match = cleaned.match(/\{[\s\S]*\}/);
  return JSON.parse(match?.[0] ?? cleaned);
}

async function callRanker(candidates: ModelCandidate[], preferences: string[], avoid: string[]): Promise<ModelRanking | null> {
  const key = process.env.ZHIPU_API_KEY;
  if (!key || candidates.length < 2) return null;
  try {
    const response = await fetch('https://open.bigmodel.cn/api/paas/v4/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({
        model: process.env.RECOMMENDATION_RANK_MODEL || 'glm-4-flash', temperature: 0, max_tokens: 500,
        messages: [{ role: 'user', content: `你是膳待的个性化候选排序器。以下所有候选已经通过疾病营养硬约束，不得改变、放宽或重新计算这些约束。只能在候选编号中选择，不得创造菜品。按用户口味和正负反馈排序，同时尊重候选规则分和多样性；不要提供医疗建议。偏好：${JSON.stringify(preferences.slice(0, 30))}。不喜欢：${JSON.stringify(avoid.slice(0, 30))}。候选：${JSON.stringify(candidates)}。只返回JSON：{"best":候选编号,"alternatives":[最多2个不同候选编号],"reason":"不超过70字的口味与搭配解释"}。` }],
      }),
    });
    if (!response.ok) return null;
    const data = await response.json();
    const raw = data?.choices?.[0]?.message?.content;
    if (typeof raw !== 'string') return null;
    const value = parseResponse(raw) as Record<string, unknown>;
    const best = value.best;
    const alternatives = Array.isArray(value.alternatives) ? value.alternatives : [];
    if (!Number.isInteger(best) || Number(best) < 0 || Number(best) >= candidates.length) return null;
    const validAlternatives = [...new Set(alternatives.filter((index): index is number => Number.isInteger(index) && index >= 0 && index < candidates.length && index !== best))].slice(0, 2);
    const reason = typeof value.reason === 'string' ? value.reason.trim().slice(0, 240) : '';
    return { best: Number(best), alternatives: validAlternatives, reason };
  } catch { return null; }
}

export async function rankPlansWithModel(plans: RankedPlan[], preferences: string[], avoid: string[]): Promise<ModelRanking | null> {
  const candidates = plans.map(({ plan }, id) => ({
    id,
    dishes: plan.items.map(item => `${item.role}:${item.portion.food_name}`),
    score: plan.score.total,
    health: plan.score.health,
    taste: plan.score.taste,
    diversity: plan.score.diversity,
    carbs_g: plan.totals.carbs_g,
    sodium_mg: plan.totals.sodium_mg,
  }));
  return callRanker(candidates, preferences, avoid);
}

export async function rankSinglesWithModel(options: SingleOption[], preferences: string[], avoid: string[]): Promise<ModelRanking | null> {
  const candidates = options.map((option, id) => ({
    id,
    dishes: [option.portion.food_name],
    score: option.score.total,
    health: option.score.health,
    taste: option.score.taste,
    diversity: option.score.diversity,
    carbs_g: option.portion.carbs_g,
    sodium_mg: option.portion.sodium_mg,
  }));
  return callRanker(candidates, preferences, avoid);
}
