"use client";

import { useState, useEffect, useRef, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Stethoscope } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { localDate, validDate, isMealTime, calculateMealBudget, defaultMealTime, round, MEAL_TIMES, MEAL_TIME_LABELS, type MealTime, type Meal, type MealBudget } from "@/lib/recommendation";
import { ROLE_LABELS, type Plan, type Role, type SingleOption } from '@/lib/meal-plan';
import type { RecommendationLifestyle } from '@/lib/contextual-recommendation';
import { remediation } from '@/lib/health';
import { speak } from '@/lib/speech';
import { sumIntake } from '@/lib/intake-summary';
import { Explanation, RecommendationChange } from './explanation';
import BudgetSummary from './budget-summary';

type MealRow = Meal & { id: string; carbs_g: number | null; sodium_mg: number | null; protein_g: number | null; calories?: number | null; restaurant_name?: string | null; nutrition_note?: string | null; feedback?: string; meal_time?: MealTime | null };
type PlanResult = { plan: Plan; reason: string; budget: MealBudget; explanationContext?: RecommendationLifestyle; diseaseLabel?: string; recommendationId?: string; modelVersion?: string };

type FixedSwapItem = { role: Role; portion: Plan['items'][number]['portion'] };
type SwapOptions = { swapRoles: Role[]; fixed?: FixedSwapItem[] };

const TAB_TIMES: MealTime[] = ['早上', '中午', '下午', '晚上'];
const SINGLE_CATS = ['主食', '小食', '热菜', '汤羹', '凉菜'];


