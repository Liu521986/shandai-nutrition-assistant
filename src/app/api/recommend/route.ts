import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { daysBefore, numeric, rankFoods, validDate, calculateMealBudget, type Food, type Meal, type Profile } from '@/lib/recommendation';
import { rankFoodsWithContext, type ContextProfile, type RecommendationLifestyle } from '@/lib/contextual-recommendation';
import { foodRoles, ROLE_PORTIONS, recommendPlan, collectPlanCandidates, recommendMealSwap, recommendSingle, type Role, type PlanItem } from '@/lib/meal-plan';
import { learnPreferences, type RecommendationEvent } from '@/lib/recommendation-learning';
import { rankPlansWithModel, rankSinglesWithModel } from '@/lib/model-ranking';



const ROLES: Role[] = ['staple', 'protein', 'vegetable'];
const CATEGORIES = ['主食', '小食', '热菜', '汤羹', '凉菜', '小吃'];

export async function POST(req: Request) {
  let body;
  try { body = await req.json(); } catch { return NextResponse.json({ error: '请求格式不正确。' }, { status: 400 }); }
  const { date, currentTime, currentHistory = [], mode = 'single', planHistory = [], swapRoles, fixed, avoid = [], prefer = [], category } = body ?? {};
  if (!validDate(date) || !['早上', '中午', '下午', '晚上'].includes(currentTime) ||
      !Array.isArray(currentHistory) || currentHistory.length > 500 ||
      currentHistory.some(v => typeof v !== 'string' || v.length > 200) ||
      !['single', 'plan'].includes(mode) || !Array.isArray(planHistory) || planHistory.length > 100 ||
      planHistory.some(names => !Array.isArray(names) || names.length !== 3 || names.some(n => typeof n !== 'string' || n.length > 200)) ||
      !Array.isArray(avoid) || avoid.length > 200 || avoid.some(v => typeof v !== 'string') ||
      !Array.isArray(prefer) || prefer.length > 200 || prefer.some(v => typeof v !== 'string')) {
    return NextResponse.json({ error: '请提供有效日期、用餐时段和推荐历史。' }, { status: 400 });
  }
  const authorization = req.headers.get('Authorization');
  if (!authorization?.startsWith('Bearer ')) return NextResponse.json({ error: '请先登录。' }, { status: 401 });
  try {
    const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      global: { headers: { Authorization: authorization } }, auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user }, error: authError } = await db.auth.getUser(authorization.slice(7));
    if (authError && (authError.name === 'AuthRetryableFetchError' || authError.status === 0 || (authError.status ?? 0) >= 500)) {
      return NextResponse.json({ error: '网站服务暂时无法连接登录验证服务，请稍后重试。无需重新注册。' }, { status: 503 });
    }
    if (authError || !user) return NextResponse.json({ error: '登录已失效，请重新登录。' }, { status: 401 });
        const { data: baseProfile, error: profileError } = await db.from('profiles').select('disease,tastes,carb_limit,sodium_limit,favorite_foods').eq('id', user.id).maybeSingle();
    if (profileError) return NextResponse.json({ error: '健康档案读取失败，请检查数据库访问权限。' }, { status: 500 });
    if (!baseProfile) return NextResponse.json({ error: '请先保存健康档案。' }, { status: 400 });
    const { data: extendedProfile } = await db.from('profiles').select('height_cm,weight_kg,birth_date').eq('id', user.id).maybeSingle();
    const profile = { ...baseProfile, ...(extendedProfile ?? {}) };
    const meals: Meal[] = [], foods: Food[] = [];
    let lifestyle: Record<string, unknown> = {};
    try {
      const { data: latest } = await db.from('lifestyle_logs').select('activity_level,sleep_hours,sleep_quality,mood,stress_level,logged_date')
        .eq('user_id', user.id).order('logged_date', { ascending: false }).order('created_at', { ascending: false }).limit(1).maybeSingle();
      lifestyle = latest ?? {};
    } catch { /* Optional migration: preserve legacy recommendation behavior. */ }
    const contextProfile = { ...(profile as ContextProfile), ...lifestyle };
    const sleepQuality = contextProfile.sleep_quality;
    const explanationContext: RecommendationLifestyle = {
      sleepHours: numeric(contextProfile.sleep_hours),
      sleepQuality: sleepQuality === '差' || sleepQuality === '较差' ? sleepQuality : null,
      stressLevel: numeric(contextProfile.stress_level),
    };
    for (let page = 0; ; page++) {
      const { data, error } = await db.from('meals').select('*')
        .eq('user_id', user.id).gte('eaten_date', daysBefore(date, 6)).lte('eaten_date', date)
        .order('eaten_date', { ascending: false }).order('created_at', { ascending: false }).order('id', { ascending: false })
        .range(page * 500, page * 500 + 499);
      if (error || !data) return NextResponse.json({ error: '近期饮食读取失败，无法计算推荐。' }, { status: 500 });
      meals.push(...data);
      if (data.length < 500) break;
      if (page >= 19) return NextResponse.json({ error: '近期记录量过大，请联系项目维护者检查数据。' }, { status: 422 });
    }
    for (let page = 0; ; page++) {
      const { data, error } = await db.from('foods').select('*').order('id').range(page * 500, page * 500 + 499);
      if (error || !data) return NextResponse.json({ error: '菜品库读取失败。' }, { status: 500 });
      foods.push(...data);
      if (data.length < 500) break;
      if (page >= 19) return NextResponse.json({ error: '菜品库过大，请联系项目维护者检查数据。' }, { status: 422 });
    }

        const profileRecord = profile as Record<string, unknown>;
    const favoriteFoods = Array.isArray(profileRecord.favorite_foods) ? profileRecord.favorite_foods : [];
    const preferFromProfile = favoriteFoods.filter((v: unknown): v is string => typeof v === 'string');
    let learned = { prefer: [] as string[], avoid: [] as string[], weights: {} as Record<string, number> };
    try {
      const { data: events } = await db.from('recommendation_events').select('food_name,event_type,position,score,created_at')
        .eq('user_id', user.id).order('created_at', { ascending: false }).limit(500);
      learned = learnPreferences((events ?? []) as RecommendationEvent[], foods);
    } catch { /* Optional migration: use the existing ranking until the events table is installed. */ }
    const learnedPrefer = [...new Set([...prefer, ...preferFromProfile, ...learned.prefer])];
    const learnedAvoid = [...new Set([...avoid, ...learned.avoid])];
        const recommendationId = `rec-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

    const modelVersion = 'hybrid-ranker-v1';


    if (mode === 'single') {
      if (category == null) {
        const allocation = calculateMealBudget(meals, profile as Profile, date, currentTime);
        if (!allocation.budget) return NextResponse.json({ recommendation: null, message: allocation.error, budget: null });
        const result = rankFoodsWithContext(foods, meals, contextProfile, date, currentTime, currentHistory, 200, true, learnedPrefer);
        const candidate = result.ranked[0];
        if (!candidate) return NextResponse.json({ recommendation: null, message: result.message, budget: allocation.budget });
                return NextResponse.json({ ...candidate.portion, score: candidate.score, disease: result.disease, diseaseLabel: result.diseaseLabel, budget: allocation.budget, recommendationId, modelVersion });

      }
      const cat = typeof category === 'string' && CATEGORIES.includes(category) ? category : null;
      if (!cat) return NextResponse.json({ error: '请选择要推荐的类别。' }, { status: 400 });
            const options = recommendSingle(foods, meals, contextProfile, date, currentTime, cat, currentHistory, learnedAvoid, learnedPrefer);

      if (!options.length) return NextResponse.json({ error: '当前额度内没有符合条件的单品，请换一类或换时段。' }, { status: 422 });
                  const ranked = await rankSinglesWithModel(options, learnedPrefer, learnedAvoid);
      const orderedOptions = ranked ? [options[ranked.best], ...ranked.alternatives.map(index => options[index]), ...options.filter((_, index) => index !== ranked.best && !ranked.alternatives.includes(index))] : options;
      return NextResponse.json({ category: cat, options: orderedOptions, modelReason: ranked?.reason ?? '', budget: calculateMealBudget(meals, profile, date, currentTime).budget, explanationContext, recommendationId, modelVersion: ranked ? 'hybrid-ranker-v1+glm' : modelVersion });


    }

    // mode === 'plan'
    if (swapRoles != null && (!Array.isArray(swapRoles) || !swapRoles.every(r => ROLES.includes(r)) || new Set(swapRoles).size !== swapRoles.length)) {
      return NextResponse.json({ error: '换菜类别无效。' }, { status: 400 });
    }
    // 全选等同于换一套。部分替换必须固定所有未选角色。
    if (swapRoles?.length && swapRoles.length < ROLES.length) {
      const invalid = () => NextResponse.json({ error: '请重新获取本餐搭配后换菜。' }, { status: 400 });
      if (!Array.isArray(fixed) || fixed.length + swapRoles.length !== ROLES.length) return invalid();
      const fixedItems: PlanItem[] = [];
      for (const value of fixed) {
        if (!value || typeof value !== 'object') return invalid();
        const item = value as { role?: Role; portion?: { food_name?: string; weight_g?: number } };
        if (!item.role || !ROLES.includes(item.role) || !item.portion || typeof item.portion.food_name !== 'string' ||
            swapRoles.includes(item.role) || fixedItems.some(f => f.role === item.role) ||
            !ROLE_PORTIONS[item.role].includes(item.portion.weight_g ?? 0) ||
            !foods.some(f => f.name === item.portion!.food_name && foodRoles(f).includes(item.role!))) return invalid();
        const candidate = rankFoods(foods, meals, profile as Profile, date, currentTime, [], item.portion.weight_g, false).ranked.find(c => c.portion.food_name === item.portion!.food_name);
        if (!candidate) return invalid();
        fixedItems.push({ ...candidate, role: item.role });
      }
            const result = recommendMealSwap(foods, meals, contextProfile, date, currentTime, { fixed: fixedItems, swapRoles: swapRoles as Role[], history: planHistory, avoid: learnedAvoid, prefer: learnedPrefer });

      if (!result.plan) return NextResponse.json({ recommendation: null, message: result.message, budget: result.budget });
      return NextResponse.json({ ...result, reason: '已按剩余额度与其余菜的口味、营养重新搭配所选菜品。', explanationContext, recommendationId, modelVersion });

    }

            const baseResult = recommendPlan(foods, meals, contextProfile, date, currentTime, planHistory, learnedAvoid, learnedPrefer);
    if (!baseResult.plan) return NextResponse.json({ recommendation: null, message: baseResult.message, budget: baseResult.budget });
    const planCandidates = collectPlanCandidates(baseResult, foods, meals, contextProfile, date, currentTime, planHistory, learnedAvoid, learnedPrefer);
    const modelRanking = await rankPlansWithModel(planCandidates, learnedPrefer, learnedAvoid);
    const result = planCandidates[modelRanking?.best ?? 0];

    const varietyReason = planHistory.length
      ? result.selection!.overlap === 0 ? '与上一套三道菜均不重复。' : `当前可行套餐中，与上一套最少需重复 ${result.selection!.overlap} 道菜。`
      : '';
    return NextResponse.json({ ...result, reason: '整餐碳水和钠均在本餐可用额度内。' + varietyReason + '相近评分优先近期少展示的菜，条件相近时优先非淀粉类蔬菜。' + (modelRanking?.reason ? ` ${modelRanking.reason}` : ''), explanationContext, recommendationId, modelVersion: modelRanking ? 'hybrid-ranker-v1+glm' : modelVersion });


  } catch {
    return NextResponse.json({ error: '推荐失败，请检查网络后重试。' }, { status: 500 });
  }
}
