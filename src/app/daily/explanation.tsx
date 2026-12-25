import Link from "next/link";
import { Lightbulb } from "lucide-react";
import { MEAL_TIME_LABELS, round, type Candidate, type MealBudget } from "@/lib/recommendation";
import type { RecommendationLifestyle } from "@/lib/contextual-recommendation";
import BudgetSummary from "./budget-summary";

type ExplanationItem = Candidate & { role?: string | null };

const ROLE_PURPOSE: Record<string, string> = {
  staple: "本餐主食，份量计入碳水额度。",
  protein: "作为这餐的蛋白质来源。",
  vegetable: "作为这餐的蔬菜搭配。",
};

const NUTRIENTS = [
  { label: "碳水", key: "carbs_g", budgetKey: "carbs", unit: "克", color: "var(--carbs)" },
  { label: "钠", key: "sodium_mg", budgetKey: "sodium", unit: "毫克", color: "var(--sodium)" },
] as const;

const NUTRITION_PRIORITY: Record<string, string> = {
  gi: "升糖指数", fiber: "膳食纤维", carbs: "碳水份量",
  sodium: "钠含量", potassium: "钾含量", fat: "脂肪含量",
};

const TASTE_WORDING: Record<string, string> = {
  淡: "清淡", 酸: "酸味", 鲜: "鲜味", 辣: "辣味", 甜: "甜味", 咸: "咸味",
};

function lifestyleNote(items: ExplanationItem[], profile?: RecommendationLifestyle | null) {
  const reasons = items.flatMap(item => item.score.contextReasons ?? []);
  const sleep = reasons.filter(reason => reason.startsWith("睡眠不足"));
  const stress = reasons.filter(reason => reason.startsWith("压力较高"));
  const recent = sleep.length ? sleep : stress;
  if (recent.length) {
    const prefix = sleep.length ? "睡眠不足" : "压力较高";
    const lowGi = items.find(({ score }) => score.contextReasons?.some(reason => reason.startsWith(prefix) && /低GI|血糖波动/.test(reason)));
    const highFiber = items.find(({ score }) => score.contextReasons?.some(reason => reason.startsWith(prefix) && reason.includes("高纤维")));
    const examples = lowGi && lowGi === highFiber
      ? `${lowGi.portion.food_name}的升糖指数较低，纤维也比较多`
      : [lowGi && `${lowGi.portion.food_name}的升糖指数较低`, highFiber && `${highFiber.portion.food_name}的纤维比较多`].filter(Boolean).join("，");
    const sleepHours = profile?.sleepHours;
    const sleepFacts = [
      sleepHours != null && sleepHours < 6.5 && `睡了 ${round(sleepHours)} 小时`,
      profile?.sleepQuality && "睡眠质量不太好",
    ].filter(Boolean);
    const source = sleep.length ? sleepFacts.length ? `你最近一次记录里，${sleepFacts.join("，")}` : "你最近的睡眠记录提示休息不太够"
      : profile?.stressLevel != null && profile.stressLevel >= 7 ? `你最近记的压力是 ${round(profile.stressLevel)}/10` : "你最近记录的压力偏高";
    const criteria = [lowGi && "升糖指数较低", highFiber && "纤维较多"].filter(Boolean).join("或");
    if (examples) return `${source}。这次会给${criteria}的菜多加一点分，比如${examples}。`;
  }
  if (reasons.some(reason => reason.startsWith("运动量较高"))) {
    return "你记录的运动量较高，选菜时也考虑了蛋白质来源。";
  }
  if (reasons.some(reason => reason.startsWith("活动量较低"))) {
    return "参考了你填的活动量，这次也考虑了菜品的热量。";
  }
  return "";
}

