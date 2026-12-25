import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { localDate, daysBefore, numeric } from '@/lib/recommendation';
import { glucoseStatus, bpStatus } from '@/lib/health';
import { sumIntake } from '@/lib/intake-summary';
import { nutritionTrust } from '@/lib/nutrition-trust';

export const maxDuration = 60;

type DayAgg = { date: string; carbs: number | null; sodium: number | null; count: number; uncertain: boolean };

function metricDigest(metrics: Record<string, unknown>[]) {
  const glucose = metrics.filter(m => m.metric_type === 'fasting_glucose' || m.metric_type === 'postprandial_glucose')
    .sort((a, b) => String(b.measured_at).localeCompare(String(a.measured_at)));
  const bp = metrics.filter(m => m.metric_type === 'blood_pressure')
    .sort((a, b) => String(b.measured_at).localeCompare(String(a.measured_at)));
  const latestGlucose = glucose[0];
  const latestBp = bp[0];
  const lowCount = glucose.filter(g => numeric(g.value) !== null && numeric(g.value)! < 3.9).length;
  return {
    glucoseCount: glucose.length, bpCount: bp.length,
    latestGlucose: latestGlucose ? {
      measured_at: String(latestGlucose.measured_at),
      value: numeric(latestGlucose.value),
      type: latestGlucose.metric_type === 'postprandial_glucose' ? 'postprandial_glucose' : 'fasting_glucose',
      status: glucoseStatus(latestGlucose.metric_type === 'postprandial_glucose' ? 'postprandial_glucose' : 'fasting_glucose', numeric(latestGlucose.value) ?? 0),
    } : null,
    latestBp: latestBp ? {
      measured_at: String(latestBp.measured_at), systolic: numeric(latestBp.value), diastolic: numeric(latestBp.value2),
      status: bpStatus(numeric(latestBp.value) ?? 0, numeric(latestBp.value2) ?? 0),
    } : null,
    lowCount,
  };
}

function fallbackSummary(overCarb: number, overSodium: number, recorded: number, carbLimit: number, sodiumLimit: number, hasMetrics: boolean): string {
  const parts: string[] = [];
  parts.push(`近两周共记录 ${recorded} 天饮食。`);
  if (overCarb) parts.push(`碳水超标 ${overCarb} 天（上限 ${carbLimit} g）。`);
  else parts.push('已记录数值中未观察到碳水超出参考值；不能据此推断未记录摄入。');
  if (overSodium) parts.push(`钠超标 ${overSodium} 天（上限 ${sodiumLimit} mg）。`);
  else parts.push('已记录数值中未观察到钠超出参考值；不能据此判断实际控盐情况。');
  if (!hasMetrics) parts.push('尚未记录血糖/血压，建议在「复诊报告」页补充，方便医生判断。');
  return parts.join('');
}

