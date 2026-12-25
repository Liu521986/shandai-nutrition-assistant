export const TASTE_TRAINING_VERSION = 'weekly-staircase-v2';
export type TasteSide = 'left' | 'right' | 'same' | 'none';
export type Confidence = 'low' | 'medium' | 'high';
export type FlavorStrategy = 'aromatics' | 'acid' | 'mushroom' | 'spice' | 'herbs';
export type TasteTrial = {
  dish_name: string;
  baseline_salt_g: number;
  left_ratio: number;
  right_ratio: number;
  chosen_side: TasteSide;
  confidence: Confidence;
  difference_detected?: boolean | null;
  flavor_strategy?: FlavorStrategy | null;
  created_at?: string;
};

export type FoodTraining = ReturnType<typeof nextTastePair> & {
  name: string;
  baselineSaltG: number;
  nextEligibleAt: string | null;
  trainingDue: boolean;
  history: TasteTrial[];
};

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const safe = (n: unknown, fallback = 0) => typeof n === 'number' && Number.isFinite(n) ? n : fallback;
const GRID = Array.from({ length: 30 }, (_, i) => 0.01 + i * 0.01);
const isLowerPreferred = (trial: TasteTrial) =>
  (trial.chosen_side === 'left' && trial.left_ratio < trial.right_ratio) ||
  (trial.chosen_side === 'right' && trial.right_ratio < trial.left_ratio);

function validTrials(trials: TasteTrial[]) {
  return trials.filter(t => t && Number.isFinite(t.left_ratio) && Number.isFinite(t.right_ratio) &&
    t.left_ratio >= 0.5 && t.left_ratio <= 1 && t.right_ratio >= 0.5 && t.right_ratio <= 1 &&
    t.left_ratio !== t.right_ratio && ['left', 'right', 'same', 'none'].includes(t.chosen_side));
}

// Fit a conservative psychometric threshold from explicit detected/not-detected answers.
export function inferTaste(trials: TasteTrial[]) {
  const valid = validTrials(trials);
  const observations = valid.filter(t => typeof t.difference_detected === 'boolean');
  const posterior = GRID.map(threshold => {
    const logWeight = observations.reduce((sum, trial) => {
      const gap = Math.abs(trial.left_ratio - trial.right_ratio);
      const detectedProbability = 0.08 + 0.84 / (1 + Math.exp(-(gap - threshold) / 0.018));
      const probability = trial.difference_detected ? detectedProbability : 1 - detectedProbability;
      const confidenceWeight = trial.confidence === 'high' ? 1 : trial.confidence === 'low' ? 0.55 : 0.8;
      return sum + Math.log(clamp(probability, 0.02, 0.98)) * confidenceWeight;
    }, 0);
    return { threshold, weight: logWeight };
  });
  const peak = Math.max(...posterior.map(p => p.weight));
  const weights = posterior.map(p => ({ ...p, weight: Math.exp(p.weight - peak) }));
  const total = weights.reduce((sum, p) => sum + p.weight, 0) || 1;
  const mean = weights.reduce((sum, p) => sum + p.threshold * p.weight, 0) / total;
  const variance = weights.reduce((sum, p) => sum + (p.threshold - mean) ** 2 * p.weight, 0) / total;
  const sorted = [...weights].sort((a, b) => a.threshold - b.threshold);
  let cumulative = 0, low = sorted[0].threshold, high = sorted.at(-1)!.threshold;
  for (const p of sorted) { cumulative += p.weight / total; if (cumulative >= 0.1) { low = p.threshold; break; } }
  cumulative = 0;
  for (const p of sorted) { cumulative += p.weight / total; if (cumulative >= 0.9) { high = p.threshold; break; } }
  const confidence: Confidence = observations.length < 4 ? 'low' : observations.length < 8 || Math.sqrt(variance) > 0.06 ? 'medium' : 'high';
  return {
    threshold: Number(mean.toFixed(3)), low: Number(low.toFixed(2)), high: Number(high.toFixed(2)),
    uncertainty: Number(Math.sqrt(variance).toFixed(3)), confidence, trials: valid.length,
    discriminationTrials: observations.length,
  };
}

function staircase(trials: TasteTrial[]) {
  let lower = 0.95;
  let passedAtLevel = 0;
  for (const trial of validTrials(trials)) {
    if (typeof trial.difference_detected !== 'boolean') continue;
    const observedLower = Math.min(trial.left_ratio, trial.right_ratio);
    if (Math.abs(observedLower - lower) > 0.011) continue;
    const accepted = !trial.difference_detected && (isLowerPreferred(trial) || trial.chosen_side === 'same');
    if (accepted) {
      passedAtLevel += 1;
      if (passedAtLevel >= 2) { lower = Math.max(0.5, Number((lower - 0.05).toFixed(2))); passedAtLevel = 0; }
    } else {
      passedAtLevel = 0;
    }
  }
  return { lower, passedAtLevel };
}

export function nextTastePair(trials: TasteTrial[], baselineSaltG: number) {
  const inferred = inferTaste(trials);
  const baseline = clamp(safe(baselineSaltG, 5), 0.1, 30);
  const progress = staircase(trials);
  const lower = progress.lower;
  const upper = Number(Math.min(1, lower + 0.05).toFixed(2));
  const reversed = validTrials(trials).length % 2 === 1;
  const leftRatio = reversed ? upper : lower;
  const rightRatio = reversed ? lower : upper;
  const successes = progress.passedAtLevel;
  return {
    ...inferred,
    leftRatio, rightRatio,
    leftSaltG: Number((baseline * leftRatio).toFixed(2)),
    rightSaltG: Number((baseline * rightRatio).toFixed(2)),
    stageRatio: lower,
    stageSuccesses: successes,
    stageRequired: 2,
    informationGain: inferred.uncertainty,
  };
}

export function flavorStrategyAdvice(strategy: FlavorStrategy) {
  const advice: Record<FlavorStrategy, string> = {
    aromatics: '用葱、姜、蒜或洋葱先煸出香气，盐量保持本轮配方不变。',
    acid: '出锅前加少量醋或柠檬汁提味，盐量保持本轮配方不变。',
    mushroom: '加入香菇、菌菇或番茄增加鲜味，盐量保持本轮配方不变。',
    spice: '用辣椒、花椒或孜然增加风味层次，盐量保持本轮配方不变。',
    herbs: '用香菜、紫苏、葱花等香草提香，盐量保持本轮配方不变。',
  };
  return advice[strategy];
}

export function saltTrainingInsight(summary: ReturnType<typeof inferTaste>, disease: string) {
  const goal = disease === 'hypertension' || disease === 'both' ? '减盐适应训练' : '味觉适应训练';
  if (!summary.trials) return `从平时用盐量的 95% 开始。每周比较一次，连续两次未察觉差异且接受低盐样本后，再降低 5%。这是一项${goal}，不能替代医嘱。`;
  if (!summary.discriminationTrials) return `已记录 ${summary.trials} 轮偏好，但旧记录没有“是否察觉差异”的答案。新训练将重新建立辨别基线，不把旧偏好误当作适应证据。`;
  return `已完成 ${summary.discriminationTrials} 轮辨别记录。当前估计可察觉的盐度差约为 ${Math.round(summary.threshold * 100)} 个百分点（范围 ${Math.round(summary.low * 100)}–${Math.round(summary.high * 100)}）。每周一次；同一盐度连续两次未察觉且接受低盐样本后，才进入下一档。`;
}