function mainBenefit(items: ExplanationItem[], budget: MealBudget) {
  const staple = items.find(item => item.role === "staple")?.portion;
  const protein = items.find(item => item.role === "protein")?.portion;
  const vegetable = items.find(item => item.role === "vegetable")?.portion;
  if (staple && protein && vegetable) {
    return `这套搭得挺齐。${staple.food_name}当主食，${protein.food_name}提供蛋白质，再配上${vegetable.food_name}，一顿的三类菜都选好了。`;
  }
  const item = items[0];
  if (item.score.contextReasons?.some(reason => /低GI|血糖波动/.test(reason))) {
    return `${item.portion.food_name}有个优点：菜库标的升糖指数比较低，适合拿来和同类菜比较。`;
  }
  const carbsLeft = round(budget.carbs.available - sum(items, "carbs_g"));
  const sodiumLeft = round(budget.sodium.available - sum(items, "sodium_mg"));
  if (carbsLeft > 0 && sodiumLeft > 0) {
    return `这道吃一份，还留得出 ${carbsLeft} 克碳水和 ${sodiumLeft} 毫克钠的空间，可以再配别的菜。`;
  }
  return "";
}

function sum(items: Candidate[], key: (typeof NUTRIENTS)[number]["key"]) {
  return items.reduce((total, item) => total + item.portion[key], 0);
}

export function RecommendationChange({ previous, current }: { previous: ExplanationItem[]; current: ExplanationItem[] }) {
  const changed = current.flatMap(item => {
    const before = previous.find(old => old.role === item.role)?.portion;
    const after = item.portion;
    if (!before || before.food_name === after.food_name && before.weight_g === after.weight_g) return [];
    return [before.food_name === after.food_name
      ? `${after.food_name}由 ${before.weight_g} 克调为 ${after.weight_g} 克`
      : `把${before.food_name}换成了${after.food_name}`];
  });
  if (!changed.length) return null;
  const differences = NUTRIENTS.flatMap(({ label, key, unit }) => {
    const delta = round(sum(current, key) - sum(previous, key));
    return delta ? [`${label}${delta > 0 ? "增加" : "减少"} ${Math.abs(delta)} ${unit}`] : [];
  });
  const kept = current.length - changed.length;
  return (
    <div role="status" className="rounded-xl bg-accent-soft px-3 py-2.5 text-sm text-foreground">
      <p className="font-semibold">这次换了什么</p>
      <p>{changed.join("，")}。{kept > 0 && `其他 ${kept} 道照旧。`}</p>
      <p>和刚才比，{differences.length ? differences.join("，") : "碳水和钠的估算值一样"}。</p>
    </div>
  );
}

