import { NextResponse } from 'next/server';

export const maxDuration = 60;

const INSTRUCTION = '请仔细识别这张食品包装上的营养成分表（每100g或每份的能量、蛋白质、脂肪、饱和脂肪、碳水化合物、糖、钠）和配料表。只返回 JSON（不要 markdown）：{"per":"每100g或每份","serving_g":每份重量克数或null,"energy_kcal":数值或null,"protein_g":数值或null,"fat_g":数值或null,"saturated_fat_g":数值或null,"carbs_g":数值或null,"sugar_g":数值或null,"sodium_mg":数值或null,"ingredient_risks":["配料表里的隐形盐/糖/添加剂警示，例如：含谷氨酸钠、含果葡糖浆、含植脂末、含代可可脂、含亚硝酸盐，最多5条，没有则空数组"],"verdict":"一句话总评，例如：高钠高糖需注意，或：钠糖适中较放心","tips":["给用户的1-3条具体建议"]}。读不到的数值填 null，不要编造；配料表确实没有可疑成分时 ingredient_risks 返回空数组。若图中没有营养标签，返回 {"error":"未识别到营养标签"}。';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const imageBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64 : '';
    if (!imageBase64) return NextResponse.json({ error: '请先上传营养标签图片。' }, { status: 400 });

    const key = process.env.ZHIPU_API_KEY;
    if (!key) return NextResponse.json({ error: '未配置 AI 服务。' }, { status: 500 });

    const imageUrl = imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64;
    for (let attempt = 0; attempt < 2; attempt++) {
      const content = [
        { type: 'image_url', image_url: { url: imageUrl } },
        { type: 'text', text: INSTRUCTION + (attempt ? ' 上次返回的数值字段缺失较多，请更仔细地逐项读取标签上的数字。' : '') },
      ];
      const response = await fetch('https://open.bigmodel.cn/api/paas/v4/chat/completions', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
        body: JSON.stringify({ model: 'glm-4v-flash', temperature: 0, messages: [{ role: 'user', content }] }),
      });
      if (!response.ok) return NextResponse.json({ error: '识别服务暂不可用，请稍后重试。' }, { status: 502 });
      const data = await response.json();
      const raw = data?.choices?.[0]?.message?.content;
      if (typeof raw !== 'string') continue;
      let parsed: Record<string, unknown>;
      try {
        const cleaned = raw.replace(/```(?:json)?/g, '').trim();
        const m = cleaned.match(/\{[\s\S]*\}/);
        parsed = JSON.parse(m ? m[0] : cleaned);
      } catch { continue; }
      if (parsed?.error) return NextResponse.json({ error: String(parsed.error) }, { status: 422 });
      return NextResponse.json(parsed);
    }
    return NextResponse.json({ error: '识别失败，请换一张更清晰的标签图片重试。' }, { status: 422 });
  } catch {
    return NextResponse.json({ error: '识别失败，请重试。' }, { status: 500 });
  }
}
