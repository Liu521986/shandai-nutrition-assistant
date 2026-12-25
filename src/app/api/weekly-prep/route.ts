import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { generateWeekPlan, buildWeeklyPrep, addDays, parseWeeklyRequirements } from '@/lib/weekly-prep';
import { validDate, localDate } from '@/lib/recommendation';

export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const startDate = validDate(body.startDate) ? body.startDate! : localDate();

    const authorization = req.headers.get('Authorization');
    if (!authorization?.startsWith('Bearer ')) return NextResponse.json({ error: '请先登录。' }, { status: 401 });

    const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      global: { headers: { Authorization: authorization } }, auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user }, error: authError } = await db.auth.getUser(authorization.slice(7));
    if (authError || !user) return NextResponse.json({ error: '登录已失效，请重新登录。' }, { status: 401 });

    const { data: profile } = await db.from('profiles').select('disease,tastes,carb_limit,sodium_limit').eq('id', user.id).maybeSingle();
    if (!profile) return NextResponse.json({ error: '请先保存健康档案。' }, { status: 400 });

    const foods: Record<string, unknown>[] = [];
    for (let page = 0; ; page++) {
      const { data, error } = await db.from('foods').select('*').order('id').range(page * 500, page * 500 + 499);
      if (error || !data) return NextResponse.json({ error: '菜品库读取失败。' }, { status: 500 });
      foods.push(...data as Record<string, unknown>[]);
      if (data.length < 500) break;
      if (page >= 19) return NextResponse.json({ error: '菜品库过大，请联系项目维护者检查数据。' }, { status: 422 });
    }
    if (!foods.length) return NextResponse.json({ error: '菜品库读取失败。' }, { status: 500 });

    const avoid = Array.isArray(body.avoid) ? body.avoid.filter((s: unknown) => typeof s === 'string').slice(0, 200) : [];
    const requirementText = typeof body.requirements === 'string' ? body.requirements.slice(0, 200) : '';
    const requirements = parseWeeklyRequirements(requirementText);
    const plan = generateWeekPlan(foods, [], profile, startDate, avoid, requirements);
    const hasMeals = plan.some(d => d.meals.length > 0);
    if (!hasMeals) return NextResponse.json({ error: '当前档案与菜品库无法生成完整周计划，请检查健康档案或菜品库。' }, { status: 422 });

    const prep = buildWeeklyPrep(plan);
    return NextResponse.json({ startDate, endDate: addDays(startDate, 6), requirements, ...prep });
  } catch {
    return NextResponse.json({ error: '生成周计划失败，请重试。' }, { status: 500 });
  }
}
