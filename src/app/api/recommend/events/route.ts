import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

const EVENTS = new Set(['shown', 'clicked', 'accepted', 'swapped', 'rejected', 'recorded', 'liked', 'disliked']);
const TIMES = new Set(['早上', '中午', '下午', '晚上']);

export async function POST(req: Request) {
  const authorization = req.headers.get('Authorization');
  if (!authorization?.startsWith('Bearer ')) return NextResponse.json({ error: '请先登录。' }, { status: 401 });
  try {
    const body = await req.json();
    const recommendationId = typeof body.recommendationId === 'string' ? body.recommendationId.slice(0, 160) : '';
    const mealTime = typeof body.mealTime === 'string' ? body.mealTime : '';
    const eventType = typeof body.eventType === 'string' ? body.eventType : '';
    const foods = Array.isArray(body.foods) ? body.foods : [];
    if (!recommendationId || !TIMES.has(mealTime) || !EVENTS.has(eventType) || !foods.length || foods.length > 20) {
      return NextResponse.json({ error: '推荐反馈格式不正确。' }, { status: 400 });
    }
    const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      global: { headers: { Authorization: authorization } }, auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user }, error } = await db.auth.getUser(authorization.slice(7));
    if (error || !user) return NextResponse.json({ error: '登录已失效。' }, { status: 401 });
    const rows = foods.map((value: unknown, index: number) => {
      const item = value && typeof value === 'object' ? value as Record<string, unknown> : {};
      return {
        user_id: user.id, recommendation_id: recommendationId, food_name: typeof item.name === 'string' ? item.name.slice(0, 200) : '',
        meal_time: mealTime, event_type: eventType, position: index,
        score: typeof item.score === 'number' && Number.isFinite(item.score) ? item.score : null,
        model_version: typeof body.modelVersion === 'string' ? body.modelVersion.slice(0, 80) : 'hybrid-ranker-v1',
        context: item.context && typeof item.context === 'object' ? item.context : {},
      };
    }).filter((row: { food_name: string }) => row.food_name);
    if (!rows.length) return NextResponse.json({ error: '缺少菜品名称。' }, { status: 400 });
    const { error: insertError } = await db.from('recommendation_events').insert(rows);
    if (insertError) return NextResponse.json({ error: '反馈暂未保存。' }, { status: 503 });
    return NextResponse.json({ ok: true });
  } catch { return NextResponse.json({ error: '反馈暂未保存。' }, { status: 400 }); }
}