export function Explanation({ items, budget, kind, lifestyle }: {
  items: ExplanationItem[];
  budget: MealBudget;
  kind: "plan" | "single";
  lifestyle?: RecommendationLifestyle | null;
}) {
  const tastes = new Map<string, string[]>();
  for (const { portion, score } of items) {
    for (const taste of new Set(score.tasteMatches)) {
      tastes.set(taste, [...(tastes.get(taste) ?? []), portion.food_name]);
    }
  }
  const tasteMatch = [...tastes].sort(([, a], [, b]) => b.length - a.length)[0];
  const missing = [...new Set(items.flatMap(item => item.score.missingNutrients))];
  const focus = [...items[0].score.healthDetails].sort((a, b) => b.max - a.max).slice(0, 2);
  const repeated = items.filter(item => item.score.repetitionPenalty > 0).map(item => item.portion.food_name);
  const meal = budget.time === "下午" ? "下午加餐" : MEAL_TIME_LABELS[budget.time];
  const hasLoggedIntake = NUTRIENTS.some(({ budgetKey }) => budget[budgetKey].consumed > 0 || budget[budgetKey].available < budget[budgetKey].target);
  const lifestyleReason = lifestyleNote(items, lifestyle);
  const benefit = mainBenefit(items, budget);

  return (
    <section className="why rounded-2xl border border-line bg-surface p-3.5" aria-label="推荐依据">
      <h3 className="font-semibold text-foreground">{kind === "plan" ? "这餐是怎么选的？" : "这道菜合适在哪儿？"}</h3>
      {benefit && <p className="flex items-start gap-2 rounded-xl bg-accent-soft p-3 text-foreground">
        <Lightbulb aria-hidden="true" size={17} className="mt-1 shrink-0 text-accent" />
        <span>{benefit}</span>
      </p>}
      <p>
        按推荐的份量，{kind === "plan" ? "这餐" : "这道菜"}大约有 <strong className="text-foreground">{round(sum(items, "carbs_g"))} 克碳水</strong>和 <strong className="text-foreground">{round(sum(items, "sodium_mg"))} 毫克钠</strong>。
        {hasLoggedIntake ? "把你当天已经记下的饮食算进去，" : ""}两项都在你的{meal}额度内。
      </p>
      {tasteMatch && <p>你偏好{TASTE_WORDING[tasteMatch[0]] ?? `「${tasteMatch[0]}」口味`}，{tasteMatch[1].join("、")}{tasteMatch[1].length > 1 ? "都符合" : "符合"}这个偏好。</p>}
      {lifestyleReason ? <p>{lifestyleReason}</p> : focus.length > 0 && <p>按你的健康档案，选菜时会多留意{focus.map(item => NUTRITION_PRIORITY[item.dimension]).join("和")}。</p>}
      <details>
        <summary className="cursor-pointer py-2 font-semibold text-accent">看看吃完还剩多少额度</summary>
        <div className="space-y-3 pt-1">
          {NUTRIENTS.map(({ label, key, budgetKey, unit, color }) => {
            const amount = sum(items, key), limit = budget[budgetKey].available;
            return (
              <div key={key}>
                <p className="flex flex-wrap justify-between gap-1">
                  <span>{label}用掉 {round(amount)} / {round(limit)} {unit}</span>
                  <strong>吃完还剩 {round(Math.max(0, limit - amount))} {unit}</strong>
                </p>
                <div className="intake-track mt-1 !bg-inset" aria-hidden="true" style={{ color }}>
                  <i style={{ width: (limit > 0 ? Math.min(100, amount / limit * 100) : 0) + "%" }} />
                </div>
              </div>
            );
          })}
          <BudgetSummary budget={budget} />
          {lifestyleReason && <p>睡眠、压力和活动量用来调整哪些菜排在前面。你的碳水和钠额度仍按健康档案和当天已记的饮食计算。</p>}
          {focus.length > 0 && <p>这次选菜也按你的健康档案，多考虑了{focus.map(item => NUTRITION_PRIORITY[item.dimension]).join("和")}。</p>}
          {repeated.length > 0 && <p>你最近记过{repeated.join("、")}，选菜时也考虑了这几道菜出现的次数。</p>}
          {items.map(({ portion, score, role }) => (
            <div key={portion.food_name} className="border-t border-line pt-2">
              <strong className="text-foreground">{portion.food_name}</strong>
              {role && ROLE_PURPOSE[role] && <p>{ROLE_PURPOSE[role]}</p>}
              {score.tasteMatches.length > 0 && <p>口味里有你选过的{score.tasteMatches.map(taste => TASTE_WORDING[taste] ?? taste).join("、")}。</p>}
              <p>营养 {score.health}/70 · 口味 {score.taste}/10 · 多样性 {score.diversity}/10 · 餐时 {score.scene}/10</p>
              {Boolean(score.contextBonus) && <p>结合你填写的档案和近况，加了 {score.contextBonus} 分。</p>}
            </div>
          ))}
          {missing.length > 0 && <p>部分菜品的{missing.join("、")}数据还不全，评分没有计入这些项目。</p>}
          <p className="text-xs">分数方便比较菜品。你吃下的量和做法不同，实际摄入也会跟着变。</p>
        </div>
      </details>
      <div className="flex flex-wrap gap-x-4">
        <Link href="/preferences" className="inline-flex min-h-9 items-center font-medium text-accent underline underline-offset-4">改改我的口味偏好</Link>
        <Link href="/profile#lifestyle" className="inline-flex min-h-9 items-center font-medium text-accent underline underline-offset-4">更新睡眠和活动</Link>
      </div>
    </section>
  );
}
