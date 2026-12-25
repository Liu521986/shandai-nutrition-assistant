import { NextResponse } from 'next/server';

export const maxDuration = 30;

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const description = typeof body.description === 'string' ? body.description.trim() : '';
    if (!description) return NextResponse.json({ error: '请先描述这道菜。' }, { status: 400 });

    const key = process.env.ZHIPU_API_KEY;
    if (!key) return NextResponse.json({ error: '未配置 AI 服务。' }, { status: 500 });

    const res = await fetch('https://open.bigmodel.cn/api/paas/v4/chat/completions', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify({ model: 'glm-4-flash', messages: [{ role: 'user', content:
        `用户描述了一道菜："${description}"。请估算这道菜「可食部分」的总重量(克)。只返回JSON：{"weight_g":数字,"note":"一句话说明估算依据和不确定性（例如按一人份、盘面大小、是否含骨壳汤水、是否油腻等）"}。宁可给一个合理的中位值，也不要返回0。` }] }),
    });
    if (!res.ok) return NextResponse.json({ error: '估算服务暂不可用。' }, { status: 502 });
    const data = await res.json();
    const raw = data?.choices?.[0]?.message?.content;
    if (typeof raw !== 'string') return NextResponse.json({ error: '估算失败，请重试。' }, { status: 502 });
    const parsed = JSON.parse(raw.replace(/```(?:json)?/g, '').trim());
    const w = Number(parsed.weight_g);
    if (!Number.isFinite(w) || w <= 0) return NextResponse.json({ error: '没能估算出合理分量，请再描述详细些。' }, { status: 422 });
    return NextResponse.json({ weight_g: Math.round(w), note: String(parsed.note ?? '') });
  } catch {
    return NextResponse.json({ error: '估算失败，请重试。' }, { status: 500 });
  }
}
