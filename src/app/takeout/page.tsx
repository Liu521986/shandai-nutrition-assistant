"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { MapPin, Search, SlidersHorizontal, Upload, Heart, UtensilsCrossed, X, RefreshCw, Clipboard, ArrowUpRight } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { defaultMealTime, isMealTime, localDate, MEAL_TIMES, MEAL_TIME_LABELS, validDate, type MealBudget, type MealTime } from '@/lib/recommendation';
import { DEFAULT_TAKEOUT_PREFERENCES, type RankedDish, type Restaurant, type TakeoutFeedback, type TakeoutInsights, type TakeoutPlan, type TakeoutPreferences } from '@/lib/takeout';
import BudgetSummary from '../daily/budget-summary';

type Result = { ranked: RankedDish[]; plans: TakeoutPlan[]; insights?: TakeoutInsights; restaurants?: Restaurant[]; menus?: Restaurant[]; notices?: string[]; budget: MealBudget | null; budgetMessage: string; excluded: number; feedback: TakeoutFeedback[] };
type Bootstrap = Result & { preferences: TakeoutPreferences; capabilities: { nearby: boolean; provider: boolean; menuRecognition: boolean } };
const SOURCE_LABEL = { merchant: '商家每份标注', reference: '参考配方', estimated: '膳待每份估算', unknown: '营养未知' };
const STATUS_LABEL = { label_within: '商家标注在本餐额度内', reference_within: '参考配方在额度内', estimated_within: '每份估算在额度内', unknown: '无法验证本餐额度' };
const inputClass = 'form-field w-full rounded-xl border px-3 py-3 text-sm';
const buttonClass = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-[#eef7ef] px-4 py-2 text-sm font-medium disabled:opacity-50';
function splitList(value: string) { return value.split(/[,，、\n]/).map(s => s.trim()).filter(Boolean).slice(0, 30); }
function amount(value: number | null, unit: string) { return value === null ? '未知' : `${Number(value.toFixed(1))}${unit}`; }
function TakeoutContent() {
  const params = useSearchParams(), router = useRouter();
  const initialDish = params.get('dish') ?? '';
  const [date, setDate] = useState(() => validDate(params.get('date')) ? params.get('date')! : localDate());
  const [time, setTime] = useState<MealTime>(() => isMealTime(params.get('time')) ? params.get('time') as MealTime : defaultMealTime());
  const [preferences, setPreferences] = useState<TakeoutPreferences>(DEFAULT_TAKEOUT_PREFERENCES);
  const [capabilities, setCapabilities] = useState({ nearby: false, provider: false, menuRecognition: false });
  const [result, setResult] = useState<Result | null>(null), [menus, setMenus] = useState<Restaurant[]>([]);
  const [feedback, setFeedback] = useState<TakeoutFeedback[]>([]);
  const [query, setQuery] = useState(initialDish), [address, setAddress] = useState('');
  const [location, setLocation] = useState<{ latitude: number; longitude: number; system: 'wgs84' } | null>(null);
  const [locating, setLocating] = useState(false), [loading, setLoading] = useState(true), [error, setError] = useState(''), [message, setMessage] = useState('');
  const [tab, setTab] = useState<'dishes' | 'plans' | 'restaurants' | 'favorites'>('dishes');
  const [settingsOpen, setSettingsOpen] = useState(false), [importOpen, setImportOpen] = useState(false);
  const [importName, setImportName] = useState(''), [importAddress, setImportAddress] = useState(''), [importUrl, setImportUrl] = useState(''), [menuText, setMenuText] = useState('');
  const [ingredientsConfirmed, setIngredientsConfirmed] = useState(false);
  const [enrichDish, setEnrichDish] = useState<RankedDish | null>(null);
  const [enrichIngredients, setEnrichIngredients] = useState(''), [enrichComplete, setEnrichComplete] = useState(false);
  const [referenceQuery, setReferenceQuery] = useState(''), [referenceOptions, setReferenceOptions] = useState<{ name: string; baseWeight: number | null; nutrients: Record<string, number | null> }[]>([]);
  const [referenceName, setReferenceName] = useState(''), [referenceWeight, setReferenceWeight] = useState('');
  const [feedbackTarget, setFeedbackTarget] = useState<{ kind: 'dish' | 'restaurant'; key: string; name: string; restaurantId: string } | null>(null);
  const [feedbackForm, setFeedbackForm] = useState({ taste: 0, portion: 0, value: 0, health: 0, delivery: 0, wouldOrder: true, comment: '' });
  const [selected, setSelected] = useState<{ restaurant: Restaurant; items: RankedDish[] } | null>(null);
  const [fraction, setFraction] = useState(1), [recordConfirmed, setRecordConfirmed] = useState(false), [recordDate, setRecordDate] = useState(''), [recordTime, setRecordTime] = useState<MealTime>('中午');
  const requestId = useRef(''), activeRequest = useRef(0), imageInput = useRef<HTMLInputElement>(null), mounted = useRef(true), autoSearched = useRef(false);
  const api = useCallback(async (body?: Record<string, unknown>, suffix = '') => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) { router.push('/login'); throw new Error('请先登录。'); }
    const response = await fetch('/api/takeout' + suffix, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${session.access_token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}), cache: 'no-store' });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || '操作失败，请重试。');
    return data;
  }, [router]);
  const bootstrap = useCallback(async () => {
    const sequence = ++activeRequest.current;
    setLoading(true); setError(''); setResult(null);
    try {
      const data: Bootstrap = await api(undefined, `?date=${date}&time=${encodeURIComponent(time)}`);
      if (sequence !== activeRequest.current || !mounted.current) return;
      if (!data?.capabilities || !data.preferences || !Array.isArray(data.feedback)) throw new Error('选餐服务返回的数据不完整，请稍后重试。');
      setPreferences(data.preferences); setCapabilities(data.capabilities); setMenus(data.menus ?? []); setFeedback(data.feedback);
      setResult({ ...data, restaurants: data.menus ?? [] });
    } catch (e) { if (sequence === activeRequest.current && mounted.current) setError(e instanceof Error ? e.message : '加载失败。'); }
    finally { if (sequence === activeRequest.current && mounted.current) setLoading(false); }
  }, [api, date, time]);
  useEffect(() => {
    mounted.current = true;
    const timer = window.setTimeout(() => { void bootstrap(); }, 0);
    return () => { window.clearTimeout(timer); mounted.current = false; };
  }, [bootstrap]);
  // 从「这餐吃什么」带入菜名时，加载完成后自动按该菜搜索附近同类外卖。
  useEffect(() => {
    if (!initialDish || autoSearched.current || loading) return;
    autoSearched.current = true;
    setMessage(`已按「${initialDish}」搜索附近同类外卖；可修改搜索词后重新搜索。`);
    void search();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);
  async function run(task: () => Promise<void>) {
    if (loading) return;
    setLoading(true); setError(''); setMessage('');
    try { await task(); } catch (e) { setError(e instanceof Error ? e.message : '操作失败。'); } finally { setLoading(false); }
  }
  async function search() {
    await run(async () => {
      const sequence = ++activeRequest.current;
      const data: Result = await api({ action: 'search', date, time, query, address, location });
      if (sequence !== activeRequest.current) return;
      setResult(data); setFeedback(data.feedback); setTab('restaurants');
    });
  }
  function locate() {
    if (!navigator.geolocation) { setError('此浏览器不支持定位，请填写地址。'); return; }
    setLocating(true); setError('');
    navigator.geolocation.getCurrentPosition(p => {
      if (!mounted.current) return;
      setLocation({ latitude: p.coords.latitude, longitude: p.coords.longitude, system: 'wgs84' }); setAddress(''); setLocating(false); setMessage('已取得本次位置，点击“搜索”查询。位置不会保存到用户档案。');
    }, () => { if (mounted.current) { setLocating(false); setError('未获得定位权限或定位失败，请使用详细地址。'); } }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
  }
  async function saveSettings() {
    await run(async () => { await api({ action: 'settings', preferences }); setSettingsOpen(false); await bootstrap(); setMessage('设置已保存，已按新条件重排我的菜单；附近搜索请重新查询。'); });
  }
  function openImport(restaurant?: Restaurant) {
    setImportName(restaurant?.name ?? ''); setImportAddress(restaurant?.address ?? ''); setImportUrl(restaurant?.meituanUrl ?? restaurant?.mapUrl ?? '');
    setMenuText(restaurant?.dishes.map(d => `${d.name} | ${d.price ?? ''} | ${d.description}`).join('\n') ?? ''); setIngredientsConfirmed(false); setImportOpen(true);
  }
  async function saveImport() {
    await run(async () => {
      await api({ action: 'import', restaurantName: importName, address: importAddress, sourceUrl: importUrl, menuText, ingredientsConfirmed });
      setImportOpen(false); await bootstrap(); setMessage('菜单已保存并参与排序；价格、在售情况和配送范围仍需在来源页面核对。'); setTab('dishes');
    });
  }
  async function recognize(file: File | undefined) {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 3800000) { setError('请选择不超过3.8MB的 JPEG、PNG 或 WebP 图片。'); return; }
    await run(async () => {
      const image = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = reject; reader.readAsDataURL(file); });
      const data = await api({ action: 'recognize', image });
      setMenuText(data.menuText); if (!importName) setImportName(data.restaurantName); setMessage(data.note);
    });
    if (imageInput.current) imageInput.current.value = '';
  }
  async function findReference() {
    await run(async () => { const data = await api(undefined, `/food-search?q=${encodeURIComponent(referenceQuery)}`); setReferenceOptions(data.options); });
  }
  async function saveEnrichment() {
    if (!enrichDish) return;
    await run(async () => {
      await api({ action: 'enrichDish', restaurantId: enrichDish.restaurantId, dishId: enrichDish.dish.id, ingredients: splitList(enrichIngredients), ingredientsComplete: enrichComplete, ...(referenceName ? { useReference: true, referenceName, weightG: Number(referenceWeight) } : {}) });
      setEnrichDish(null); await bootstrap(); setMessage('配料与参考信息已保存；参考营养不等于商家实测，来源已保留。');
    });
  }
  async function giveFeedback(item: RankedDish, patch: Record<string, unknown>) {
    await run(async () => {
      await api({ action: 'feedback', key: item.key, foodName: item.dish.name, restaurantId: item.restaurantId, ...patch });
      await bootstrap(); setMessage('反馈已保存，已更新推荐。');
    });
  }
  function openRecord(items: RankedDish[]) {
    const restaurant = menus.find(r => r.id === items[0].restaurantId);
    if (!restaurant) {
      const candidate = result?.restaurants?.find(r => r.id === items[0].restaurantId);
      if (candidate) { openImport(candidate); setMessage('请先核对并保存这家店的菜单，再从“我的菜单”确认实际记餐。'); }
      return;
    }
    requestId.current = crypto.randomUUID(); setSelected({ restaurant, items }); setFraction(1); setRecordConfirmed(false); setRecordDate(date); setRecordTime(time);
  }
  async function recordMeal() {
    if (!selected || !recordConfirmed) return;
    await run(async () => {
      await api({ action: 'record', date: recordDate, time: recordTime, restaurantId: selected.restaurant.id, dishIds: selected.items.map(i => i.dish.id), fraction, requestId: requestId.current });
      setSelected(null); await bootstrap(); setMessage('已按实际食用比例记入饮食日记；估算营养会保留估算来源，不会伪装成商家实测。');
    });
  }
  async function submitDetailedFeedback() {
    if (!feedbackTarget) return;
    const fields = feedbackForm;
    if (feedbackTarget.kind === 'dish' && (!fields.taste || !fields.portion || !fields.value || !fields.health)) { setError('请完成这道菜的四项评价，才能帮助膳待学习。'); return; }
    if (feedbackTarget.kind === 'restaurant' && (!fields.value || !fields.delivery)) { setError('请完成餐厅的价格体验和配送体验评价。'); return; }
    await run(async () => {
      await api({ action: 'feedback', key: feedbackTarget.key, foodName: feedbackTarget.name, restaurantId: feedbackTarget.restaurantId,
        ...(feedbackTarget.kind === 'dish' ? { taste_rating: fields.taste, portion_rating: fields.portion, value_rating: fields.value, health_fit_rating: fields.health } : { value_rating: fields.value, delivery_rating: fields.delivery }),
        would_order_again: fields.wouldOrder, comment: fields.comment });
      setFeedbackTarget(null); await bootstrap(); setMessage('评价已保存，后续推荐会参考你的真实体验。');
    });
  }
  function openDetailedFeedback(target: { kind: 'dish' | 'restaurant'; key: string; name: string; restaurantId: string }) {
    setFeedbackTarget(target); setFeedbackForm({ taste: 0, portion: 0, value: 0, health: 0, delivery: 0, wouldOrder: true, comment: '' });
  }

    function rating(label: string, value: number, current: number, set: (value: number) => void) {
    return <label className="block text-sm"><span>{label}</span><span className="mt-2 flex gap-1">{[1, 2, 3, 4, 5].map(n => <button type="button" key={n} aria-label={`${label}${n}分`} onClick={() => set(n)} className={`h-9 w-9 rounded-full text-sm ${n <= current ? 'bg-[#b9dfc1] text-[#4b3f3a]' : 'bg-[#f4f0eb] text-[#8a7f7a]'}`}>{n}</button>)}</span></label>;
  }

  async function copy(value: string) {
    try { await navigator.clipboard.writeText(value); setMessage('已复制，可到外卖平台粘贴搜索或核对。'); } catch { setError('浏览器无法访问剪贴板，请手动选择文字复制。'); }
  }
  const restaurants = result?.restaurants ?? menus;
  const ranked = result?.ranked ?? [];
  const visible = tab === 'favorites' ? ranked.filter(i => feedback.find(f => f.dish_key === i.key)?.favorite) : ranked;
  const pareto = ranked.filter(candidate => !ranked.some(other => other.key !== candidate.key &&
    other.confidence >= candidate.confidence && other.breakdown.preference >= candidate.breakdown.preference &&
    other.breakdown.balance >= candidate.breakdown.balance && other.breakdown.practicality >= candidate.breakdown.practicality &&
    other.breakdown.variety >= candidate.breakdown.variety &&
    (other.confidence > candidate.confidence || other.breakdown.preference > candidate.breakdown.preference ||
     other.breakdown.balance > candidate.breakdown.balance || other.breakdown.practicality > candidate.breakdown.practicality ||
     other.breakdown.variety > candidate.breakdown.variety))).slice(0, 4);
  function dishCard(item: RankedDish) {
    const restaurant = restaurants.find(r => r.id === item.restaurantId), f = feedback.find(row => row.dish_key === item.key), n = item.dish.nutrition;
    const tasteReason = item.reasons.find(reason => reason.startsWith('匹配口味：'))?.slice('匹配口味：'.length);
    return <article id={`dish-${encodeURIComponent(item.key)}`} key={item.key} className="surface-card space-y-4 p-5 sm:p-6">
      <div className="flex items-start justify-between gap-3"><div><p className="text-xs text-[#8a7f7a]">{item.restaurantName}{restaurant?.distanceM != null ? ` · ${(restaurant.distanceM / 1000).toFixed(1)}公里直线距离` : ' · 距离未知'}</p><h3 className="mt-1 text-xl font-semibold">{item.dish.name}</h3><p className="mt-1 text-sm">{item.dish.price === null ? '价格未知' : `参考标价 ¥${item.dish.price}`} {item.dish.portion || '· 商家规格未说明'}</p></div><button disabled={loading} aria-label={f?.favorite ? '取消收藏' : '收藏菜品'} className={buttonClass} onClick={() => giveFeedback(item, { favorite: !f?.favorite })}><Heart size={17} fill={f?.favorite ? 'currentColor' : 'none'} /></button></div>
      {item.dish.description && <p className="text-sm leading-6 text-[#766b65]">{item.dish.description}</p>}
      <div className="flex flex-wrap gap-2 text-xs"><span className="rounded-full bg-[#fff0df] px-3 py-1.5">{SOURCE_LABEL[item.dish.nutritionSource]}</span><span className="rounded-full bg-[#eef7ef] px-3 py-1.5">{STATUS_LABEL[item.budgetStatus]}</span><span className="rounded-full bg-[#e9f1f8] px-3 py-1.5">{({health_priority:'健康风险优先',structure_balance:'结构补足',preference_match:'口味偏好',evidence_priority:'营养证据优先',convenience:'便利优先'} as const)[item.recommendationType]}</span><span className="rounded-full bg-[#fff0df] px-3 py-1.5">证据完整度 {item.confidence}%</span>{item.restaurantId.startsWith('amap-') && <span className="rounded-full bg-[#e9f1f8] px-3 py-1.5">地图特色菜线索，非实时菜单</span>}</div>
      <p className="text-sm">{item.dish.nutritionSource === 'estimated' ? `估算整份${item.dish.weightG ? `（约${item.dish.weightG}g/ml）` : ''}` : item.dish.nutritionSource === 'reference' ? `参考菜库${item.dish.weightG ? `（${item.dish.weightG}g）` : ''}` : item.dish.nutritionSource === 'merchant' ? '商家标注' : '营养数据'}：碳水 {amount(n.carbs_g, 'g')} · 钠 {amount(n.sodium_mg, 'mg')} · 蛋白质 {amount(n.protein_g, 'g')} · 热量 {amount(n.calories, 'kcal')}</p>
      {result?.budget && <p className="text-xs leading-5 text-[#766b65]">本餐个人可用额度：碳水 {amount(result.budget.carbs.available, 'g')} · 钠 {amount(result.budget.sodium.available, 'mg')}。该菜按当前来源与整份估值比较；配方或份量不符时结果会偏离实际。</p>}
      {item.dish.nutritionSource === 'estimated' && <p className="border-l-2 border-[#d39b54] pl-3 text-xs leading-5 text-[#766b65]">这是膳待按菜品类型、常见外卖整份重量和烹调/调味线索生成的保守估算；唯一同名标准菜命中时优先使用菜库换算。不是商家实测，建议核对份量、主辅料、用油和酱盐。估算会参与筛选，但保留估算来源。</p>}
      <section aria-label="外卖推荐依据" className="space-y-2 rounded-xl border border-line bg-inset p-3.5 text-sm leading-6 text-muted">
        <h4 className="font-semibold text-foreground">这道外卖适合你吗？</h4>
        {item.budgetStatus === 'label_within' && <p>按商家标的这一份算，碳水和钠都在你的本餐额度内。下单时可以再看一眼规格。</p>}
        {item.budgetStatus === 'estimated_within' && <p>按常见外卖份量估算，这一份大概在你的碳水和钠额度内。实际给多少、怎么调味，可以先问商家。</p>}
        {item.budgetStatus === 'reference_within' && <p>按菜库里的参考做法算，这一份在你的碳水和钠额度内。点单前可以问问商家的实际份量和做法。</p>}
        {item.budgetStatus === 'unknown' && <p>手头的信息还算不出这份是否超出你的额度。点单前可以问问商家份量、配料和调味。</p>}
        {tasteReason && <p>口味上也合你选的「{tasteReason}」。</p>}
        {item.reasons.includes('你之前喜欢或收藏过这道菜') && <p>你以前点过喜欢或收藏，这次也把它排进来了。</p>}
        <button type="button" className="min-h-9 font-medium text-accent underline underline-offset-4" onClick={() => setSettingsOpen(true)}>改改这餐的要求</button>
      </section>
      <details className="rounded-xl bg-[#fffaf6] p-3 text-xs leading-6 text-[#766b65]"><summary className="cursor-pointer font-medium">看看怎么排的，还有什么要问商家</summary><p>这道菜的匹配分是 {item.score}，用于比较候选。</p><p>营养数据 {item.breakdown.evidence} · 偏好 {item.breakdown.preference} · 食物搭配 {item.breakdown.balance} · 距离和价格 {item.breakdown.practicality} · 多样性 {item.breakdown.variety}</p><ul>{item.reasons.map(reason => <li key={reason}>• {reason}</li>)}</ul><ul>{item.warnings.map(warning => <li key={warning}>• {warning}</li>)}</ul><p>来源：{restaurant?.source ?? '菜单来源'}；获取时间：{new Date(item.dish.fetchedAt).toLocaleString('zh-CN')}</p>{item.dish.nutritionNote && <p>{item.dish.nutritionNote}</p>}</details>
      <div className="flex flex-wrap gap-2">
        {restaurant?.meituanUrl && <a href={restaurant.meituanUrl} target="_blank" rel="noopener noreferrer" className={buttonClass}>供应商提供的美团店铺链接<ArrowUpRight size={14} /></a>}
        {item.dish.sourceUrl && <a href={item.dish.sourceUrl} target="_blank" rel="noopener noreferrer" className={buttonClass}>查看来源<ArrowUpRight size={14} /></a>}
        <button className={buttonClass} onClick={() => copy(`${item.restaurantName} ${item.dish.name}`)}><Clipboard size={14} />复制店名菜名</button>
        <button disabled={loading} className={buttonClass} onClick={() => openRecord([item])}>吃过了，核对记餐</button>
        <button disabled={loading} className={buttonClass} onClick={() => { setEnrichDish(item); setEnrichIngredients(item.dish.ingredients.join('，')); setEnrichComplete(item.dish.ingredientsComplete); setReferenceQuery(''); setReferenceOptions([]); setReferenceName(''); setReferenceWeight(item.dish.weightG?.toString() ?? ''); }}>核对配料 / 填参考值</button>
        <button disabled={loading} className={buttonClass} onClick={() => giveFeedback(item, { preference: f?.preference === 'like' ? null : 'like' })}>{f?.preference === 'like' ? '取消喜欢' : '喜欢'}</button>
        <button disabled={loading} className={buttonClass} onClick={() => giveFeedback(item, { preference: f?.preference === 'dislike' ? null : 'dislike' })}>{f?.preference === 'dislike' ? '取消不合口味' : '不合口味'}</button>
        <button disabled={loading} className={buttonClass} onClick={() => giveFeedback(item, { unavailable: true })}>菜单已失效</button>
        <button disabled={loading} className={buttonClass} onClick={() => openDetailedFeedback({ kind: 'dish', key: item.key, name: item.dish.name, restaurantId: item.restaurantId })}>评价这道菜</button>
        <button disabled={loading} className={buttonClass} onClick={() => openDetailedFeedback({ kind: 'restaurant', key: `restaurant:${item.restaurantId}`, name: item.restaurantName, restaurantId: item.restaurantId })}>评价餐厅</button>
      </div>
    </article>;
  }
  function dialog(title: string, close: () => void, children: React.ReactNode) {
    return <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-3" onClick={e => { if (e.target === e.currentTarget && !loading) close(); }}><section role="dialog" aria-modal="true" aria-label={title} className="max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-white p-5 shadow-xl sm:p-7"><div className="mb-5 flex items-center justify-between gap-3"><h2 className="text-xl font-semibold">{title}</h2><button disabled={loading} aria-label="关闭" onClick={close} className={buttonClass}><X size={18} /></button></div>{error && <p role="alert" className="mb-4 rounded-xl bg-[#fff0df] p-3 text-sm">{error}</p>}{message && <p role="status" className="mb-4 rounded-xl bg-[#eef7ef] p-3 text-sm">{message}</p>}{children}</section></div>;
  }
  return <main className="page-shell min-h-screen px-4 py-8 sm:py-12"><div className="mx-auto max-w-4xl space-y-6">
    <header className="flex flex-wrap items-start justify-between gap-4"><div><p className="text-xs tracking-widest text-[#a58f7b]">SHANDAI · NEARBY MEALS</p><h1 className="mt-2 text-3xl font-semibold">附近选餐，让这一餐更合适</h1><p className="mt-3 text-xs leading-6 text-[#8a7f7a]">先按个人档案中的疾病类型、本餐碳水/钠剩余额度及近7天记录排序。每道菜优先匹配膳待标准菜库；未命中时按菜类、常见整份重量及煎炸、重酱、甜酱等线索生成四项保守估算。地图特色菜不等于当前菜单。</p></div><div className="flex gap-2"><Link href="/eat" className={buttonClass}>← 返回找吃的</Link><Link href={`/daily?date=${date}`} className={buttonClass}>饮食日记</Link></div></header>
    <section className="surface-card space-y-4 p-5 sm:p-6">
      <div className="grid gap-3 sm:grid-cols-2"><label className="text-sm">选餐日期<input disabled={loading} type="date" value={date} onChange={e => { if (validDate(e.target.value)) setDate(e.target.value); }} className={`${inputClass} mt-2`} /></label><label className="text-sm">用餐时段<select disabled={loading} value={time} onChange={e => setTime(e.target.value as MealTime)} className={`${inputClass} mt-2`}>{MEAL_TIMES.map(t => <option key={t} value={t}>{MEAL_TIME_LABELS[t]}</option>)}</select></label></div>
      <div className="flex flex-wrap gap-2"><button disabled={loading || locating} onClick={locate} className={buttonClass}><MapPin size={16} />{locating ? '正在定位…' : location ? '重新定位' : '使用当前位置'}</button><button disabled={loading} onClick={() => setSettingsOpen(true)} className={buttonClass}><SlidersHorizontal size={16} />选餐要求</button><button disabled={loading} onClick={() => openImport()} className={buttonClass}><Upload size={16} />添加真实菜单</button><button disabled={loading} onClick={bootstrap} className={buttonClass}><RefreshCw size={16} />我的菜单</button></div>
      <label className="block text-sm">搜索位置（可选，包含城市）<input className={`${inputClass} mt-2`} disabled={loading} value={address} placeholder={location ? `已定位：${location.latitude.toFixed(3)}, ${location.longitude.toFixed(3)}` : '例如：上海市闵行区申长路799号'} onChange={e => { setAddress(e.target.value); setLocation(null); }} /></label>
      <form className="flex gap-2" onSubmit={e => { e.preventDefault(); void search(); }}><input aria-label="搜索餐厅或已获取菜品" className={inputClass} value={query} maxLength={80} onChange={e => setQuery(e.target.value)} placeholder="搜索餐厅或已获取菜品，如鸡肉、西兰花" /><button disabled={loading || locating} type="submit" className={`${buttonClass} shrink-0 bg-[#b9dfc1]`}><Search size={16} />{loading ? '处理中…' : '搜索'}</button></form>
      <p className="text-xs leading-6 text-[#8a7f7a]">地图地点：{capabilities.nearby ? '已配置' : '未配置'} · 授权菜单源：{capabilities.provider ? '已配置，需实际请求验证' : '未连接'}。无菜单供应商时，地图若提供特色菜标签会作为线索展示，不代表实时在售或外卖菜单。</p>
      {result?.budget ? <BudgetSummary budget={result.budget} /> : <p className="text-sm text-[#9a775c]">{result?.budgetMessage || '加载档案后显示本餐额度。'}{result?.budgetMessage && ' 仍可按偏好参考选餐，但不能宣称符合精确额度。'}</p>}
      {result?.insights && <section aria-label="近期饮食趋势" className="border-t border-[#e8e3dc] pt-4"><h2 className="text-sm font-semibold">近7天饮食轨迹 · 用于调整本餐排序</h2><div className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">{[['含糖线索', result.insights.riskCounts.sugary], ['高钠风险线索', result.insights.riskCounts.salty], ['精制主食线索', result.insights.riskCounts.refined], ['蔬菜线索', result.insights.roleCounts.vegetable]].map(([label, count]) => <div key={label} className="rounded-lg bg-[#f5f7f4] px-3 py-2">{label}<strong className="ml-2">{count}</strong></div>)}</div>{result.insights.messages.length > 0 && <ul className="mt-3 space-y-1 text-xs leading-5 text-[#766b65]">{result.insights.messages.map(message => <li key={message}>{message}</li>)}</ul>}<p className="mt-2 text-[11px] leading-5 text-[#8a7f7a]">仅依据饮食记录中的菜名线索统计，不等于营养分析；未识别不代表实际未摄入。</p></section>}
    </section>
    {error && <div role="alert" className="rounded-2xl bg-[#ffe1e8] p-4 text-sm leading-6">{error}<button className="ml-3 underline" disabled={loading} onClick={bootstrap}>重试</button></div>}
    {message && <p role="status" className="rounded-2xl bg-[#eef7ef] p-4 text-sm leading-6">{message}</p>}
    {result?.notices?.map(n => <p key={n} className="text-sm leading-6 text-[#8a7f7a]">{n}</p>)}
    <nav aria-label="选餐结果类型" className="flex flex-wrap gap-2">{([['dishes', '为我推荐'], ['plans', '同店搭配'], ['restaurants', '餐厅 / 我的菜单'], ['favorites', '收藏']] as const).map(([key, label]) => <button disabled={loading} key={key} aria-pressed={tab === key} className={`${buttonClass} ${tab === key ? 'bg-[#b9dfc1]' : 'bg-white'}`} onClick={() => setTab(key)}>{label}</button>)}</nav>
    <p className="text-xs text-[#8a7f7a]">{ranked.length} 道候选 · {result?.excluded ?? 0} 道因额度、金额、要求或反馈被排除。收藏仍遵守当前筛选条件。</p>
    {(tab === 'dishes' && pareto.length > 1) && <section className="border-y border-[#e8e3dc] py-4"><div className="flex items-baseline justify-between gap-3"><h2 className="text-sm font-semibold">多目标候选 · 不同权衡方案</h2><span className="text-xs text-[#8a7f7a]">非支配解，不代表医学优劣</span></div><div className="mt-3 grid gap-2 sm:grid-cols-2">{pareto.map(item => <button key={item.key} onClick={() => document.getElementById(`dish-${encodeURIComponent(item.key)}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })} className="flex min-w-0 items-center justify-between gap-3 border-l-2 border-[#7eaa86] bg-white px-3 py-2 text-left"><span className="min-w-0"><span className="block truncate text-sm font-medium">{item.dish.name}</span><span className="text-xs text-[#8a7f7a]">{({health_priority:'健康风险优先',structure_balance:'结构补足',preference_match:'口味偏好',evidence_priority:'营养证据优先',convenience:'便利优先'} as const)[item.recommendationType]}</span></span><span className="shrink-0 text-xs">证据 {item.confidence}%</span></button>)}</div></section>}
    {(tab === 'dishes' || tab === 'favorites') && <div className="space-y-4">{visible.map(dishCard)}{visible.length === 0 && <div className="surface-card p-8 text-center"><UtensilsCrossed className="mx-auto mb-4 text-[#8a7f7a]" /><h2 className="font-semibold">暂时没有可展示的菜品线索</h2><p className="mt-2 text-sm leading-6 text-[#8a7f7a]">附近餐厅已搜索，但地图未提供特色菜标签。可以查看“餐厅 / 我的菜单”里的门店地点，或在获得授权的菜单源接入后自动获取实时菜单。系统不会编造菜品、价格或营养。</p><button disabled={loading} className={`${buttonClass} mt-4`} onClick={() => openImport()}>添加菜单</button></div>}</div>}
    {tab === 'plans' && <section className="space-y-4">{result?.plans.map(plan => <article key={plan.key} className="surface-card space-y-3 p-5"><h2 className="text-lg font-semibold">{plan.restaurantName} · 同店搭配</h2><p className="text-sm">{plan.items.map(i => i.dish.name).join(' ＋ ')}</p><p className="text-sm">已知商品价：{plan.price === null ? '不完整' : `¥${plan.price}`} · {STATUS_LABEL[plan.status]}</p><p className="text-sm">碳水 {amount(plan.nutrition.carbs_g, 'g')} · 钠 {amount(plan.nutrition.sodium_mg, 'mg')}</p><p className="text-xs leading-6">依据已确认配料组成搭配，不等于份量或营养均衡已经验证。仅在每店前24个候选内搜索。</p><details className="text-xs leading-6"><summary>待确认信息</summary>{plan.warnings.map(w => <p key={w}>{w}</p>)}</details><button disabled={loading} className={buttonClass} onClick={() => openRecord(plan.items)}>实际吃过，核对整餐</button></article>)}{!result?.plans.length && <div className="surface-card p-6 text-sm leading-7">没有足够的已确认配料来组成同店搭配。仍可查看单品建议；添加菜单时可填写实际配料并确认完整性。不会仅凭菜名凑出“营养达标套餐”。</div>}</section>}
    {tab === 'restaurants' && <section className="space-y-4">{restaurants.map(r => <article className="surface-card space-y-3 p-5" key={r.id}><h2 className="text-lg font-semibold">{r.name}</h2><p className="text-sm text-[#8a7f7a]">{r.address || '地址未提供'} · {r.distanceM === null ? '距离未知' : `${r.distanceM}米直线距离`}</p><p className="text-xs">{r.source} · 已获取 {r.dishes.length} 道菜 · 配送范围{r.deliveryKnown === true ? '由供应商返回，请结算前核对' : '未确认'}</p><div className="flex flex-wrap gap-2">{r.mapUrl && <a className={buttonClass} href={r.mapUrl} target="_blank" rel="noopener noreferrer">地图详情</a>}{r.meituanUrl && <a className={buttonClass} href={r.meituanUrl} target="_blank" rel="noopener noreferrer">供应商店铺链接</a>}<button className={buttonClass} onClick={() => copy(r.name)}>复制店名</button><button disabled={loading} className={buttonClass} onClick={() => openDetailedFeedback({ kind: 'restaurant', key: `restaurant:${r.id}`, name: r.name, restaurantId: r.id })}>评价这家餐厅</button>{!menus.some(m => m.id === r.id) && <button disabled={loading} className={buttonClass} onClick={() => openImport(r)}>核对并保存菜单</button>}{menus.some(m => m.id === r.id) && <button disabled={loading} className={buttonClass} onClick={() => { if (window.confirm(`删除「${r.name}」的保存菜单？已记录饮食不受影响。`)) void run(async () => { await api({ action: 'deleteMenu', id: r.id }); await bootstrap(); }); }}>删除菜单</button>}</div></article>)}{!restaurants.length && <p className="surface-card p-6 text-sm">还没有餐厅结果。配置地图服务后可以搜索附近餐厅，也可以添加当前看到的真实菜单。</p>}</section>}
    {feedback.some(f => f.preference || f.unavailable) && <details className="surface-card p-5 text-sm"><summary className="cursor-pointer font-medium">管理已保存的反馈与屏蔽</summary><div className="mt-3 space-y-3">{feedback.filter(f => f.preference || f.unavailable).map(f => <div key={f.dish_key} className="flex items-center justify-between gap-3"><span>{f.food_name} · {f.unavailable ? '菜单失效' : f.preference === 'dislike' ? '不合口味' : '喜欢'}</span><button disabled={loading} className={buttonClass} onClick={() => run(async () => { await api({ action: 'feedback', key: f.dish_key, foodName: f.food_name, restaurantId: f.restaurant_id, preference: null, unavailable: false }); await bootstrap(); })}>重置</button></div>)}</div></details>}
    <p className="text-xs leading-6 text-[#8a7f7a]">膳待提供日常选餐参考，不预测血糖、不调整用药。过敏、特殊饮食需向商家确认交叉接触；推荐无法保证无过敏原。</p>
    {settingsOpen && dialog('选餐要求', () => setSettingsOpen(false), <div className="space-y-4"><div className="grid gap-4 sm:grid-cols-2"><label className="text-sm">商品金额预算（元，可留空）<input className={`${inputClass} mt-2`} type="number" min="1" max="10000" value={preferences.budget ?? ''} onChange={e => setPreferences(p => ({ ...p, budget: e.target.value ? Number(e.target.value) : null }))} /></label><label className="text-sm">附近搜索半径<select className={`${inputClass} mt-2`} value={preferences.radiusM} onChange={e => setPreferences(p => ({ ...p, radiusM: Number(e.target.value) }))}>{[500, 1000, 2000, 3000, 5000, 10000].map(n => <option key={n} value={n}>{n / 1000}公里</option>)}</select></label></div><label className="block text-sm">不想吃的食材或菜名（逗号分隔）<input className={`${inputClass} mt-2`} value={preferences.dislikes.join('，')} onChange={e => setPreferences(p => ({ ...p, dislikes: splitList(e.target.value) }))} placeholder="例如：香菜，肥肉" /></label><label className="block text-sm">需避免的过敏原（逗号分隔）<input className={`${inputClass} mt-2`} value={preferences.allergens.join('，')} onChange={e => setPreferences(p => ({ ...p, allergens: splitList(e.target.value) }))} placeholder="花生，牛奶，鸡蛋，大豆，小麦，虾蟹，鱼，芝麻" /></label><p className="text-xs leading-6">设置过敏原后将排除配料不完整的菜；未命中关键词也不能保证无交叉接触。</p>{([['vegetarian', '严格素食：仅保留配料已确认且未发现荤食线索的菜'], ['strictNutrition', '严格标注模式：只显示商家每份营养标注且比较未超额度的菜'], ['hypoMeds', '我使用易致低血糖的药物：营养未知时额外提示，沿用既定进餐与用药安排']] as const).map(([key, label]) => <label key={key} className="flex items-start gap-3 text-sm leading-6"><input className="mt-1" type="checkbox" checked={preferences[key]} onChange={e => setPreferences(p => ({ ...p, [key]: e.target.checked }))} />{label}</label>)}<button disabled={loading} className={`${buttonClass} w-full bg-[#b9dfc1]`} onClick={saveSettings}>保存并重新排序</button><Link href="/profile" className="block text-center text-sm underline">修改每日碳水、钠参考值</Link><Link href="/preferences" className="block text-center text-sm underline">修改口味与常吃菜</Link></div>)}
    {importOpen && dialog('添加你当前看到的真实菜单', () => setImportOpen(false), <div className="space-y-4"><p className="text-sm leading-6 text-[#8a7f7a]">可粘贴外卖页面文字，或识别菜单图片后核对。仅保存到你的账号，不上传图片文件，不代表实时完整菜单。</p><label className="block text-sm">门店名称<input className={`${inputClass} mt-2`} maxLength={120} value={importName} onChange={e => setImportName(e.target.value)} /></label><label className="block text-sm">分店地址（选填）<input className={`${inputClass} mt-2`} maxLength={300} value={importAddress} onChange={e => setImportAddress(e.target.value)} /></label><label className="block text-sm">来源分享链接（HTTPS，选填）<input className={`${inputClass} mt-2`} type="url" value={importUrl} onChange={e => setImportUrl(e.target.value)} /></label><input ref={imageInput} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={e => void recognize(e.target.files?.[0])} /><button disabled={loading || !capabilities.menuRecognition} className={buttonClass} onClick={() => imageInput.current?.click()}><Upload size={16} />{capabilities.menuRecognition ? '识别菜单截图（需核对）' : '图片识别尚未配置，可粘贴文字'}</button><label className="block text-sm">菜单文字（每行一道，最多80道）<textarea className={`${inputClass} mt-2 min-h-56 font-mono`} maxLength={20000} value={menuText} onChange={e => setMenuText(e.target.value)} placeholder={'菜名和规格 | 价格 | 描述\n鸡肉饭小份 | 28 | 配米饭、鸡肉、西兰花\n清炒时蔬 | 15 | 当季蔬菜'} /></label><label className="flex items-start gap-3 text-sm leading-6"><input type="checkbox" className="mt-1" checked={ingredientsConfirmed} onChange={e => setIngredientsConfirmed(e.target.checked)} />第3列已逐项写全并核对实际配料（含酱料），允许用于组成搭配。没有完整配料时请勿勾选。</label><p className="text-xs leading-6">菜名和已确认配料会用于生成保守的标准份营养估算；截图识别结果仍要逐项核对，销量、点赞数不能作为价格。填写完整配料可提高菜类判断，但不能证明过敏安全。</p><button disabled={loading || !importName.trim() || !menuText.trim()} className={`${buttonClass} w-full bg-[#b9dfc1]`} onClick={saveImport}>{loading ? '处理中…' : '已核对，保存菜单并推荐'}</button></div>)}
{enrichDish && dialog(`核对「${enrichDish.dish.name}」的配料与营养`, () => setEnrichDish(null), <div className="space-y-4"><p className="text-sm leading-6">参考营养仅可精确匹配膳待菜库中的唯一同名食品，并按你提供的每份克重换算。实际餐厅配方、含盐、重量均可能不同；严格额度模式只接受商家当前规格标注。</p><label className="block text-sm">实际配料（逗号分隔，包含酱料/调味料）<textarea className={`${inputClass} mt-2 min-h-24`} value={enrichIngredients} onChange={e => setEnrichIngredients(e.target.value)} /></label><label className="flex gap-3 text-sm"><input type="checkbox" checked={enrichComplete} onChange={e => setEnrichComplete(e.target.checked)} />我已逐项核对这是完整配料（非商家认证，不用于过敏安全承诺）</label><form className="flex gap-2" onSubmit={e => { e.preventDefault(); void findReference(); }}><input className={inputClass} maxLength={120} value={referenceQuery} onChange={e => setReferenceQuery(e.target.value)} placeholder="精确搜索菜库同名参考菜" /><button className={buttonClass} type="submit" disabled={loading || !referenceQuery.trim()}>查找</button></form>{referenceOptions.map(option => <button key={option.name} className={`${buttonClass} w-full`} onClick={() => setReferenceName(option.name)} aria-pressed={referenceName === option.name}>{option.name} · 基准 {option.baseWeight ?? '未知'}g{referenceName === option.name ? ' · 已选择' : ''}</button>)}{referenceName && <label className="block text-sm">商家一份实际可食重量（克）<input className={`${inputClass} mt-2`} type="number" min="1" max="10000" value={referenceWeight} onChange={e => setReferenceWeight(e.target.value)} /></label>}<button disabled={loading || enrichComplete && !splitList(enrichIngredients).length || !!referenceName && (!Number(referenceWeight) || Number(referenceWeight) > 10000)} className={`${buttonClass} w-full bg-[#b9dfc1]`} onClick={saveEnrichment}>保存我核对的信息</button></div>)}
    {feedbackTarget && dialog(`评价${feedbackTarget.kind === 'dish' ? '菜品' : '餐厅'}「${feedbackTarget.name}」`, () => setFeedbackTarget(null), <div className="space-y-5"><p className="text-sm leading-6 text-[#766b65]">1 分表示很不满意，5 分表示很满意。评价只用于优化你自己的后续推荐，不会改变疾病营养额度。</p>{feedbackTarget.kind === 'dish' ? <>{rating('味道是否合口', feedbackForm.taste, feedbackForm.taste, n => setFeedbackForm(f => ({ ...f, taste: n })))}{rating('分量是否合适', feedbackForm.portion, feedbackForm.portion, n => setFeedbackForm(f => ({ ...f, portion: n })))}{rating('价格是否值得', feedbackForm.value, feedbackForm.value, n => setFeedbackForm(f => ({ ...f, value: n })))}{rating('是否符合推荐预期', feedbackForm.health, feedbackForm.health, n => setFeedbackForm(f => ({ ...f, health: n })))}</> : <>{rating('价格是否值得', feedbackForm.value, feedbackForm.value, n => setFeedbackForm(f => ({ ...f, value: n })))}{rating('配送与服务体验', feedbackForm.delivery, feedbackForm.delivery, n => setFeedbackForm(f => ({ ...f, delivery: n })))}</>}<label className="flex items-center gap-3 text-sm"><input type="checkbox" checked={feedbackForm.wouldOrder} onChange={e => setFeedbackForm(f => ({ ...f, wouldOrder: e.target.checked }))} />下次还愿意选择</label><label className="block text-sm">补充说明（可选）<textarea maxLength={500} value={feedbackForm.comment} onChange={e => setFeedbackForm(f => ({ ...f, comment: e.target.value }))} className={`${inputClass} mt-2 min-h-20`} placeholder="例如：偏咸、分量少、配送慢、这道菜很合口味" /></label><button disabled={loading} onClick={submitDetailedFeedback} className={`${buttonClass} w-full bg-[#b9dfc1]`}>保存评价并用于下次推荐</button></div>)}
    {selected && dialog('确认实际食用后记餐', () => setSelected(null), <div className="space-y-4"><p className="font-medium">{selected.restaurant.name}</p><p className="text-sm">{selected.items.map(i => i.dish.name).join(' ＋ ')}</p><p className="rounded-xl bg-[#fff0df] p-3 text-sm leading-6">按每道商家出售的一份记录。若没有商家标注，将按当前显示的估算值和实际食用比例记录，并保留“估算”来源；不会伪装成精确营养。</p><label className="block text-sm">实际用餐日期<input className={`${inputClass} mt-2`} type="date" max={localDate()} value={recordDate} onChange={e => setRecordDate(e.target.value)} /></label><label className="block text-sm">用餐时段<select className={`${inputClass} mt-2`} value={recordTime} onChange={e => setRecordTime(e.target.value as MealTime)}>{MEAL_TIMES.map(t => <option key={t} value={t}>{MEAL_TIME_LABELS[t]}</option>)}</select></label><label className="block text-sm">每道菜实际吃下的比例<select value={fraction} className={`${inputClass} mt-2`} onChange={e => setFraction(Number(e.target.value))}>{[0.25, 0.5, 0.75, 1].map(n => <option key={n} value={n}>{n * 100}%</option>)}</select></label><p className="text-xs leading-6">多道菜食用比例不一致时，请取消后逐道记录。估算重量是标准份假设，可通过“核对配料 / 填参考值”改用已知重量。</p><label className="flex items-center gap-3 text-sm"><input type="checkbox" checked={recordConfirmed} onChange={e => setRecordConfirmed(e.target.checked)} />我确认已经吃过，以上是实际食用情况</label><button disabled={loading || !recordConfirmed} className={`${buttonClass} w-full bg-[#b9dfc1]`} onClick={recordMeal}>确认记入原有饮食日记</button></div>)}
  </div></main>;
}
export default function TakeoutPage() { return <Suspense fallback={<main className="p-8 text-center">正在加载选餐…</main>}><TakeoutContent /></Suspense>; }
