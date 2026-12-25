import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { nextTastePair, type TasteTrial } from '@/lib/taste-training';

function client(auth: string) {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    global: { headers: { Authorization: auth } }, auth: { persistSession: false, autoRefreshToken: false },
  });
}
async function authenticated(req: Request) {
  const header = req.headers.get('Authorization');
  if (!header?.startsWith('Bearer ')) return { response: NextResponse.json({ error: '请先登录。' }, { status: 401 }) };
  try {
    const db = client(header);
    const { data: { user }, error } = await db.auth.getUser(header.slice(7));
    if (error && (error.name === 'AuthRetryableFetchError' || error.status === 0 || (error.status ?? 0) >= 500)) return { response: NextResponse.json({ error: '登录服务暂时无法连接，请稍后重试。' }, { status: 503 }) };
    if (error || !user) return { response: NextResponse.json({ error: '登录已失效，请重新登录。' }, { status: 401 }) };
    return { db, user };
  } catch { return { response: NextResponse.json({ error: '登录服务暂时无法连接，请稍后重试。' }, { status: 503 }) }; }
}

export async function GET(req: Request) {
  try {
  const auth = await authenticated(req);
  if (auth.response) return auth.response;
  const { data: profile, error: profileError } = await auth.db.from('profiles').select('favorite_foods,tastes,disease').eq('id', auth.user.id).maybeSingle();
  if (profileError) return NextResponse.json({ error: '口味档案暂时无法加载，请重试。' }, { status: 503 });
  const names = Array.isArray(profile?.favorite_foods) ? profile.favorite_foods.filter((n: unknown): n is string => typeof n === 'string') : [];
  const { data, error } = await auth.db.from('taste_training_trials').select('dish_name,baseline_salt_g,left_ratio,right_ratio,chosen_side,confidence,difference_detected,flavor_strategy,created_at').eq('user_id', auth.user.id).order('created_at', { ascending: false }).limit(1000);
  if (error) {
    const schemaMissing = ['42P01', '42703', 'PGRST204', 'PGRST205'].includes(error.code ?? '');
    if (schemaMissing) return NextResponse.json({ schemaReady: false, favoriteFoods: names, tastes: Array.isArray(profile?.tastes) ? profile.tastes : [], disease: profile?.disease ?? 'none' });
    return NextResponse.json({
      code: 'TASTE_TRAINING_READ_FAILED',
      error: '训练记录暂时无法读取，请稍后重试。',
    }, { status: 503 });
  }
  const trials = ((data ?? []) as TasteTrial[]).reverse();
  const grouped = new Map<string, TasteTrial[]>();
  for (const trial of trials) grouped.set(trial.dish_name, [...(grouped.get(trial.dish_name) ?? []), trial]);
  const dishes = [...new Set([...grouped.keys(), ...names])];
  const foods = dishes.map(name => {
    const rows = grouped.get(name) ?? [];
    const baseline = rows.at(-1)?.baseline_salt_g ?? 5;
    const latest = rows.at(-1)?.created_at;
    const nextEligibleAt = latest ? new Date(new Date(latest).getTime() + 7 * 86400000).toISOString() : null;
    const trainingDue = !nextEligibleAt || Date.now() >= new Date(nextEligibleAt).getTime();
    return { name, baselineSaltG: baseline, nextEligibleAt, trainingDue, ...nextTastePair(rows, baseline), history: rows };
  });
  return NextResponse.json({ schemaReady: true, foods, tastes: Array.isArray(profile?.tastes) ? profile.tastes : [], disease: profile?.disease ?? 'none' });
  } catch { return NextResponse.json({ error: '训练服务暂时无法连接，请重试。' }, { status: 503 }); }
}

export async function POST(req: Request) {
  let body;
  try { body = await req.json(); } catch { return NextResponse.json({ error: '请求格式不正确。' }, { status: 400 }); }
  const { dishName, baselineSaltG, leftRatio, rightRatio, chosenSide, confidence, differenceDetected, flavorStrategy } = body ?? {};
  if (typeof dishName !== 'string' || !dishName.trim() || dishName.trim().length > 120 ||
      typeof baselineSaltG !== 'number' || !Number.isFinite(baselineSaltG) || baselineSaltG < 0.1 || baselineSaltG > 30 ||
      typeof leftRatio !== 'number' || !Number.isFinite(leftRatio) || leftRatio < 0.5 || leftRatio > 1 ||
      typeof rightRatio !== 'number' || !Number.isFinite(rightRatio) || rightRatio < 0.5 || rightRatio > 1 || leftRatio === rightRatio ||
      !['left', 'right', 'same', 'none'].includes(chosenSide) || !['low', 'medium', 'high'].includes(confidence) || typeof differenceDetected !== 'boolean' || !['aromatics', 'acid', 'mushroom', 'spice', 'herbs'].includes(flavorStrategy)) {
    return NextResponse.json({ error: '请检查菜名、平时用盐量和本轮选择。' }, { status: 400 });
  }
  try {
  const auth = await authenticated(req);
  if (auth.response) return auth.response;
  const { data: recent, error: recentError } = await auth.db.from('taste_training_trials').select('created_at').eq('user_id', auth.user.id).eq('dish_name', dishName.trim()).order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (recentError) {
    const schemaMissing = ['42P01', '42703', 'PGRST204', 'PGRST205'].includes(recentError.code ?? '');
    return NextResponse.json({ code: schemaMissing ? 'TASTE_TRAINING_SCHEMA_MISSING' : 'TASTE_TRAINING_READ_FAILED', error: schemaMissing ? '训练数据库尚未初始化或版本过旧。' : '训练频率暂时无法确认，请稍后重试。' }, { status: 503 });
  }
  if (recent?.created_at && Date.now() < new Date(recent.created_at).getTime() + 7 * 86400000) return NextResponse.json({ error: `这道菜的下一次训练时间是 ${new Date(new Date(recent.created_at).getTime() + 7 * 86400000).toLocaleDateString('zh-CN')}。每周训练一次，避免短期重复品尝影响结果。` }, { status: 429 });
  const row = { user_id: auth.user.id, dish_name: dishName.trim(), baseline_salt_g: baselineSaltG, left_ratio: leftRatio, right_ratio: rightRatio, chosen_side: chosenSide, confidence, difference_detected: differenceDetected, flavor_strategy: flavorStrategy };
  const { error } = await auth.db.from('taste_training_trials').insert(row);
  if (error) {
    const schemaMissing = ['42P01', '42703', 'PGRST204', 'PGRST205'].includes(error.code ?? '');
    return NextResponse.json({ code: schemaMissing ? 'TASTE_TRAINING_SCHEMA_MISSING' : 'TASTE_TRAINING_SAVE_FAILED', error: schemaMissing ? '训练数据库尚未初始化或版本过旧。' : '保存失败，请稍后重试。' }, { status: 503 });
  }
  // Saving succeeded. Summary loading must not turn a committed insert into
  // an apparent failure that encourages the user to submit it a second time.
  return NextResponse.json({ saved: true });
  } catch { return NextResponse.json({ error: '训练服务暂时无法连接，请重试。' }, { status: 503 }); }
}
