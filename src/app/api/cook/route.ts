import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { aiGuide, buildDishGuide } from '@/lib/cooking';
import type { Disease } from '@/lib/recommendation';

export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const dishName = typeof body.dishName === 'string' ? body.dishName.replace(/^\[AI推荐\]\s*/, '').trim() : '';
    const disease: Disease = ['none', 'diabetes', 'hypertension', 'both'].includes(body.disease) ? body.disease : 'none';
    if (!dishName || dishName.length > 50) return NextResponse.json({ error: '请填写有效菜名。' }, { status: 400 });

    // 尝试从菜库取分类/做法/荤素，让治疗性改造更贴合真实菜。
    let food: Record<string, unknown> | undefined;
    try {
      const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const exact = await db.from('foods').select('name,dish_category,cooking_methods,diet_type,gi_index').eq('name', dishName).limit(1);
      if (exact.data?.length) food = exact.data[0] as Record<string, unknown>;
      else {
        const fuzzy = await db.from('foods').select('name,dish_category,cooking_methods,diet_type,gi_index').ilike('name', `%${dishName}%`).limit(1);
        if (fuzzy.data?.length) food = fuzzy.data[0] as Record<string, unknown>;
      }
    } catch { /* 菜库不可用时仍可走模板/AI */ }

    const guide = food
      ? buildDishGuide(dishName, disease, food)
      : (await aiGuide(dishName, disease)) ?? buildDishGuide(dishName, disease);
    return NextResponse.json(guide);
  } catch {
    return NextResponse.json({ error: '生成烹饪步骤失败，请重试。' }, { status: 500 });
  }
}
