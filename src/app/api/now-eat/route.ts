import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { matchNow } from '@/lib/pantry';

export const maxDuration = 30;

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const ingredients = Array.isArray(body.ingredients)
      ? (body.ingredients as unknown[]).filter((s): s is string => typeof s === 'string' && s.trim().length > 0).map(s => s.trim()).slice(0, 30)
      : [];
    const requirements = Array.isArray(body.requirements)
      ? (body.requirements as unknown[]).filter((s): s is string => typeof s === 'string' && s.trim().length > 0).map(s => s.trim()).slice(0, 12)
      : [];
    if (!ingredients.length) return NextResponse.json({ error: '请先添加至少一种现有食材。' }, { status: 400 });

    const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const foods: Record<string, unknown>[] = [];
    for (let page = 0; page < 3; page++) {
      const { data, error } = await db.from('foods')
        .select('name,dish_category,cooking_methods,diet_type,gi_index,base_weight,carbs,sodium,protein,calories,fat,fiber,potassium')
        .order('id').range(page * 100, page * 100 + 99);
      if (error || !data) break;
      foods.push(...data as Record<string, unknown>[]);
      if (data.length < 100) break;
    }

    const results = matchNow(ingredients, foods, requirements);
    const canNow = results.filter(r => r.canMakeNow).slice(0, 12);
    const nearly = results.filter(r => !r.canMakeNow && r.coverage > 0).slice(0, 12);
    return NextResponse.json({ canNow, nearly, matchedAny: results.length > 0 });
  } catch {
    return NextResponse.json({ error: '匹配失败，请重试。' }, { status: 500 });
  }
}