function DailyDetail() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const today = localDate();
  const requestedDate = searchParams.get("date");
  const dateParam = validDate(requestedDate) ? requestedDate : today;
  const recommendView = searchParams.get("view") === "recommend";

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [mealsList, setMealsList] = useState<MealRow[]>([]);
  const [carbLimit, setCarbLimit] = useState(250);
  const [sodiumLimit, setSodiumLimit] = useState(2000);
  const [mealFilter, setMealFilter] = useState<MealTime | 'all'>(() => {
    const time = searchParams.get("time");
    if (isMealTime(time)) return time;
    return recommendView ? defaultMealTime() : 'all';
  });
  const mealTime = mealFilter === 'all' ? defaultMealTime() : mealFilter;

  const [showRecommend, setShowRecommend] = useState(false);
  const [recommendResult, setRecommendResult] = useState<PlanResult | null>(null);
  const [previousPlan, setPreviousPlan] = useState<Plan | null>(null);
  const [singleOptions, setSingleOptions] = useState<SingleOption[] | null>(null);
  const [singleContext, setSingleContext] = useState<RecommendationLifestyle | null>(null);
  const [isRecommending, setIsRecommending] = useState(false);
  const [recommendMessage, setRecommendMessage] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (showRecommend) dialog.current?.showModal();
    else dialog.current?.close();
  }, [showRecommend]);
  const [isSavingRecommendation, setIsSavingRecommendation] = useState(false);
  const [resultBudget, setResultBudget] = useState<MealBudget | null>(null);
  const [recordError, setRecordError] = useState('');
  const [updatingTime, setUpdatingTime] = useState<string | null>(null);
  const [swapMode, setSwapMode] = useState(false);
  const [selectedSwap, setSelectedSwap] = useState<Set<Role>>(new Set());
  const [accepted, setAccepted] = useState(false);
  const [acceptedSingleName, setAcceptedSingleName] = useState('');
  const [acceptedMealIds, setAcceptedMealIds] = useState<string[]>([]);
  const [mealFeedback, setMealFeedback] = useState("");
  const [mealTaste, setMealTaste] = useState(0);
  const [mealPortion, setMealPortion] = useState(0);
  const [mealMatch, setMealMatch] = useState(0);
  const [evalMsg, setEvalMsg] = useState("");

    const allocation = calculateMealBudget(mealsList, { carb_limit: carbLimit, sodium_limit: sodiumLimit }, dateParam, mealTime);
  const historyCache = useRef(new Map<string, string[][]>());
  const recommendationMeta = useRef<{ id: string; modelVersion: string } | null>(null);


  const recordRecommendationEvent = async (eventType: string, names: string[], scores?: number[]) => {
    const meta = recommendationMeta.current;
    if (!meta || !names.length) return;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;
      await fetch('/api/recommend/events', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ recommendationId: meta.id, modelVersion: meta.modelVersion, mealTime, eventType,
          foods: names.map((name, index) => ({ name, score: scores?.[index] ?? null })) }),
      });
    } catch { /* Feedback is best effort and must never block eating records. */ }
  };


  const carbSummary = sumIntake(mealsList, 'carbs_g'), sodiumSummary = sumIntake(mealsList, 'sodium_mg');
  const proteinSummary = sumIntake(mealsList, 'protein_g'), calorieSummary = sumIntake(mealsList, 'calories');
  const todayCarbs = carbSummary.known, todaySodium = sodiumSummary.known;
  const todayProtein = proteinSummary.known, todayCalories = calorieSummary.known;
  const uncertainIntake = !carbSummary.exact || !sodiumSummary.exact;
  const filteredMeals = mealFilter === 'all' ? mealsList : mealsList.filter(m => m.meal_time === mealFilter);

  const [revision, refresh] = useState(0);
  useEffect(() => {
    let active=true;
    async function loadDay() {
      const { data: { user } } = await supabase.auth.getUser();
      if (!active) return;
      if (!user) { router.push("/login"); return; }
      const { data: profile } = await supabase.from('profiles').select('carb_limit,sodium_limit').eq('id', user.id).maybeSingle();
      if(!active) return;
      if (profile) { setCarbLimit(Number(profile.carb_limit ?? 250)); setSodiumLimit(Number(profile.sodium_limit ?? 2000)); }
      const { data, error } = await supabase.from("meals").select("*").eq("user_id", user.id).eq("eaten_date", dateParam).order("created_at", { ascending: false });
      if(!active) return;
      setMealsList(data ?? []);
      setLoadError(Boolean(error));
      setIsLoading(false);
    }
    loadDay().catch(()=>{if(active){setLoadError(true);setIsLoading(false);}});
    return ()=>{active=false;};
  }, [dateParam, router, revision]);

  const preferences = (id: string, key: string): string[] => {
    try {
      const list: unknown = JSON.parse(localStorage.getItem('shandai:' + id + ':' + key) ?? '[]');
      return Array.isArray(list) ? list.filter(x => typeof x === 'string').slice(-60) : [];
    } catch { return []; }
  };

  const openPlanModal = () => {
    setPreviousPlan(null);
    setShowRecommend(true); setResultBudget(null); setRecommendResult(null); setSingleOptions(null); setRecommendMessage(""); setSwapMode(false); setSelectedSwap(new Set()); setAccepted(false); setAcceptedSingleName(""); setAcceptedMealIds([]); setMealFeedback(""); setMealTaste(0); setMealPortion(0); setMealMatch(0); setEvalMsg("");
    getPlan(undefined, null);
  };

  const getPlan = async (opts?: SwapOptions, previous = recommendResult?.plan ?? null) => {
    setIsRecommending(true); setRecommendMessage("");
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { router.push('/login'); return; }
      const historyKey = `shandai:plan-history:v3:${session.user.id}:${dateParam}:${mealTime}`;
      let currentHistory = historyCache.current.get(historyKey) ?? [];
      try {
        const stored: unknown = JSON.parse(sessionStorage.getItem(historyKey) ?? 'null');
        if (Array.isArray(stored) && stored.every((row: unknown) => Array.isArray(row) && row.length === 3 && row.every((n: unknown) => typeof n === 'string'))) currentHistory = stored.slice(-30);
      } catch { /* ignore */ }

      const res = await fetch("/api/recommend", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({
          date: dateParam, currentTime: mealTime, mode: 'plan', planHistory: currentHistory, avoid: preferences(session.user.id, 'avoid'), prefer: preferences(session.user.id, 'likes'),
          ...(opts?.swapRoles?.length ? { swapRoles: opts.swapRoles, fixed: opts.fixed } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok || data.error || data.recommendation === null && !data.plan) { setRecommendMessage(data.error || data.message || "推荐暂不可用，请重试。"); return; }
      setPreviousPlan(previous);
      setResultBudget(data.budget ?? null); setRecommendResult(data);
      recommendationMeta.current = data.recommendationId ? { id: data.recommendationId, modelVersion: data.modelVersion ?? 'hybrid-ranker-v1' } : null;
      void recordRecommendationEvent('shown', data.plan.items.map((item: Plan['items'][number]) => item.portion.food_name), data.plan.items.map((item: Plan['items'][number]) => item.score.total));

      const nextHistory = [...currentHistory, data.plan.items.map((item: Plan['items'][number]) => item.portion.food_name)].slice(-30);
      historyCache.current.set(historyKey, nextHistory);
      try { sessionStorage.setItem(historyKey, JSON.stringify(nextHistory)); } catch { /* ignore */ }
    } catch { setRecommendMessage("推荐失败，请检查网络后重试。"); } finally { setIsRecommending(false); }
  };

  const swapOne = (role: Role) => {
    if (!recommendResult) return;
    const fixed = recommendResult.plan.items.filter(i => i.role !== role).map(i => ({ role: i.role, portion: i.portion }));
    getPlan({ swapRoles: [role], fixed });
  };

  const swapSelected = () => {
    if (!recommendResult || !selectedSwap.size) return;
    const roles = [...selectedSwap];
    const fixed = recommendResult.plan.items.filter(i => !selectedSwap.has(i.role)).map(i => ({ role: i.role, portion: i.portion }));
        void recordRecommendationEvent('swapped', recommendResult.plan.items.map(i => i.portion.food_name), recommendResult.plan.items.map(i => i.score.total));
    getPlan(fixed.length ? { swapRoles: roles, fixed } : undefined);

    setSwapMode(false); setSelectedSwap(new Set());
  };

  const toggleSwapSelect = (role: Role) => {
    setSelectedSwap(prev => { const n = new Set(prev); if (n.has(role)) n.delete(role); else n.add(role); return n; });
  };

  const getSingle = async (cat: string) => {
    setPreviousPlan(null);
    setSingleContext(null);
    setShowRecommend(true); setRecommendResult(null); setSingleOptions(null); setRecommendMessage(""); setResultBudget(null); setAccepted(false); setAcceptedSingleName(""); setAcceptedMealIds([]); setMealFeedback(""); setMealTaste(0); setMealPortion(0); setMealMatch(0); setEvalMsg("");
    setIsRecommending(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { router.push('/login'); return; }
      const res = await fetch("/api/recommend", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ date: dateParam, currentTime: mealTime, mode: 'single', currentHistory: [], category: cat, avoid: preferences(session.user.id, 'avoid'), prefer: preferences(session.user.id, 'likes') }),
      });
      const data = await res.json();
      if (!res.ok || data.error) { setRecommendMessage(data.error || "单品推荐暂不可用。"); return; }
      setSingleOptions(data.options || []); setResultBudget(data.budget ?? null);
      setSingleContext(data.explanationContext ?? null);
      recommendationMeta.current = data.recommendationId ? { id: data.recommendationId, modelVersion: data.modelVersion ?? 'hybrid-ranker-v1' } : null;
      void recordRecommendationEvent('shown', (data.options || []).map((opt: SingleOption) => opt.portion.food_name), (data.options || []).map((opt: SingleOption) => opt.score.total));

    } catch { setRecommendMessage("推荐失败，请重试。"); } finally { setIsRecommending(false); }
  };

  const saveItems = async (items: { portion: SingleOption['portion'] }[]) => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('请先登录');
    const { data, error } = await supabase.from('meals').insert(items.map(({ portion }) => ({
      user_id: user.id, eaten_date: dateParam, meal_time: mealTime,
      food_name: portion.food_name, weight_g: portion.weight_g,
      carbs_g: portion.carbs_g, sodium_mg: portion.sodium_mg, protein_g: portion.protein_g, calories: portion.calories, feedback: "accepted",
    }))).select('id');
    if (error) throw error;
    return (data ?? []).map((d: { id: string }) => d.id);
  };

  const acceptRecommendation = async () => {
    if (!recommendResult || isSavingRecommendation) return;
    if (!window.confirm(`确定已吃这份套餐，要记录到 ${dateParam} ${MEAL_TIME_LABELS[mealTime]} 吗？`)) return;
    setIsSavingRecommendation(true); setRecommendMessage("");
    try {
      const items = recommendResult.plan.items;
      const ids = await saveItems(items);
      setAcceptedMealIds(ids);
      const names = items.map(i => i.portion.food_name), scores = items.map(i => i.score.total);
      void recordRecommendationEvent('accepted', names, scores);
      void recordRecommendationEvent('recorded', names, scores);
      setAccepted(true);
      refresh(n => n + 1);
    }

    catch { setRecommendMessage('记录失败，请检查网络及数据库权限后重试。'); }
    finally { setIsSavingRecommendation(false); }
  };

  const acceptSingle = async (opt: SingleOption) => {
    if (isSavingRecommendation) return;
    if (!window.confirm(`确定已吃「${opt.portion.food_name}」并记录吗？`)) return;
    setIsSavingRecommendation(true); setRecommendMessage("");
    try {
      const ids = await saveItems([{ portion: opt.portion }]);
      setAcceptedMealIds(ids);
      void recordRecommendationEvent('accepted', [opt.portion.food_name], [opt.score.total]);
      void recordRecommendationEvent('recorded', [opt.portion.food_name], [opt.score.total]);
      setAccepted(true);
      setAcceptedSingleName(opt.portion.food_name);
      refresh(n => n + 1);
    }

    catch { setRecommendMessage('记录失败，请重试。'); }
    finally { setIsSavingRecommendation(false); }
  };

  const submitMealFeedback = async (val: string) => {
    setMealFeedback(val);
    if (!acceptedMealIds.length) return;
    try { await supabase.from('meals').update({ feedback: val === 'like' ? 'like' : val === 'dislike' ? 'dislike' : 'ok' }).in('id', acceptedMealIds); } catch { /* ignore */ }
  };

  const submitDetailedMealFeedback = async () => {
    if (!acceptedMealIds.length || !mealTaste || !mealPortion || !mealMatch) { setEvalMsg('请完成味道、分量和推荐匹配度评价。'); return; }
    const { error } = await supabase.from('meals').update({ feedback_taste: mealTaste, feedback_portion: mealPortion, feedback_match: mealMatch }).in('id', acceptedMealIds);
    setEvalMsg(error ? '评价保存失败，请先运行 recommendation_feedback.sql' : '✅ 评价已保存，下次推荐会参考。');
  };

  const ratingButtons = (current: number, set: (value: number) => void) => <span className="ml-2 inline-flex gap-1">{[1, 2, 3, 4, 5].map(n => <button type="button" key={n} onClick={() => set(n)} className={`h-7 w-7 rounded-full text-xs ${n <= current ? 'bg-[#b9dfc1]' : 'bg-white'}`}>{n}</button>)}</span>;

  const mealEvalBlock = (
    <div className="rounded-xl bg-white/70 p-3 space-y-2">
      <p className="text-sm font-medium text-foreground">这餐吃得怎么样？</p>
      <div className="flex flex-wrap gap-2">
        {([["😋", "满意", "like"], ["😕", "一般", "ok"], ["😣", "不合口", "dislike"]] as const).map(([emoji, label, val]) => (
          <button key={val} onClick={() => submitMealFeedback(val)} className={`rounded-full px-3 py-1.5 text-xs ${mealFeedback === val ? "bg-[#b9dfc1] text-[#4b3f3a]" : "border border-[#e5ddd8] bg-white text-[#8a7f7a]"}`}>{emoji} {label}</button>
        ))}
      </div>
      <p className="text-xs text-muted">帮下次推荐更合适（1 不满意，5 满意）</p>
      <p className="text-sm">味道合口{ratingButtons(mealTaste, setMealTaste)}</p>
      <p className="text-sm">分量合适{ratingButtons(mealPortion, setMealPortion)}</p>
      <p className="text-sm">符合预期{ratingButtons(mealMatch, setMealMatch)}</p>
      <button type="button" onClick={submitDetailedMealFeedback} className="rounded-full bg-white px-3 py-1.5 text-xs font-semibold">保存评价</button>
      {evalMsg && <p className="text-xs text-[#8a7f7a]">{evalMsg}</p>}
    </div>
  );

  const updateMealTime = async (id: string, time: MealTime) => {
    setUpdatingTime(id); setRecordError('');
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('请先登录。');
      const { error } = await supabase.from('meals').update({ meal_time: time }).eq('id', id).eq('user_id', user.id);
      if (error) throw error;
      refresh(n=>n+1);
    } catch { setRecordError('时段保存失败'); } finally { setUpdatingTime(null); }
  };

  const handleFeedback = async (mealId: string, type: string) => {
    const meal = mealsList.find(m => m.id === mealId);
    const name = meal ? String(meal.food_name).replace(/^\[AI推荐\]\s*/, '') : '';
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error();
      const {error} = await supabase.from('meals').update({feedback:type}).eq('id',mealId).eq('user_id',user.id);
            if (error) throw error;
      if (name) void recordRecommendationEvent(type === 'like' ? 'liked' : 'disliked', [name]);
      setRecordError('');

      if (name) for (const key of ['likes', 'avoid']) {
        const names = preferences(user.id, key).filter(n => n !== name);
        if ((type === 'like') === (key === 'likes')) names.push(name);
        try { localStorage.setItem('shandai:' + user.id + ':' + key, JSON.stringify(names.slice(-60))); } catch { /* 偏好仍保存在日记 */ }
      }
      refresh(n=>n+1);
    } catch { setRecordError('评价保存失败，请重试。'); }
  };

  if (isLoading) return <div className="min-h-screen flex items-center justify-center text-muted">加载数据中...</div>;

  const addRecordHref = `/record?date=${dateParam}&time=${encodeURIComponent(mealTime)}`;
  const recommendationControls = (
    <div className="space-y-4">
      <button onClick={openPlanModal} className="task-primary w-full">为我搭配一餐</button>
      <section className="rounded-2xl border border-line bg-inset p-4">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">🍽️ 只推荐一种菜</h3>
        <div className="mt-3 flex flex-wrap gap-2">
          {SINGLE_CATS.map(cat => <button key={cat} onClick={() => getSingle(cat)} className="rounded-full border border-line bg-surface px-4 py-2 text-sm text-muted hover:bg-accent-tint">{cat}</button>)}
        </div>
      </section>
      <section className="rounded-2xl border border-line bg-inset p-4">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">🥗 查看这餐的营养参考</h3>
        <div className="mt-3">
          {loadError ? <p className="text-sm">暂时读不到饮食记录，请稍后刷新。</p> :
            allocation.budget ? <BudgetSummary budget={allocation.budget} /> : <p className="text-sm">{allocation.error}</p>}
        </div>
      </section>
      
    </div>
  );

  return (
    <main className="page-shell flex flex-1 flex-col items-center px-4 py-8 sm:px-6 sm:py-12">
      <div className="w-full max-w-3xl space-y-6 sm:space-y-7">
        <header className="space-y-5 sm:space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-3xl font-semibold tracking-tight">{recommendView ? "推荐一餐" : "饮食日记"}</h1>
            <div className="flex flex-wrap gap-2">
              <Link href={recommendView ? "/eat" : "/"} className="surface-link border bg-surface px-4 text-sm">{recommendView ? "返回找吃的" : "返回首页"}</Link>
              {!recommendView && <Link href={addRecordHref} className="task-primary">记一餐</Link>}
            </div>
          </div>
          {recommendView ? <p className="text-[0.9375rem] leading-relaxed text-muted">先选用餐时段，再查看适合你的搭配。</p> : (
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line pb-4">
              <form action="/daily" className="flex flex-wrap items-center gap-2">
                <label htmlFor="journal-date" className="text-sm font-medium">查看日期</label>
                <input id="journal-date" type="date" name="date" defaultValue={dateParam} max={today} required className="form-field min-h-11 min-w-0 rounded-lg border px-2 text-sm" />
                <button type="submit" className="min-h-11 rounded-lg border border-line bg-surface px-3 text-sm font-semibold hover:bg-accent-soft">查看</button>
                {dateParam !== today && <Link href="/daily" className="surface-link px-3 text-sm">回到今天</Link>}
              </form>
              <div className="flex flex-wrap gap-x-4">
                <Link href="/#diet-trends" className="inline-flex min-h-11 items-center text-sm font-semibold text-accent hover:underline">饮食趋势</Link>
              </div>
            </div>
          )}
        </header>

        {!recommendView && <Link href={`/report?fromDate=${dateParam}`} className="surface-link gap-2 border bg-white px-4 py-2 text-sm">
          <Stethoscope size={17} aria-hidden="true" />复诊报告
        </Link>}

        {/* 时段切换 */}
        <div className="surface-card p-3 sm:p-4">
          <div className={`grid gap-2 ${recommendView ? 'grid-cols-4' : 'grid-cols-3 sm:grid-cols-5'}`} role="group" aria-label="用餐时段">
            {(recommendView ? TAB_TIMES : ['all' as const, ...TAB_TIMES]).map(t => (
              <button key={t} type="button" aria-pressed={mealFilter === t} onClick={() => { setMealFilter(t); setRecommendResult(null); setSingleOptions(null); }}
                className={`min-h-11 rounded-2xl px-1 text-center text-sm font-medium ${mealFilter === t ? "bg-[#ddefe0] text-foreground" : "bg-inset text-muted hover:bg-background"}`}>
                {t === 'all' ? '全天' : t === "下午" ? "下午加餐" : MEAL_TIME_LABELS[t]}
              </button>
            ))}
          </div>
        </div>

        {mealFilter === '下午' && <p className="text-sm text-muted">下午加餐共用午餐剩余额度。</p>}
        {recommendView ? <section className="surface-card p-5">{recommendationControls}</section> : <>
        <section className="surface-card p-5 sm:p-6" aria-labelledby="meal-records">
          <h2 id="meal-records" className="mb-4 text-lg font-semibold">{mealFilter === 'all' ? '全天' : MEAL_TIME_LABELS[mealFilter]}的记录</h2>
          {(loadError || recordError) && <p role="alert" className="mb-4 rounded-xl bg-error-soft px-4 py-3 text-sm text-error">{recordError || "暂时读不到饮食记录，请稍后刷新。"}</p>}
          {!loadError && filteredMeals.length === 0 && <p className="text-sm text-muted">{mealFilter === 'all' ? '这天还没有记录。' : '这个时段还没有记录。'}</p>}
          {filteredMeals.length > 0 && (
            <ul className="space-y-3 max-h-80 overflow-y-auto pr-1">{filteredMeals.map((m) => (
              <li key={m.id} className="record-item flex flex-col p-4"><div className="flex flex-col gap-1"><span className="font-medium text-foreground">{m.food_name}{m.restaurant_name ? ` · ${m.restaurant_name}` : ''}</span>{m.nutrition_source != null && <span className="text-xs text-warning">营养来源：{m.nutrition_source === 'reference' ? '参考配方' : m.nutrition_source === 'estimated' ? '估算' : m.nutrition_source === 'unknown' ? '未知' : '商家标注'}{m.nutrition_note ? ` · ${m.nutrition_note}` : ''}</span>}<span className="text-xs text-muted">碳水 {m.carbs_g == null ? '缺失' : round(m.carbs_g)+'g'} · 钠 {m.sodium_mg == null ? '缺失' : round(m.sodium_mg)+'mg'} · 蛋白质 {m.protein_g == null ? '缺失' : `${round(m.protein_g)}g`}{m.calories != null ? ` · 热量 ${round(m.calories)}kcal` : ''}</span></div><label className="mt-3 text-xs text-muted">用餐时段<select aria-label={`${m.food_name}的用餐时段`} value={m.meal_time ?? ''} disabled={updatingTime !== null} onChange={e => updateMealTime(m.id, e.target.value as MealTime)} className="form-field ml-2 rounded-xl border p-2 bg-surface disabled:opacity-50"><option value="" disabled>未分类，请补选</option>{MEAL_TIMES.map(time => <option key={time} value={time}>{MEAL_TIME_LABELS[time]}</option>)}</select></label><div className="mt-3 flex justify-end gap-2 border-t border-line pt-3"><button onClick={() => handleFeedback(m.id, 'like')} className={`rounded-full px-3 py-1 text-xs ${m.feedback === 'like' ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-inset'}`}>♡ 喜欢</button><button onClick={() => handleFeedback(m.id, 'dislike')} className={`rounded-full px-3 py-1 text-xs ${m.feedback === 'dislike' ? 'bg-error-soft text-error' : 'text-muted hover:bg-inset'}`}>不太喜欢</button></div></li>
            ))}</ul>
          )}
        </section>
        {!loadError && mealsList.length > 0 && <details className="surface-card p-5">
          <summary className="cursor-pointer font-semibold">全天营养明细</summary>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div className="rounded-3xl bg-warning-soft p-5"><div className="flex items-center justify-between"><span className="font-semibold text-carbs">碳水参考</span><span className="text-xs text-muted">全天已记录</span></div><strong className="mt-3 block text-2xl font-semibold text-muted">{carbSummary.missing ? '数据不完整' : todayCarbs.toFixed(2)}<small className="ml-1 text-sm font-normal">g</small></strong><div className="mt-3 h-2 overflow-hidden rounded-full bg-surface/70"><div className="h-full rounded-full bg-carbs" style={{ width: `${Math.min((todayCarbs / carbLimit) * 100, 100)}%` }} /></div><p className="mt-2 text-xs text-warning">{carbSummary.exact ? `按已记录值还可安排 ${Math.max(carbLimit - todayCarbs, 0).toFixed(2)} g` : `已知部分 ${todayCarbs.toFixed(2)}g；含未知或估算，无法给出精确剩余值`}</p></div>
          <div className="rounded-3xl bg-sodium-soft p-5"><div className="flex items-center justify-between"><span className="font-semibold text-sodium">钠参考</span><span className="text-xs text-muted">全天已记录</span></div><strong className="mt-3 block text-2xl font-semibold text-sodium">{sodiumSummary.missing ? '数据不完整' : todaySodium.toFixed(2)}<small className="ml-1 text-sm font-normal">mg</small></strong><div className="mt-3 h-2 overflow-hidden rounded-full bg-surface/70"><div className="h-full rounded-full bg-sodium" style={{ width: `${Math.min((todaySodium / sodiumLimit) * 100, 100)}%` }} /></div><p className="mt-2 text-xs text-sodium">{sodiumSummary.exact ? `按已记录值还可安排 ${Math.max(sodiumLimit - todaySodium, 0).toFixed(2)} mg` : `已知部分 ${todaySodium.toFixed(2)}mg；含未知或估算，无法给出精确剩余值`}</p></div>
        </div>

        {/* 其他营养数值 */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-2xl bg-surface p-4 shadow-sm text-center"><p className="text-xl font-semibold text-foreground">{proteinSummary.missing ? '数据不完整' : round(todayProtein)}<small className="ml-1 text-xs text-muted">g</small></p><p className="mt-1 text-xs text-muted">蛋白质</p></div>
          <div className="rounded-2xl bg-surface p-4 shadow-sm text-center"><p className="text-xl font-semibold text-foreground">{calorieSummary.missing ? '数据不完整' : round(todayCalories)}<small className="ml-1 text-xs text-muted">kcal</small></p><p className="mt-1 text-xs text-muted">热量</p></div>
          <div className="rounded-2xl bg-surface p-4 shadow-sm text-center"><p className="text-xl font-semibold text-foreground">{mealsList.length}<small className="ml-1 text-xs text-muted">条</small></p><p className="mt-1 text-xs text-muted">记录条数</p></div>
          {mealFilter !== 'all' && <div className="rounded-2xl bg-surface p-4 shadow-sm text-center"><p className="text-xl font-semibold text-foreground">{filteredMeals.length}<small className="ml-1 text-xs text-muted">条</small></p><p className="mt-1 text-xs text-muted">{MEAL_TIME_LABELS[mealFilter]}记录</p></div>}
        </div>

        </details>}

        {!loadError && !uncertainIntake && (todayCarbs > carbLimit || todaySodium > sodiumLimit) && (
          <div className="rounded-3xl bg-error-soft p-5 text-sm leading-6 text-error">
            <p className="font-semibold">🍵 今天有点超了？别慌，这样补救：</p>
            <p className="mt-1">{remediation(todayCarbs > carbLimit && todaySodium > sodiumLimit ? 'both' : todayCarbs > carbLimit ? 'carbs' : 'sodium')}</p>
          </div>
        )}

        <section className="surface-card p-5">
          <h2 className="mb-4 text-lg font-semibold">看看这餐可以吃什么</h2>
          <div>{recommendationControls}</div>
        </section>
        </>}
      </div>

      {showRecommend && (
        <dialog ref={dialog} aria-label="推荐结果" onCancel={e=>{ if (isRecommending || isSavingRecommendation) e.preventDefault(); else setShowRecommend(false); }} className={`recommend-dialog ${recommendResult ? "plan-result-dialog" : ""} bg-surface text-foreground p-5 sm:p-7 max-h-[90vh] overflow-y-auto space-y-4 shadow-2xl`}>
            <button type="button" aria-label="关闭推荐" className="close-result" disabled={isRecommending || isSavingRecommendation} onClick={()=>setShowRecommend(false)}>×</button>
            <h2 className="text-center text-xl font-semibold text-foreground">{singleOptions ? "这几道可以选" : "给你搭的一餐"}</h2>


            {isRecommending ? (
              <div className="text-center py-8 space-y-3"><div className="animate-spin w-8 h-8 border-4 border-accent border-t-transparent rounded-full mx-auto"></div><p className="text-muted text-sm">正在看看这餐有哪些菜既合口味，又在你的额度内…</p></div>
            ) : singleOptions ? (
              <div className="space-y-3">
                {accepted && acceptedSingleName && (
                  <div className="rounded-2xl bg-accent-soft p-4 space-y-3">
                    <p className="font-semibold text-accent">已保存「{acceptedSingleName}」到饮食日记</p>
                    <div className="flex gap-2">
                      <Link href={`/cook?dish=${encodeURIComponent(acceptedSingleName)}`} className="flex-1 rounded-full bg-accent-tint px-3 py-2.5 text-center text-sm font-semibold text-foreground">🍳 自己做 → 直接学做法</Link>
                      <Link href={`/takeout?date=${dateParam}&time=${encodeURIComponent(mealTime)}&dish=${encodeURIComponent(acceptedSingleName)}`} className="flex-1 rounded-full bg-accent-tint px-3 py-2.5 text-center text-sm font-semibold text-foreground">🛵 附近选餐 → 找同款外卖</Link>
                    </div>
                    {mealEvalBlock}
                  </div>
                )}
                {recommendMessage && <p role="alert">{recommendMessage}</p>}
                {singleOptions.map((opt, i) => (
                  <div key={i} className="rounded-2xl bg-inset p-4">
                    <p className="font-semibold text-foreground">{opt.portion.food_name} · {opt.portion.weight_g} g</p>
                    <p className="mt-1 text-xs text-muted">碳水 {round(opt.portion.carbs_g)}g · 钠 {round(opt.portion.sodium_mg)}mg · 蛋白质 {opt.portion.protein_g == null ? "未知" : round(opt.portion.protein_g)+"g"} · 热量 {round(opt.portion.calories)}kcal</p>
                    {resultBudget && <div className="mt-3"><Explanation items={[opt]} budget={resultBudget} kind="single" lifestyle={singleContext} /></div>}
                    <button disabled={accepted || isSavingRecommendation} onClick={() => acceptSingle(opt)} className="mt-2 rounded-full bg-accent-tint px-4 py-2 text-sm font-semibold text-foreground disabled:opacity-50">记录这道</button>
                  </div>
                ))}
              </div>
            ) : recommendResult ? (
              <div className="rounded-3xl bg-inset p-4 text-sm text-muted space-y-3">
                {previousPlan && <RecommendationChange previous={previousPlan.items} current={recommendResult.plan.items} />}
                <div className="plan-result-grid">
                  <Explanation items={recommendResult.plan.items} budget={recommendResult.budget} kind="plan" lifestyle={recommendResult.explanationContext} />
                  <div className="min-w-0 space-y-3">
                {swapMode && <p className="rounded-xl bg-accent-soft px-3 py-2 text-xs text-accent">勾你想换的菜，再点「换所选」。其他菜和份量照旧。</p>}
                <ul className="space-y-2">
                  {recommendResult.plan.items.map(({ role, portion }) => (
                    <li key={role} className="rounded-2xl bg-surface p-3 shadow-sm">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-xs text-accent">{ROLE_LABELS[role]}</p>
                          <p className="font-semibold mt-1 text-foreground">{portion.food_name} · {portion.weight_g} g</p>
                          <p className="text-sm text-muted mt-1">碳水 {round(portion.carbs_g)}g · 钠 {round(portion.sodium_mg)}mg · 蛋白质 {round(portion.protein_g ?? 0)}g</p>
                        </div>
                        <div className="flex flex-col items-end gap-1.5">
                          {accepted ? null : swapMode ? (
                            <label className="flex items-center gap-1 text-xs text-foreground"><input type="checkbox" checked={selectedSwap.has(role)} onChange={() => toggleSwapSelect(role)} />换</label>
                          ) : (
                            <button onClick={() => swapOne(role)} aria-label={"更换"+portion.food_name} disabled={isRecommending || isSavingRecommendation} className="min-h-11 min-w-12 rounded-full border border-line bg-surface px-2.5 py-1 text-sm text-muted hover:bg-accent-soft">↻ 换</button>
                          )}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
                <p className="font-semibold text-foreground">整餐：碳水 {round(recommendResult.plan.totals.carbs_g)}g · 钠 {round(recommendResult.plan.totals.sodium_mg)}mg · 蛋白质 {round(recommendResult.plan.totals.protein_g)}g · 热量 {round(recommendResult.plan.totals.calories)}kcal</p>
                <button onClick={() => speak(recommendResult.plan.items.map(i => `${ROLE_LABELS[i.role]} ${i.portion.food_name} ${i.portion.weight_g}克`).join("，"))} className="text-xs text-accent hover:underline">朗读本餐</button>

                {accepted ? (
                  <div className="rounded-2xl bg-accent-soft p-4 space-y-3">
                    <p className="font-semibold text-accent">已保存到饮食日记</p>
                    <div className="flex gap-2">
                      <Link href={`/cook?dishes=${encodeURIComponent(recommendResult.plan.items.map(i => i.portion.food_name).join(","))}`} className="flex-1 rounded-full bg-accent-tint px-3 py-2.5 text-center text-sm font-semibold text-foreground">🍳 自己做 → 直接学做法</Link>
                      <Link href={`/takeout?date=${dateParam}&time=${encodeURIComponent(mealTime)}&dish=${encodeURIComponent(recommendResult.plan.items.find(i => i.role === 'protein')?.portion.food_name ?? recommendResult.plan.items[0]?.portion.food_name ?? '')}`} className="flex-1 rounded-full bg-accent-tint px-3 py-2.5 text-center text-sm font-semibold text-foreground">🛵 附近选餐 → 找同款外卖</Link>
                    </div>
                    {mealEvalBlock}
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {!swapMode ? (
                      <>
                        <button disabled={isRecommending || isSavingRecommendation} onClick={() => setSwapMode(true)} className="flex-1 rounded-full bg-surface px-3 py-3 font-semibold text-foreground border border-line">多选换</button>
                        <button disabled={isRecommending || isSavingRecommendation} onClick={() => getPlan()} className="flex-1 rounded-full bg-accent-tint py-3 font-semibold text-foreground disabled:opacity-50">换一套</button>
                        <button disabled={isSavingRecommendation} onClick={acceptRecommendation} className="flex-1 rounded-full bg-accent-tint py-3 font-semibold text-foreground disabled:opacity-50">{isSavingRecommendation ? '保存中…' : '记录整餐'}</button>
                      </>
                    ) : (
                      <>
                        <button disabled={isRecommending} onClick={() => {setSwapMode(false);setSelectedSwap(new Set());}} className="flex-1 rounded-full bg-surface px-3 py-3 font-semibold text-muted border border-line">取消</button>
                        <button disabled={isRecommending || !selectedSwap.size} onClick={swapSelected} className="flex-1 rounded-full bg-accent-tint py-3 font-semibold text-foreground disabled:opacity-50">换所选</button>
                      </>
                    )}
                  </div>
                )}
                {recommendMessage && <p role="alert" className="text-sm text-error">{recommendMessage} 原搭配已保留。</p>}
                  </div>
                </div>
              </div>
            ) : (
              <p role="status" className="text-center text-warning">{recommendMessage || '暂无推荐'}</p>
            )}

            <button disabled={isRecommending || isSavingRecommendation} onClick={() => setShowRecommend(false)} className="w-full text-muted text-sm py-2 disabled:opacity-50">关闭</button>
        </dialog>
      )}
    </main>
  );
}

function DailyRoute() {
  const params = useSearchParams();
  return <DailyDetail key={params.toString()} />;
}

export default function DailyPage() {
  return <Suspense fallback={<div className="min-h-screen flex items-center justify-center text-muted">加载中...</div>}><DailyRoute /></Suspense>;
}
