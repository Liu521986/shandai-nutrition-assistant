import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';

export async function POST(request: Request) {
  const auth = request.headers.get('authorization');
  if (!auth?.startsWith('Bearer ')) return NextResponse.json({ error: '请先登录。' }, { status: 401 });
  const key = process.env.ZHIPU_API_KEY;
  if (!key) return NextResponse.json({ error: '图片辅助识别服务尚未配置，请手动填写剩余食物。' }, { status: 503 });
  try {
    const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user }, error } = await db.auth.getUser(auth.slice(7));
    if (error?.name === 'AuthRetryableFetchError') return NextResponse.json({ error: '登录服务暂不可用，请手动填写。' }, { status: 503 });
    if (error || !user) return NextResponse.json({ error: '登录已失效，请重新登录。' }, { status: 401 });
    if (Number(request.headers.get('content-length')) > 8_400_000) return NextResponse.json({ error: '请上传不超过 6 MB 的图片。' }, { status: 413 });
    const { imageBase64 } = await request.json();
    if (typeof imageBase64 !== 'string' || imageBase64.length > 8_388_640 || !/^data:image\/(jpeg|png|webp);base64,[a-z0-9+/]+={0,2}$/i.test(imageBase64)) {
      return NextResponse.json({ error: '请选择不超过 6 MB 的 JPG、PNG 或 WebP 图片。' }, { status: 400 });
    }
    const response = await fetch('https://open.bigmodel.cn/api/paas/v4/chat/completions', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: 'glm-4v-flash', temperature: 0.1, messages: [{ role: 'user', content: [
        { type: 'image_url', image_url: { url: imageBase64 } },
        { type: 'text', text: '分析这张餐后盘中剩余食物照片。仅返回 JSON 数组，每项字段 food（食物名称）、min_g（剩余可食部分重量下界估计克）、max_g（上界估计克）、confidence（low/medium）。只列清楚可辨认的剩余食物，无法识别则空数组。不可从单张餐后照片判断原来盛了多少、是否吃过、骨头或变质情况；不要推断这些。重量是粗略视觉估计，给出宽区间，不要虚假精确。' },
      ] }] }),
    });
    if (!response.ok) return NextResponse.json({ error: '图片识别暂不可用，请手动填写。' }, { status: 502 });
    const payload = await response.json();
    const content = payload.choices?.[0]?.message?.content;
    if (typeof content !== 'string') throw new Error('Invalid response');
    const parsed = JSON.parse(content.replace(/```(?:json)?/g, '').trim());
    if (!Array.isArray(parsed)) throw new Error('Invalid result');
    const items = parsed.slice(0, 12).flatMap((item: Record<string, unknown> | null) => {
      if (!item || typeof item.food !== 'string') return [];
      const food = item.food.trim().slice(0, 80);
      const min = item.min_g, max = item.max_g;
      if (!food || typeof min !== 'number' || typeof max !== 'number' || !Number.isFinite(min) || !Number.isFinite(max) || min < 0 || max < min || max > 5000) return [];
      return [{ food, min_g: Math.round(min), max_g: Math.round(max), confidence: item.confidence === 'high' ? 'medium' : item.confidence === 'medium' ? 'medium' : 'low' }];
    });
    return NextResponse.json({ items });
  } catch {
    return NextResponse.json({ error: '无法解析图片识别结果，请手动填写。' }, { status: 500 });
  }
}
