"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import { inferTaste, nextTastePair, saltTrainingInsight, flavorStrategyAdvice, type FoodTraining, type TasteTrial, type TasteSide, type Confidence, type FlavorStrategy } from '@/lib/taste-training';

const pct = (n: number) => `${Math.round(n * 100)}%`;
const LOCAL_KEY_PREFIX = 'shandai:taste-training:v2:';

function buildLocalFoods(names: string[], trials: TasteTrial[]): FoodTraining[] {
  const grouped = new Map<string, TasteTrial[]>();
  for (const trial of trials) grouped.set(trial.dish_name, [...(grouped.get(trial.dish_name) ?? []), trial]);
  return [...new Set([...names, ...grouped.keys()])].map(name => {
    const history = grouped.get(name) ?? [];
    const baselineSaltG = history.at(-1)?.baseline_salt_g ?? 5;
    const latest = history.at(-1)?.created_at;
    const nextEligibleAt = latest ? new Date(new Date(latest).getTime() + 7 * 86400000).toISOString() : null;
    return { name, baselineSaltG, nextEligibleAt, trainingDue: !nextEligibleAt || Date.now() >= new Date(nextEligibleAt).getTime(), ...nextTastePair(history, baselineSaltG), history };
  });
}

export default function TasteTrainingPage() {
  const router = useRouter();
  const submitting = useRef(false);
  const [phase, setPhase] = useState<'prepare' | 'taste'>('prepare');
  const [available, setAvailable] = useState(false);
  const [setupRequired, setSetupRequired] = useState(false);
  const [storageMode, setStorageMode] = useState<'cloud' | 'local'>('cloud');
  const [localKey, setLocalKey] = useState('');
  const [lastResult, setLastResult] = useState('');
  const [foods, setFoods] = useState<FoodTraining[]>([]);
  const [selected, setSelected] = useState('');
  const [custom, setCustom] = useState('');
  const [baseline, setBaseline] = useState('5');
  const [choice, setChoice] = useState<TasteSide | ''>('');
  const [confidence, setConfidence] = useState<Confidence>('medium');
  const [differenceDetected, setDifferenceDetected] = useState<boolean | null>(null);
  const [flavorStrategy, setFlavorStrategy] = useState<FlavorStrategy>('aromatics');
  const [preparedTrial, setPreparedTrial] = useState<ReturnType<typeof nextTastePair> | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [disease, setDisease] = useState('none');

  const activeName = selected || custom.trim();
  const current = foods.find(f => f.name === activeName);
  const validBaseline = Number.isFinite(Number(baseline)) && Number(baseline) >= 0.1 && Number(baseline) <= 30;
  const isTrainingDue = current?.trainingDue ?? true;
  const trial = activeName && validBaseline ? nextTastePair(current?.history ?? [], Number(baseline)) : null;
  const summary = inferTaste(current?.history ?? []);

  const load = useCallback(async (preferredName?: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { router.replace('/login'); return; }
      const res = await fetch('/api/taste-training', { headers: { Authorization: `Bearer ${session.access_token}` }, cache: 'no-store', signal: AbortSignal.timeout(15000) });
      const data = await res.json();
      if (res.status === 401) { router.replace('/login'); return; }
      if (!res.ok) { setAvailable(false); setSetupRequired(data.code === 'TASTE_TRAINING_SCHEMA_MISSING'); setMessage(data.error || '训练数据加载失败，请重试。'); return; }
      const key = `${LOCAL_KEY_PREFIX}${session.user.id}`;
      setLocalKey(key);
      if (data.schemaReady === false) {
        let localTrials: TasteTrial[] = [];
        try { const stored: unknown = JSON.parse(localStorage.getItem(key) ?? '[]'); if (Array.isArray(stored)) localTrials = stored as TasteTrial[]; } catch { /* ignore invalid local history */ }
        const nextFoods = buildLocalFoods(Array.isArray(data.favoriteFoods) ? data.favoriteFoods : [], localTrials);
        setFoods(nextFoods); setDisease(data.disease ?? 'none'); setAvailable(true); setSetupRequired(true); setStorageMode('local'); setMessage('');
        const next = nextFoods.find(f => f.name === preferredName) ?? (!preferredName ? nextFoods[0] : undefined);
        if (next) { setSelected(next.name); setBaseline(String(next.baselineSaltG)); }
        return;
      }
      setSetupRequired(false); setStorageMode('cloud');
      const nextFoods: FoodTraining[] = data.foods ?? [];
      setFoods(nextFoods); setDisease(data.disease ?? 'none'); setAvailable(true);
      const next = nextFoods.find(f => f.name === preferredName) ?? (!preferredName ? nextFoods[0] : undefined);
      if (next) { setSelected(next.name); setBaseline(String(next.baselineSaltG)); }
    } catch { setAvailable(false); setMessage('网络暂时无法连接，点击重新加载后继续。'); }
    finally { setLoading(false); }
  }, [router]);
  useEffect(() => { void Promise.resolve().then(() => load()); }, [load]);

  const selectedTrial = preparedTrial ?? trial;

  async function submit() {
    if (submitting.current) return;
    if (!available || phase !== 'taste' || activeName.length > 120 || !activeName || !selectedTrial || !choice || differenceDetected === null) { setMessage('请先选择一道菜，并完成盲测选择。'); return; }
    submitting.current = true;
    setSaving(true); setMessage('');
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { router.replace('/login'); return; }
      if (storageMode === 'local') {
        const row: TasteTrial = { dish_name: activeName, baseline_salt_g: Number(baseline), left_ratio: selectedTrial.leftRatio, right_ratio: selectedTrial.rightRatio, chosen_side: choice, confidence, difference_detected: differenceDetected, flavor_strategy: flavorStrategy, created_at: new Date().toISOString() };
        let rows: TasteTrial[] = [];
        try { const stored: unknown = JSON.parse(localStorage.getItem(localKey) ?? '[]'); if (Array.isArray(stored)) rows = stored as TasteTrial[]; } catch { /* replace invalid local history */ }
        localStorage.setItem(localKey, JSON.stringify([...rows, row].slice(-1000)));
      } else {
        const res = await fetch('/api/taste-training', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ dishName: activeName, baselineSaltG: Number(baseline), leftRatio: selectedTrial.leftRatio, rightRatio: selectedTrial.rightRatio, chosenSide: choice, confidence, differenceDetected, flavorStrategy }) });
        const data = await res.json();
        if (!res.ok) { setMessage(data.error || '保存失败。'); return; }
      }
      setLastResult(`${activeName}：A 为平时用盐的 ${pct(selectedTrial.leftRatio)}，B 为 ${pct(selectedTrial.rightRatio)}。本轮选择：${choice === 'left' ? '更喜欢 A' : choice === 'right' ? '更喜欢 B' : choice === 'same' ? '两份差不多' : '无法判断'}。`);
      setChoice(''); setDifferenceDetected(null); setPreparedTrial(null); setPhase('prepare'); setConfidence('medium');
      setMessage(storageMode === 'local' ? '本轮已保存到当前浏览器。' : '本轮已保存。建议在下一次做这道菜时继续训练。');
      await load(activeName);
    } catch { setMessage('网络错误，请稍后重试。'); } finally { submitting.current = false; setSaving(false); }
  }

  if (loading) return <div className="min-h-screen flex items-center justify-center text-gray-500">加载味觉训练器...</div>;

  return <main className="page-shell min-h-screen px-4 py-8 sm:px-6 sm:py-12">
    <div className="mx-auto w-full max-w-3xl space-y-6">
      <header className="flex items-start justify-between gap-4 px-1">
        <div><p className="mb-2 text-sm font-medium tracking-wide text-[#a58f7b]">SHANDAI · PALATE LAB</p><h1 className="text-3xl font-semibold tracking-tight text-[#4b3f3a]">味觉重塑训练器</h1><p className="mt-3 max-w-xl text-sm leading-6 text-[#8a7f7a]">不是让你突然吃得很淡，而是用接近的双样盲测，逐步找到你能接受的减盐边界。</p></div>
        <Link href="/family" className="rounded-full bg-white px-4 py-2 text-sm text-[#a58f7b] shadow-sm">← 返回厨房工具</Link>
      </header>

      {setupRequired && <div role="status" className="rounded-2xl border border-[#ffd3a6] bg-[#fff0df] p-4 text-sm leading-6 text-[#7d644f]"><p className="font-semibold">当前使用本机训练记录</p><p className="mt-1">训练可以正常完成，结果会保存在这个浏览器并用于计算减盐曲线，但不会同步到其他设备。具备 Supabase 管理权限后执行 <code className="rounded bg-white/70 px-1.5 py-0.5 font-mono text-xs">sql/taste_training.sql</code> 即可启用云同步。</p><button type="button" onClick={() => void load(activeName || undefined)} className="mt-2 rounded-full bg-white px-4 py-2 text-sm font-semibold">检测云端数据库</button></div>}
      {message && !setupRequired && <div role="status" className="surface-card p-4 text-sm text-[#766b65]">{message}{!available && <button type="button" onClick={() => void load(activeName || undefined)} className="ml-3 underline">重新加载</button>}</div>}
      {lastResult && <p className="rounded-2xl bg-[#eef7ef] p-4 text-sm leading-6 text-[#67866d]">上一轮结果：{lastResult}</p>}
      <section className="surface-card overflow-hidden p-5 sm:p-7">
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-2xl bg-[#eef7ef] p-4"><p className="text-xs text-[#67866d]">训练方式</p><p className="mt-2 font-semibold">渐进减盐比较</p><p className="mt-1 text-xs leading-5 text-[#78927d]">每周比较一次；连续两次通过才下调一档</p></div>
          <div className="rounded-2xl bg-[#fff0df] p-4"><p className="text-xs text-[#9a775c]">当前菜品</p><p className="mt-2 font-semibold">{current ? `${current.trials} 次比较` : '准备第一轮'}</p><p className="mt-1 text-xs leading-5 text-[#9a775c]">每轮只改变一点盐度</p></div>
          <div className="rounded-2xl bg-[#eef2f7] p-4"><p className="text-xs text-[#6f8e9f]">训练目标</p><p className="mt-2 font-semibold">{disease === 'hypertension' || disease === 'both' ? '低钠适应' : '味觉适应'}</p><p className="mt-1 text-xs leading-5 text-[#6f8e9f]">不改变原有饮食记录</p></div>
        </div>
        <div className="mt-6 rounded-2xl border border-[#e8e3dc] bg-[#fffaf6] p-4 text-sm leading-6 text-[#6d5543]">{saltTrainingInsight(summary, disease)}{trial && <p className="mt-2">当前档位：平时盐量的 {pct(trial.stageRatio)} · 本档通过 {trial.stageSuccesses}/{trial.stageRequired} 次</p>}</div>
      </section>

      <fieldset disabled={saving || phase === 'taste'} className="surface-card p-5 sm:p-7">
        <h2 className="text-lg font-semibold text-[#4b3f3a]">1. 选择要训练的常吃菜</h2>
        <p className="mt-1 text-xs leading-5 text-[#8a7f7a]">系统优先使用口味档案中的常吃菜；也可以输入一道家常菜。</p>
        <div className="mt-4 flex flex-wrap gap-2">{foods.map(food => <button type="button" key={food.name} onClick={() => { setSelected(food.name); setCustom(''); setBaseline(String(food.baselineSaltG)); setChoice(''); setDifferenceDetected(null); setPreparedTrial(null); }} className={`rounded-full border px-4 py-2 text-sm ${selected === food.name ? 'border-[#b9dfc1] bg-[#ddefe0] font-semibold' : 'border-[#e5ddd8] bg-white text-[#766b65]'}`}>{food.name}</button>)}</div>
        <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_150px]"><input className="form-field rounded-xl border p-3" value={custom} onChange={e => { setCustom(e.target.value); setSelected(''); setChoice(''); setDifferenceDetected(null); setPreparedTrial(null); }} aria-label="自定义训练菜名" maxLength={120} placeholder="输入其他菜名，例如：番茄炒蛋" /><label className="text-xs text-[#766b65]">平时一锅用盐（克）<input className="form-field mt-1 w-full rounded-xl border p-3" type="number" min="0.1" max="30" step="0.1" value={baseline} onChange={e => setBaseline(e.target.value)} /></label></div>
        {!validBaseline && <p role="alert" className="mt-3 text-sm text-red-700">请输入 0.1 至 30 克的平时用盐量。</p>}
        <p className="mt-3 text-xs leading-6 text-[#8a7f7a]">基准指固定食材份量的一锅菜；两份样本食材份量必须相同。若各做半锅，配方盐量也各减半。酱油、蚝油等其他含钠调料保持相同。</p>
      </fieldset>

      {trial && selectedTrial && <section className="surface-card p-5 sm:p-7">
        <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-lg font-semibold text-[#4b3f3a]">2. 做一次双样盲测</h2><p className="mt-1 text-xs leading-5 text-[#8a7f7a]">按相同食材份量准备两份。请家人按配方制作；自行制作时属于口味比较，不能完全消除预期影响。开始品尝后隐藏配方。</p></div><span className="rounded-full bg-[#fff0df] px-3 py-1.5 text-xs text-[#9a775c]">第 {(current?.trials ?? 0) + 1} 轮</span></div>
        <div className="mt-5 grid gap-3 sm:grid-cols-2"><div className="rounded-2xl border-2 border-[#ffd3a6] bg-[#fffaf6] p-5"><p className="text-xs text-[#9a775c]">样本 A</p><p className="mt-3 text-3xl font-semibold text-[#4b3f3a]">A</p>{phase === 'prepare' && <p className="mt-3 text-xs text-[#8a7f7a]">约 {selectedTrial.leftSaltG} g 盐 · 平时的 {pct(selectedTrial.leftRatio)}</p>}</div><div className="rounded-2xl border-2 border-[#b9dfc1] bg-[#f7fcf7] p-5"><p className="text-xs text-[#67866d]">样本 B</p><p className="mt-3 text-3xl font-semibold text-[#4b3f3a]">B</p>{phase === 'prepare' && <p className="mt-3 text-xs text-[#8a7f7a]">约 {selectedTrial.rightSaltG} g 盐 · 平时的 {pct(selectedTrial.rightRatio)}</p>}</div></div>
        {phase === 'taste' && <><h3 className="mt-5 text-sm font-semibold text-[#4b3f3a]">品尝后，先选择偏好</h3><div className="mt-3 grid gap-2 sm:grid-cols-2"><button type="button" disabled={saving} onClick={() => setChoice('left')} className={`rounded-xl border p-3 text-sm ${choice === 'left' ? 'border-[#ffd3a6] bg-[#fff0df]' : 'bg-white'}`}>我更喜欢 A</button><button type="button" disabled={saving} onClick={() => setChoice('right')} className={`rounded-xl border p-3 text-sm ${choice === 'right' ? 'border-[#b9dfc1] bg-[#eef7ef]' : 'bg-white'}`}>我更喜欢 B</button><button type="button" disabled={saving} onClick={() => setChoice('same')} className={`rounded-xl border p-3 text-sm ${choice === 'same' ? 'bg-[#eef2f7]' : 'bg-white'}`}>两份偏好差不多</button><button type="button" disabled={saving} onClick={() => setChoice('none')} className={`rounded-xl border p-3 text-sm ${choice === 'none' ? 'bg-[#eef2f7]' : 'bg-white'}`}>两份都不喜欢</button></div></>}
        {phase === 'prepare' && <div className="mt-4 flex flex-wrap gap-3"><button type="button" disabled={!trial || saving} onClick={() => { if (!trial) return; const flip = Math.random() < 0.5; setPreparedTrial({ ...trial, leftRatio: flip ? trial.rightRatio : trial.leftRatio, rightRatio: flip ? trial.leftRatio : trial.rightRatio, leftSaltG: flip ? trial.rightSaltG : trial.leftSaltG, rightSaltG: flip ? trial.leftSaltG : trial.rightSaltG }); }} className="rounded-full border border-[#eee6df] bg-white px-5 py-3 text-sm font-semibold">随机安排 A/B 配方</button><button type="button" disabled={saving || !isTrainingDue || !preparedTrial} onClick={() => { setPhase('taste'); setChoice(''); setDifferenceDetected(null); }} className="rounded-full bg-[#b9dfc1] px-6 py-3 text-sm font-semibold disabled:opacity-50">样本按配方准备好，隐藏盐量开始品尝</button></div>}
        {phase === 'prepare' && <>{current?.nextEligibleAt && !isTrainingDue && <p className="mt-3 text-sm text-[#8a7f7a]">下一轮训练开放时间：{new Date(current.nextEligibleAt).toLocaleDateString('zh-CN')}。每道菜训练间隔至少 7 天。</p>}<p className="mt-3 text-xs leading-5 text-[#8a7f7a]">先随机生成标签并按 A/B 配方准备样本；准备完成后再隐藏盐量。最好由不参与品尝的人制作和编码。</p></>}
        <div className="mt-4 rounded-xl bg-[#eef7ef] p-3 text-sm leading-6 text-[#67866d]">{flavorStrategyAdvice(flavorStrategy)}</div>
    <label className="mt-3 block text-xs text-[#766b65]">本轮风味补偿<select className="form-field ml-2 rounded-xl border p-2" value={flavorStrategy} disabled={phase === 'taste'} onChange={e => setFlavorStrategy(e.target.value as FlavorStrategy)}><option value="aromatics">葱姜蒜提香</option><option value="acid">醋或柠檬提味</option><option value="mushroom">菌菇或番茄增鲜</option><option value="spice">香辛料增层次</option><option value="herbs">香草提香</option></select></label>
    <div className="mt-4 grid gap-2 sm:grid-cols-2"><button type="button" disabled={saving || phase !== 'taste'} onClick={() => setDifferenceDetected(true)} className={`rounded-xl border p-3 text-sm ${differenceDetected === true ? 'bg-[#fff0df]' : 'bg-white'}`}>我能分辨出盐度差异</button><button type="button" disabled={saving || phase !== 'taste'} onClick={() => setDifferenceDetected(false)} className={`rounded-xl border p-3 text-sm ${differenceDetected === false ? 'bg-[#eef7ef]' : 'bg-white'}`}>我分辨不出差异</button></div>
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3"><label className="text-xs text-[#766b65]">这次辨别判断把握<select className="form-field ml-2 rounded-xl border p-2" value={confidence} onChange={e => setConfidence(e.target.value as Confidence)}><option value="low">较低</option><option value="medium">一般</option><option value="high">较高</option></select></label><button type="button" disabled={saving || !choice || differenceDetected === null || phase !== 'taste' || !available} onClick={submit} className="rounded-full bg-[#b9dfc1] px-6 py-3 text-sm font-semibold text-[#4b3f3a] disabled:opacity-50">{saving ? '保存中...' : storageMode === 'local' ? '提交并保存到本机' : '提交并保存这一轮'}</button></div>
        {message && <p role="status" className="mt-4 rounded-xl bg-[#fffaf6] p-3 text-sm text-[#8a7f7a]">{message}</p>}
      </section>}

      {current && current.discriminationTrials > 0 && <section className="surface-card p-5 sm:p-7"><h2 className="text-lg font-semibold text-[#4b3f3a]">味觉辨别估计</h2><p className="mt-3 text-sm leading-6 text-[#766b65]">你开始察觉两份盐度差异的估计值约为 {Math.round(current.threshold * 100)} 个百分点（范围 {Math.round(current.low * 100)}–{Math.round(current.high * 100)}）。这是基于自我报告的训练参考，不是医学检测。</p></section>}
  {current && current.trials > 0 && <section className="surface-card p-5 sm:p-7"><h2 className="text-lg font-semibold text-[#4b3f3a]">个人减盐进度</h2><div className="mt-5 rounded-xl bg-[#eef7ef] p-4"><p className="text-sm">当前档位：平时用盐的 {pct(current.stageRatio)}</p><p className="mt-1 text-xs text-[#67866d]">本档通过 {current.stageSuccesses}/2 次。连续两次分辨不出且接受低盐样本或认为相同后，才降低 5%。</p></div><p className="mt-4 text-xs leading-6 text-[#8a7f7a]">训练进度不代表每日钠摄入目标。严格限钠要求以医生建议为准。</p></section>}

      {current && current.history.length > 0 && <section className="surface-card p-5 sm:p-7"><h2 className="text-lg font-semibold text-[#4b3f3a]">训练历史 · {current.name}</h2><ol className="mt-4 space-y-3">{current.history.slice(-10).reverse().map((row, index) => <li key={`${row.created_at}-${index}`} className="rounded-xl bg-[#fffaf6] p-3 text-sm leading-6 text-[#766b65]"><time>{row.created_at ? new Date(row.created_at).toLocaleString('zh-CN') : '已保存'}</time><p>A {pct(row.left_ratio)} · B {pct(row.right_ratio)} · {row.difference_detected === true ? '察觉到差异' : row.difference_detected === false ? '未察觉差异' : '旧记录无辨别答案'} · {row.chosen_side === 'left' ? '更喜欢 A' : row.chosen_side === 'right' ? '更喜欢 B' : row.chosen_side === 'same' ? '两份偏好相同' : '都不喜欢或无法判断'}</p><p>风味补偿：{row.flavor_strategy ?? '未记录'} · 基准 {row.baseline_salt_g} g</p></li>)}</ol><p className="mt-3 text-xs text-[#8a7f7a]">显示最近 10 次；旧记录无辨别答案，不计入个人适应进度。</p></section>}
      <p className="px-1 text-xs leading-6 text-[#8a7f7a]">安全提示：训练只讨论口味接受度，不替代低钠治疗或医生建议。若医生要求严格限钠，请以医嘱为准；训练时不要品尝不适合你的食材。</p>
    </div>
  </main>;
}
