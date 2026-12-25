"use client";

import Image from "next/image";
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Camera, Plus, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { summarizeLeftovers, type LeftoverEntry, type LeftoverType } from '@/lib/leftover-learning';

const STORE = 'shandai:leftover-learning:v1:';
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
type Candidate = { food: string; min_g: number; max_g: number; confidence: 'low' | 'medium' };

export default function LeftoverLearningPage() {
  const router = useRouter();
  const [storageKey, setStorageKey] = useState('');
  const [entries, setEntries] = useState<LeftoverEntry[]>([]);
  const [date, setDate] = useState('');
  const [dish, setDish] = useState('');
  const [person, setPerson] = useState('我');
  const [servedG, setServedG] = useState('');
  const [remainingG, setRemainingG] = useState('');
  const [type, setType] = useState<LeftoverType>('uneaten');
  const [reason, setReason] = useState('');
  const [photo, setPhoto] = useState('');
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let alive = true;
    void supabase.auth.getSession().then(({ data: { session } }) => {
      if (!alive) return;
      setDate(today());
      if (!session) { router.push('/login'); return; }
      const key = STORE + session.user.id;
      setStorageKey(key);
      try {
        const saved = JSON.parse(localStorage.getItem(key) ?? '[]');
        if (Array.isArray(saved)) setEntries(saved);
        else setMessage('历史记录格式异常，当前没有加载旧记录。');
      } catch { setMessage('无法读取本机历史记录。'); }
    });
    return () => { alive = false; };
  }, [router]);

  const summary = useMemo(() => summarizeLeftovers(entries), [entries]);
  const persist = (next: LeftoverEntry[]) => {
    setEntries(next);
    try { if (storageKey) localStorage.setItem(storageKey, JSON.stringify(next)); }
    catch { setMessage('浏览器存储空间不足，记录未能保存。'); }
  };

  const readPhoto = (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith('image/') || file.size > 6 * 1024 * 1024) { setMessage('请选择 6 MB 以内的图片。'); return; }
    const reader = new FileReader();
    reader.onload = () => { setPhoto(String(reader.result)); setCandidates([]); setMessage('照片已载入。识别结果只估算盘中看得到的剩余食物。'); };
    reader.readAsDataURL(file);
  };

  const analyze = async () => {
    if (!photo) return;
    setBusy(true); setMessage('正在识别照片中的可见剩余食物…');
    try {
      const res = await fetch('/api/leftovers/analyze', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ imageBase64: photo }) });
      const data = await res.json();
      if (!res.ok) { setMessage(data.error ?? '识别失败，请手动填写。'); return; }
      setCandidates(data.items ?? []);
      if (!data.items?.length) setMessage('照片中没有可靠识别出的食物，请手动填写。');
      else setMessage('请逐项核对菜名和重量区间；照片无法判断餐前份量或剩余原因。');
    } catch { setMessage('网络错误，请手动填写剩余食物。'); }
    finally { setBusy(false); }
  };

  const addEntry = (candidate?: Candidate) => {
    const food = (candidate?.food ?? dish).trim();
    const served = Number(servedG);
    const remain = candidate ? Math.round((candidate.min_g + candidate.max_g) / 2) : Number(remainingG);
    if (!food || !person.trim()) { setMessage('请填写菜品和家庭成员。'); return; }
    if (type === 'uneaten' && (!(served > 0) || !Number.isFinite(remain) || remain < 0 || remain > served)) { setMessage('没吃完的记录需要有效盛出重量，剩余量不能大于盛出量。'); return; }
    if (type !== 'uneaten' && remain < 0) { setMessage('剩余重量不能为负数。'); return; }
    const entry: LeftoverEntry = { id: crypto.randomUUID(), date, dish: food, person: person.trim(), servedG: type === 'uneaten' ? served : Math.max(0, Number(servedG) || 0), remainingG: Math.max(0, remain), type, reason: type === 'uneaten' ? reason : type === 'spoiled' ? '变质丢弃' : type === 'inedible' ? '骨头、果皮等不可食部分' : '餐前未盛出', confidence: candidate ? 'photo-estimate' : 'manual' };
    persist([entry, ...entries]);
    setDish(''); setRemainingG(''); setReason('');
    if (!candidate) setMessage('已保存。照片估算以外的数据由你确认，记录会用于后续份量建议。');
  };

  const typeLabels: Record<LeftoverType, string> = { not_served: '未盛出', uneaten: '盛出没吃完', inedible: '无法食用部分', spoiled: '变质丢弃' };
  const recommendation = (ratio: number) => ratio >= 0.35 ? '下次建议少做约 20%，连续记录后再调整。' : ratio >= 0.15 ? '下次建议少做约 10%，观察是否仍有剩余。' : '目前没有明显过量信号，暂不建议减少。';

  return <main className="page-shell min-h-screen px-4 py-8 sm:px-6 sm:py-12"><div className="mx-auto w-full max-w-3xl space-y-5">
    <header className="flex items-start justify-between gap-3"><div><p className="text-sm font-medium text-[#8a9c72]">SHANDAI · FOOD WASTE LEARNING</p><h1 className="mt-2 text-3xl font-semibold text-[#4b3f3a]">厨余反向份量学习</h1><p className="mt-2 text-sm leading-6 text-[#766b65]">从餐后剩余反推更合适的分餐和备餐量。</p></div><Link href="/family" className="shrink-0 rounded-full bg-white px-4 py-2 text-sm text-[#766b65]">← 返回厨房工具</Link></header>

        <details className="surface-card p-5"><summary className="cursor-pointer font-semibold text-[#4b3f3a]">怎么记录、能得到什么</summary><div className="mt-3 space-y-2 text-sm leading-6 text-[#766b65]"><p>收桌时拍下剩菜，系统给出可见食物名称和粗略重量区间；你确认菜名、餐前盛出量、成员和剩余原因。也可以完全手动记录。</p><p>积累记录后，页面显示各菜剩余率，并给出保守的下次烹饪量建议，帮助少做不爱吃或经常吃不完的菜，减少食物浪费。</p><p className="rounded-lg bg-[#fff0df] p-3 text-xs">单张餐后照片不能知道哪些食物未盛出，也不能可靠识别骨头、汤汁重量或变质原因。请手动选择分类并确认数量。照片估算不是称重结果。</p></div></details>

    <section className="surface-card space-y-4 p-5"><h2 className="font-semibold text-[#4b3f3a]">记录一次餐后剩余</h2><div className="grid gap-3 sm:grid-cols-2"><label className="text-xs text-[#766b65]">日期<input className="form-field mt-1 w-full rounded-xl border p-3" type="date" value={date} onChange={e => setDate(e.target.value)} /></label><label className="text-xs text-[#766b65]">家庭成员<input className="form-field mt-1 w-full rounded-xl border p-3" value={person} onChange={e => setPerson(e.target.value)} placeholder="例如：我" /></label><label className="text-xs text-[#766b65]">菜品名称<input className="form-field mt-1 w-full rounded-xl border p-3" value={dish} onChange={e => setDish(e.target.value)} placeholder="例如：米饭、清炒青菜" /></label><label className="text-xs text-[#766b65]">剩余类型<select className="form-field mt-1 w-full rounded-xl border p-3" value={type} onChange={e => setType(e.target.value as LeftoverType)}>{Object.entries(typeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label></div>
      {type !== 'not_served' && <div className="grid gap-3 sm:grid-cols-2"><label className="text-xs text-[#766b65]">餐前盛出量（g）<input className="form-field mt-1 w-full rounded-xl border p-3" type="number" min="0" value={servedG} onChange={e => setServedG(e.target.value)} placeholder="用于计算吃剩比例" /></label><label className="text-xs text-[#766b65]">剩余重量（g）<input className="form-field mt-1 w-full rounded-xl border p-3" type="number" min="0" value={remainingG} onChange={e => setRemainingG(e.target.value)} placeholder="可手动估计或确认照片区间" /></label></div>}
      {type === 'uneaten' && <label className="block text-xs text-[#766b65]">为什么没吃完？<select className="form-field mt-1 w-full rounded-xl border p-3" value={reason} onChange={e => setReason(e.target.value)}><option value="">暂不确定</option><option value="portion">分量太多</option><option value="taste">口味不喜欢</option><option value="appetite">食欲变化</option><option value="time">时间不够</option><option value="other">其他</option></select></label>}
      <div className="flex flex-wrap gap-2"><input ref={fileRef} hidden type="file" accept="image/*" capture="environment" onChange={e => readPhoto(e.target.files?.[0])} /><button type="button" onClick={() => fileRef.current?.click()} className="inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm"><Camera size={17} />拍照/选择餐后照片</button>{photo && <button type="button" onClick={analyze} disabled={busy} className="rounded-full bg-[#eef7ef] px-4 py-2 text-sm">{busy ? '识别中…' : '识别可见剩余'}</button>}</div>
      {photo && <Image unoptimized width={800} height={480} src={photo} alt="餐后剩余照片预览" className="max-h-64 w-full rounded-xl object-contain bg-[#fffaf6]" />}
      {candidates.map((item, index) => <div key={`${item.food}-${index}`} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#eef7ef] p-3 text-sm"><span><strong>{item.food}</strong> · 估计剩余 {item.min_g}–{item.max_g} g · {item.confidence === 'medium' ? '一般可信度' : '低可信度'}</span><button type="button" onClick={() => { setType('uneaten'); addEntry(item); }} className="rounded-full bg-[#ffffff] px-3 py-1.5">确认并记录</button></div>)}
      <div className="flex flex-wrap gap-2"><button type="button" onClick={() => addEntry()} className="inline-flex items-center gap-2 rounded-full bg-[#b9dfc1] px-5 py-3 text-sm font-semibold"><Plus size={17} />手动保存记录</button><button type="button" onClick={() => { setPhoto(''); setCandidates([]); }} className="rounded-full border px-4 py-3 text-sm">清除照片</button></div>{message && <p role="status" className="text-sm text-[#766b65]">{message}</p>}
    </section>

    <section className="surface-card p-5"><h2 className="font-semibold text-[#4b3f3a]">家庭反馈与份量建议</h2><p className="mt-1 text-xs text-[#8a7f7a]">只使用“盛出没吃完”的有效记录学习，照片估值需经你确认；初始建议保持保守。</p><div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4"><div className="rounded-xl bg-[#fffaf6] p-3"><p className="text-xs text-[#8a7f7a]">记录次数</p><strong>{summary.totalEntries}</strong></div><div className="rounded-xl bg-[#fffaf6] p-3"><p className="text-xs text-[#8a7f7a]">确认可食剩余</p><strong>{summary.edibleWasteG} g</strong></div><div className="rounded-xl bg-[#fffaf6] p-3"><p className="text-xs text-[#8a7f7a]">未盛出</p><strong>{summary.categories.not_served} 次</strong></div><div className="rounded-xl bg-[#fffaf6] p-3"><p className="text-xs text-[#8a7f7a]">不可食/变质</p><strong>{summary.categories.inedible + summary.categories.spoiled} 次</strong></div></div>
      {summary.dishes.length ? <div className="mt-4 space-y-3">{summary.dishes.map(item => <div key={item.dish} className="rounded-xl border border-[#eee6df] p-4"><div className="flex flex-wrap justify-between gap-2"><strong>{item.dish}</strong><span>{item.count} 次 · 平均剩余率 {Math.round(item.ratio * 100)}%</span></div><p className="mt-2 text-sm text-[#766b65]">{item.count < 3 ? '样本较少，先继续记录。' : recommendation(item.ratio)}</p>{item.count >= 3 && <p className="mt-1 text-sm text-[#67866d]">下一次可尝试约 {item.suggestionG} g/人（按历史盛出量估算）</p>}{item.commonReason && <p className="mt-1 text-xs text-[#8a7f7a]">常见原因：{item.commonReason === 'portion' ? '分量太多' : item.commonReason === 'taste' ? '口味不喜欢' : item.commonReason === 'appetite' ? '食欲变化' : item.commonReason === 'time' ? '时间不够' : '其他'}</p>}</div>)}</div> : <p className="mt-4 text-sm text-[#8a7f7a]">记录几次“盛出没吃完”后，这里会显示菜品剩余率和建议。</p>}
    </section>

    <section className="surface-card p-5"><div className="flex items-center justify-between"><h2 className="font-semibold text-[#4b3f3a]">最近记录</h2><button type="button" onClick={() => { if (window.confirm('删除本机全部厨余学习记录？')) persist([]); }} className="text-xs text-[#a86f7d]">清空记录</button></div>{entries.length ? <div className="mt-3 space-y-2">{entries.slice(0, 30).map(entry => <div key={entry.id} className="flex items-center gap-3 rounded-lg bg-[#fffaf6] p-3 text-sm"><span className="min-w-0 flex-1">{entry.date} · {entry.person} · {entry.dish} · {typeLabels[entry.type]}{entry.type === 'uneaten' ? ` · ${entry.remainingG}/${entry.servedG} g` : ''}{entry.confidence === 'photo-estimate' ? ' · 照片估值已确认' : ''}</span><button type="button" title="删除记录" onClick={() => persist(entries.filter(e => e.id !== entry.id))} className="p-1"><Trash2 size={16} /></button></div>)}</div> : <p className="mt-3 text-sm text-[#8a7f7a]">尚无记录。</p>}</section>
    <p className="text-xs leading-5 text-[#8a7f7a]">建议只作家庭备餐参考，不自动改动购物清单或饮食计划。记录仅保存在当前账号的此浏览器，不跨设备同步；照片不长期保存，发送用于识别后不写入历史记录。</p>
  </div></main>;
}
