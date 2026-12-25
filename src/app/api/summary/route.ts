import { NextResponse } from "next/server";
import { numeric } from '@/lib/recommendation';

export const maxDuration = 30;

function trend(nums: number[]): string {
  if (nums.length < 2) return "数据还少，暂看趋势";
  const half = Math.floor(nums.length / 2);
  const first = nums.slice(0, half), second = nums.slice(half);
  const avg = (a: number[]) => a.reduce((n, x) => n + x, 0) / a.length;
  const diff = avg(second) - avg(first);
  if (diff > 10) return "有上升趋势";
  if (diff < -10) return "有下降趋势";
  return "整体平稳";
}

export async function POST(req: Request) {
  try {
    const { data, carbLimit, sodiumLimit } = await req.json();
    if (!Array.isArray(data)) return NextResponse.json({ error: "没有数据" }, { status: 400 });

    const carbTarget = Number(carbLimit) || 250;
    const sodiumTarget = Number(sodiumLimit) || 2000;

    const entries = data.filter((d: unknown): d is Record<string, unknown> => !!d && typeof d === 'object')
      .filter(d => d.hasRecord === true || numeric(d.carbs) !== null || numeric(d.sodium) !== null);
    const incomplete = entries.filter(d => d.carbMissing || d.sodiumMissing || Number(d.uncertainMeals) > 0 || numeric(d.carbs) === null || numeric(d.sodium) === null);
    if (incomplete.length) return NextResponse.json({ summary: `近7天有${entries.length}天饮食记录，其中${incomplete.length}天营养缺失或包含参考/估算值。暂不计算精确日均或判断达标，避免把未知摄入当成0。请逐步核对和补充记录。` });
    const rows = entries.map(d => ({ date: String(d.date ?? d.dateKey ?? ''), carbs: numeric(d.carbs)!, sodium: numeric(d.sodium)! }));
    if (!rows.length) {
      return NextResponse.json({ summary: "这一周还没有饮食记录。先去记录几餐，我就能帮你做健康周报了。" });
    }

    const avgCarbs = Math.round(rows.reduce((n, r) => n + r.carbs, 0) / rows.length);
    const avgSodium = Math.round(rows.reduce((n, r) => n + r.sodium, 0) / rows.length);
    const maxCarb = rows.reduce((a, b) => (b.carbs > a.carbs ? b : a), rows[0]);
    const maxSodium = rows.reduce((a, b) => (b.sodium > a.sodium ? b : a), rows[0]);
    const overCarbDays = rows.filter(r => r.carbs > carbTarget).length;
    const overSodiumDays = rows.filter(r => r.sodium > sodiumTarget).length;
    const carbTrend = trend(rows.map(r => r.carbs));
    const sodiumTrend = trend(rows.map(r => r.sodium));
    // 数据是否充足
    const enough = rows.length >= 3;

    const stats = `记录天数 ${rows.length}，日均碳水 ${avgCarbs}g（上限 ${carbTarget}g，超标 ${overCarbDays} 天，${carbTrend}），日均钠 ${avgSodium}mg（上限 ${sodiumTarget}mg，超标 ${overSodiumDays} 天，${sodiumTrend}）。碳水最高的一天是 ${maxCarb.date}（${maxCarb.carbs}g），钠最高的一天是 ${maxSodium.date}（${maxSodium.sodium}mg）。`;

    const key = process.env.ZHIPU_API_KEY;
    if (!key) return NextResponse.json({ summary: `近 ${rows.length} 天：日均碳水约 ${avgCarbs}g、钠约 ${avgSodium}mg。` });

    const payload = {
      model: "glm-4-flash",
      messages: [
        { role: "user", content: `你是慢病营养师，要给用户写一段「本周饮食小结」。以下是准确统计：${stats}\n要求（务必遵守）：①${enough ? "必须引用上面的具体数字（如哪天上限、日均多少）" : "数据还少，明确说“先观察，暂时不下结论”"}；②语气温柔鼓励，先肯定 1 点、再给 1-2 条能立刻做到的建议（结合超标的是碳水还是钠）；③控制在 100 字左右；④不要 markdown、不要客套开头，直接说内容。` },
      ],
    };
    const response = await fetch("https://open.bigmodel.cn/api/paas/v4/chat/completions", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify(payload),
    });
    const resData = await response.json();
    const summaryText = resData?.choices?.[0]?.message?.content;
    if (typeof summaryText === "string" && summaryText.trim()) return NextResponse.json({ summary: summaryText.trim() });

    return NextResponse.json({ summary: `近 ${rows.length} 天：日均碳水约 ${avgCarbs}g、钠约 ${avgSodium}mg。` });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "AI分析失败" }, { status: 500 });
  }
}