export async function POST(req: Request) {
  try {
    const authorization = req.headers.get('Authorization');
    if (!authorization?.startsWith('Bearer ')) return NextResponse.json({ error: '请先登录。' }, { status: 401 });
    const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      global: { headers: { Authorization: authorization } }, auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user }, error: authError } = await db.auth.getUser(authorization.slice(7));
    if (authError || !user) return NextResponse.json({ error: '登录已失效，请重新登录。' }, { status: 401 });
    const { data: profile } = await db.from('profiles').select('disease,carb_limit,sodium_limit').eq('id', user.id).maybeSingle();
    if (!profile) return NextResponse.json({ error: '请先保存健康档案。' }, { status: 400 });

    const end = localDate();
    const start = daysBefore(end, 13);
    const { data: meals, error: mealsErr } = await db.from('meals').select('*').eq('user_id', user.id).gte('eaten_date', start).lte('eaten_date', end);
    if (mealsErr) return NextResponse.json({ error: '饮食记录读取失败。' }, { status: 500 });

    const carbLimit = Number(profile.carb_limit ?? 250);
    const sodiumLimit = Number(profile.sodium_limit ?? 2000);

    const mealRows = meals ?? [];
    const trust = nutritionTrust(mealRows);
    const days: DayAgg[] = Array.from({ length: 14 }, (_, i) => {
      const date = daysBefore(end, 13 - i), rows = mealRows.filter(m => m.eaten_date === date);
      const carbs = sumIntake(rows, 'carbs_g'), sodium = sumIntake(rows, 'sodium_mg');
      return { date, count: rows.length, carbs: rows.length ? carbs.total : null, sodium: rows.length ? sodium.total : null, uncertain: !carbs.exact || !sodium.exact };
    });
    const overCarbDays = days.filter(d => d.carbs !== null && d.carbs > carbLimit).length;
    const overSodiumDays = days.filter(d => d.sodium !== null && d.sodium > sodiumLimit).length;
    const recordedDays = days.filter(d => d.count > 0).length;
    const incompleteDays = days.filter(d => d.count > 0 && (d.carbs === null || d.sodium === null || d.uncertain)).length;

    const problemFoods = (meals ?? [])
      .map(m => ({ name: String(m.food_name ?? '').replace(/^\[AI推荐\]\s*/, ''), carbs: numeric(m.carbs_g), sodium: numeric(m.sodium_mg) }))
      .filter(m => m.name && (m.carbs !== null || m.sodium !== null))
      .sort((a, b) => (b.sodium ?? -1) - (a.sodium ?? -1) || (b.carbs ?? -1) - (a.carbs ?? -1))
      .slice(0, 5);

    let metrics: Record<string, unknown>[] = [];
    let metricsTableExists = true;
    try {
      const { data: mt, error: mtErr } = await db.from('health_metrics').select('*').eq('user_id', user.id)
        .gte('measured_at', start).lte('measured_at', end).order('measured_at', { ascending: false }).limit(40);
      if (mtErr) metricsTableExists = false; else metrics = (mt ?? []) as Record<string, unknown>[];
    } catch { metricsTableExists = false; }

    let summary = fallbackSummary(overCarbDays, overSodiumDays, recordedDays, carbLimit, sodiumLimit, metrics.length > 0);
    if (incompleteDays) summary = `近两周记录${recordedDays}天，其中${incompleteDays}天含未知或参考/估算营养，无法据此判断实际摄入是否达标。请核对商家标注并逐步补充记录。`;
    const key = process.env.ZHIPU_API_KEY;
    if (key && !incompleteDays && (meals?.length || metrics.length)) {
      try {
        const digest = metricDigest(metrics);
        const res = await fetch('https://open.bigmodel.cn/api/paas/v4/chat/completions', {
          method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
          body: JSON.stringify({ model: 'glm-4-flash', messages: [{ role: 'user', content:
            `你是慢病营养师。这是用户近两周饮食总结：记录${recordedDays}天，碳水超标${overCarbDays}天（上限${carbLimit}g），钠超标${overSodiumDays}天（上限${sodiumLimit}mg）。最近血糖：${digest.latestGlucose ? digest.latestGlucose.value + ' mmol/L（' + digest.latestGlucose.status.text + '）' : '未记录'}；血压：${digest.latestBp ? digest.latestBp.systolic + '/' + digest.latestBp.diastolic + ' mmHg（' + digest.latestBp.status.text + '）' : '未记录'}。请用温柔鼓励的语气写一段 100 字左右的复诊小结：先肯定，再给 1-2 条针对性建议，最后提醒就诊时遵医嘱。直接输出文字，不要 markdown。` }] }),
        });
        if (res.ok) {
          const data = await res.json();
          const txt = data?.choices?.[0]?.message?.content;
          if (typeof txt === 'string' && txt.trim()) summary = txt.trim();
        }
      } catch { /* 保持兜底小结 */ }
    }

    return NextResponse.json({
      startDate: start, endDate: end, carbLimit, sodiumLimit, disease: String(profile.disease ?? 'none'),
      days, recordedDays, overCarbDays, overSodiumDays, incompleteDays, totalMeals: mealRows.length, nutritionTrust: trust,
      problemFoods, summary: `${summary} ${trust.note}`,  metricsTableExists, metricsDigest: metricDigest(metrics),
    });
  } catch {
    return NextResponse.json({ error: '生成报告失败，请重试。' }, { status: 500 });
  }
}
