"use client";

import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { decodeWeightGrams, type BluetoothApi, type ScaleDevice } from '@/lib/kitchen-scale';
import { Bluetooth, Camera, CameraOff, Plus, Scale, Trash2 } from 'lucide-react';
import { DEFAULT_CONDIMENTS, eventAmount, reconstructIntake, type Condiment, type DinerPortion, type SeasoningEvent } from '@/lib/kitchen-black-box';

const STORAGE_KEY = 'shandai:kitchen-black-box:v1';
type SavedState = { condiments: Condiment[]; events: SeasoningEvent[]; portions: DinerPortion[]; dishName: string; potName: string; outputWeightG: number; residuePercent: number };
type MealReport = { id: string; savedAt: string; state: SavedState };
const emptyState = (): SavedState => ({ condiments: DEFAULT_CONDIMENTS, events: [], portions: [{ id: 'self', name: '我', eatenG: 0 }], dishName: '', potName: '炒锅', outputWeightG: 0, residuePercent: 0 });

const initialState = (key: string): SavedState => {
  const value = JSON.parse(localStorage.getItem(key) ?? 'null') ?? emptyState();
  if (!Array.isArray(value.condiments) || !Array.isArray(value.events) || !Array.isArray(value.portions) || !value.condiments.length) throw new Error('草稿格式错误');
  return value;
};

function numeric(value: string) { const result = Number(value); return Number.isFinite(result) ? result : 0; }

export default function KitchenBlackBoxPage() {
  const router = useRouter();
  const [loaded, setLoaded] = useState<{ key: string; initial: SavedState; reports: MealReport[] } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void supabase.auth.getSession().then(({ data: { session } }) => {
      if (!active) return;
      if (!session) { router.push('/login'); return; }
      const key = `${STORAGE_KEY}:${session.user.id}`;
      const reports = JSON.parse(localStorage.getItem(key + ':reports') ?? '[]');
      if (!Array.isArray(reports)) throw new Error('报告格式错误');
      setLoaded({ key, initial: initialState(key), reports });
    }).catch(() => { if (active) setError('无法加载本机记录，请确认浏览器允许网站存储后刷新。'); });
    const { data: { subscription } } = supabase.auth.onAuthStateChange(event => { if (event === 'SIGNED_OUT') { setLoaded(null); router.push('/login'); } });
    return () => { active = false; subscription.unsubscribe(); };
  }, [router]);
  if (!loaded) return <main className="page-shell min-h-screen p-8"><p role="status">{error || '正在加载厨房记录…'}</p><Link href="/family">← 返回厨房工具</Link></main>;
  return <KitchenRecorder key={loaded.key} storageKey={loaded.key} initial={loaded.initial} initialReports={loaded.reports} />;
}

function KitchenRecorder({ storageKey, initial, initialReports }: { storageKey: string; initial: SavedState; initialReports: MealReport[] }) {
  const [condiments, setCondiments] = useState(initial.condiments);
  const [events, setEvents] = useState(initial.events);
  const [portions, setPortions] = useState(initial.portions);
  const [dishName, setDishName] = useState(initial.dishName);
  const [potName, setPotName] = useState(initial.potName);
  const [outputWeightG, setOutputWeightG] = useState(initial.outputWeightG);
  const [residuePercent, setResiduePercent] = useState(initial.residuePercent);
  const [condimentId, setCondimentId] = useState(initial.condiments[0]?.id ?? 'salt');
  const [beforeG, setBeforeG] = useState(0);
  const [afterG, setAfterG] = useState(0);
  const [liveWeight, setLiveWeight] = useState<number | null>(null);
  const [scaleStatus, setScaleStatus] = useState('未连接，可手动填写瓶重');
  const [cameraOn, setCameraOn] = useState(false);
  const [message, setMessage] = useState('');
  const [reports, setReports] = useState(initialReports);
  const [weightSource, setWeightSource] = useState({ before: false, after: false });
  const deviceRef = useRef<ScaleDevice | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  const activeRef = useRef(true);
  const [newCondiment, setNewCondiment] = useState({ name: '', sodium: 0, sugar: 0, fat: 0 });
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const result = useMemo(() => reconstructIntake(condiments, events, portions, outputWeightG, residuePercent), [condiments, events, portions, outputWeightG, residuePercent]);
  const save = (next: Partial<SavedState> = {}) => {
    const snapshot = { condiments, events, portions, dishName, potName, outputWeightG, residuePercent, ...next };
    try { localStorage.setItem(storageKey, JSON.stringify(snapshot)); }
    catch { setMessage('本机保存失败，请导出报告备份。'); }
  };
  useEffect(() => {
    activeRef.current = true;
    return () => { activeRef.current = false; streamRef.current?.getTracks().forEach(track => track.stop()); cleanupRef.current?.(); deviceRef.current?.gatt?.disconnect(); };
  }, []);

  const archive = () => {
    if (!dishName.trim() || !result.allocationValid || result.assignedG <= 0 || portions.some(p => !p.name.trim())) { setMessage('请填写菜名、有效调味记录、出锅净重和成员实际食用量。'); return; }
    const report: MealReport = { id: crypto.randomUUID(), savedAt: new Date().toISOString(), state: { condiments, events, portions, dishName, potName, outputWeightG, residuePercent } };
    const next = [report, ...reports].slice(0, 100);
    try { localStorage.setItem(storageKey + ':reports', JSON.stringify(next)); setReports(next); setMessage('已保存本餐调味报告，仅保存在当前账号的这个浏览器。'); } catch { setMessage('报告保存失败，请导出备份。'); }
  };
  const exportReport = (report?: MealReport) => {
    const data = report ?? { state: { condiments, events, portions, dishName, potName, outputWeightG, residuePercent }, savedAt: new Date().toISOString() };
    const state = data.state;
    const url = URL.createObjectURL(new Blob([JSON.stringify({ ...data, result: reconstructIntake(state.condiments, state.events, state.portions, state.outputWeightG, state.residuePercent) }, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = 'kitchen-seasoning-report.json'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const newMeal = () => {
    if (events.length && !window.confirm('清空当前菜品草稿？需要保留请先保存报告。')) return;
    const nextPortions = portions.map(p => ({ ...p, eatenG: 0 }));
    setEvents([]); setDishName(''); setOutputWeightG(0); setResiduePercent(0); setPortions(nextPortions); setBeforeG(0); setAfterG(0);
    save({ events: [], dishName: '', outputWeightG: 0, residuePercent: 0, portions: nextPortions });
  };

  const connectScale = async () => {
    const bluetooth = (navigator as Navigator & { bluetooth?: BluetoothApi }).bluetooth;
    if (!bluetooth) { setScaleStatus('当前浏览器不支持 Web Bluetooth，请使用 Chrome/Edge 或手动称重。'); return; }
    try {
      setScaleStatus('正在选择电子秤...');
      cleanupRef.current?.(); deviceRef.current?.gatt?.disconnect(); setLiveWeight(null);
      const device = await bluetooth.requestDevice({ filters: [{ services: [0x181d] }] });
      if (!activeRef.current) return;
      deviceRef.current = device;
      const server = await device.gatt?.connect();
      if (!server) throw new Error('GATT unavailable');
      const service = await server.getPrimaryService(0x181d);
      const characteristic = await service.getCharacteristic(0x2a9d);
      const onReading = () => { if (activeRef.current && characteristic.value) setLiveWeight(decodeWeightGrams(characteristic.value)); };
      const onDisconnect = () => { setLiveWeight(null); setScaleStatus('秤已断开，请重新连接或手动称重。'); };
      characteristic.addEventListener('characteristicvaluechanged', onReading);
      device.addEventListener('gattserverdisconnected', onDisconnect);
      cleanupRef.current = () => { characteristic.removeEventListener('characteristicvaluechanged', onReading); device.removeEventListener('gattserverdisconnected', onDisconnect); void characteristic.stopNotifications().catch(() => {}); };
      await characteristic.startNotifications();
      if (!activeRef.current) { cleanupRef.current?.(); device.gatt?.disconnect(); return; }
      setScaleStatus(`已连接 ${device.name ?? '标准蓝牙秤'}。标准 SI 分辨率 5g，少量食盐请用精密秤手动填写。`);
    } catch { cleanupRef.current?.(); deviceRef.current?.gatt?.disconnect(); setLiveWeight(null); setScaleStatus('连接失败或秤不支持标准 Weight Scale 协议，请使用手动称重。'); }
  };

  const toggleCamera = async () => {
    if (cameraOn) { streamRef.current?.getTracks().forEach(track => track.stop()); streamRef.current = null; if (videoRef.current) videoRef.current.srcObject = null; setCameraOn(false); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      if (!activeRef.current) { stream.getTracks().forEach(track => track.stop()); return; }
      streamRef.current = stream;
      if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play(); }
      setCameraOn(true);
    } catch { streamRef.current?.getTracks().forEach(track => track.stop()); setMessage('无法打开相机。请允许相机权限，称重记录仍可正常使用。'); }
  };

  const addEvent = () => {
    if (!condimentId || !potName.trim() || beforeG <= afterG || afterG < 0) { setMessage('请填写目标锅具和有效前后瓶重；使用后重量应更小。'); return; }
    const row: SeasoningEvent = { id: crypto.randomUUID(), condimentId, potName: potName.trim(), beforeG, afterG, source: weightSource.before && weightSource.after ? 'bluetooth' : 'manual', createdAt: new Date().toISOString(), confirmed: true };
    const next = [...events, row]; setEvents(next); save({ events: next }); setBeforeG(0); setAfterG(0); setWeightSource({ before: false, after: false }); setMessage(`已记录 ${eventAmount(row)} 克调味品加入${row.potName}。`);
  };

  const addCondiment = () => {
    if (!newCondiment.name.trim() || newCondiment.sodium < 0 || newCondiment.sodium > 100000 || newCondiment.sugar < 0 || newCondiment.sugar > 100 || newCondiment.fat < 0 || newCondiment.fat > 100) { setMessage('请填写正确的每100克标签值，糖和脂肪各不超过100克。'); return; }
    const row: Condiment = { id: crypto.randomUUID(), name: newCondiment.name.trim(), sodiumMgPer100g: newCondiment.sodium, sugarGPer100g: newCondiment.sugar, fatGPer100g: newCondiment.fat, labelVerified: true };
    const next = [...condiments, row]; setCondiments(next); setCondimentId(row.id); setNewCondiment({ name: '', sodium: 0, sugar: 0, fat: 0 }); save({ condiments: next });
  };

  return <main className="page-shell min-h-screen px-4 py-8 sm:px-6 sm:py-12">
    <div className="mx-auto w-full max-w-4xl space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4"><div><p className="text-sm font-medium text-[#a58f7b]">KITCHEN TRACE</p><h1 className="mt-2 text-3xl font-semibold text-[#4b3f3a]">厨房调味黑匣子</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-[#8a7f7a]">用瓶重变化记录真实调味量，重建每位家庭成员摄入的钠、糖和油。</p></div><Link href="/family" className="rounded-full bg-white px-4 py-2 text-sm text-[#766b65] shadow-sm">← 返回厨房工具</Link></header>

      {message && <p role="status" className="surface-card p-4 text-sm text-[#766b65]">{message}</p>}

      <details open className="surface-card p-5 sm:p-6"><summary className="cursor-pointer text-lg font-semibold text-[#4b3f3a]">简要操作指南</summary><div className="mt-4 grid gap-4 text-sm leading-6 text-[#766b65] sm:grid-cols-2"><div><h2 className="font-semibold text-[#4b3f3a]">做菜时</h2><ol className="mt-2 list-inside list-decimal space-y-1"><li>每次先记录一道菜，填写菜名和锅具。</li><li>选调味品，记录瓶子使用前和使用后的重量；秤不兼容时手动填写。</li><li>每次加料后点“记录加入锅中”；换调味品时重新选择。</li><li>自定义调味品时，照包装营养标签填写每 100 克数据。</li></ol></div><div><h2 className="font-semibold text-[#4b3f3a]">吃完后</h2><ol className="mt-2 list-inside list-decimal space-y-1"><li>称出锅后整道菜的净重。</li><li>给每位家庭成员填写实际吃掉的熟菜重量。</li><li>检查来源图和异常提示，保存本餐报告；可导出 JSON 备份。</li></ol></div><div className="sm:col-span-2 rounded-xl bg-[#eef7ef] p-4"><h2 className="font-semibold text-[#4b3f3a]">你会得到什么</h2><p className="mt-1">查看本菜调味品贡献的钠、糖、油脂总量，找出钠主要来自食盐、生抽还是酱料，并估算每位成员分到的调味营养。下次可优先减少贡献最大的那种调味品，或换低钠产品；不是只凭口味猜盐量。</p><p className="mt-2 text-xs">当前草稿和报告仅保存在此账号登录的本机浏览器，不跨设备同步。结果只统计调味品，不包含食材营养。</p></div><div className="sm:col-span-2 rounded-xl bg-[#fff0df] p-4 text-xs leading-5 text-[#8a674e]"><strong>相机和自动识别：</strong>目前相机只提供本机实时预览，不会自动识别调味瓶、倾倒动作或目标锅。逐次称重并由你确认的记录才用于计算。自动识别需要适配厨房物品的模型和实测数据，尚未接入。</div></div></details>

      <section className="surface-card p-5 sm:p-6"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-semibold text-[#4b3f3a]">1. 开始本餐</h2><p className="mt-1 text-xs text-[#8a7f7a]">相机仅供本机实时预览。逐次称重并确认调味品和锅具；暂不自动识别瓶体或倾倒动作。</p></div><div className="flex gap-2"><button type="button" onClick={toggleCamera} className="rounded-full border bg-white p-3" title={cameraOn ? '关闭相机' : '打开相机'}>{cameraOn ? <CameraOff size={18} /> : <Camera size={18} />}</button><button type="button" onClick={connectScale} className="rounded-full border bg-white px-4 py-2 text-sm font-semibold"><Bluetooth className="mr-2 inline" size={17} />连接秤</button></div></div>
        <video ref={videoRef} muted playsInline className={`mt-4 max-h-72 w-full bg-black object-cover ${cameraOn ? 'block' : 'hidden'}`} />
        <div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="text-xs text-[#766b65]">本餐菜品<input className="form-field mt-1 w-full rounded-xl border p-3" value={dishName} onChange={e => { setDishName(e.target.value); save({ dishName: e.target.value }); }} placeholder="例如：番茄炒蛋" /></label><label className="text-xs text-[#766b65]">目标锅具<input className="form-field mt-1 w-full rounded-xl border p-3" value={potName} onChange={e => { setPotName(e.target.value); save({ potName: e.target.value }); }} placeholder="例如：炒锅" /></label></div>
        <div className="mt-3 flex items-center gap-2 rounded-xl bg-[#eef2f7] p-3 text-sm text-[#607987]"><Scale size={18} /><span>{scaleStatus}</span>{liveWeight !== null && <strong className="ml-auto text-lg text-[#4b3f3a]">{liveWeight} g</strong>}</div>
      </section>

      <section className="surface-card p-5 sm:p-6"><h2 className="text-lg font-semibold text-[#4b3f3a]">2. 记录一次倾倒</h2><div className="mt-4 grid gap-3 sm:grid-cols-4"><label className="text-xs text-[#766b65]">调味品<select className="form-field mt-1 w-full rounded-xl border p-3" value={condimentId} onChange={e => setCondimentId(e.target.value)}>{condiments.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label className="text-xs text-[#766b65]">使用前瓶重（g）<div className="mt-1 flex"><input className="form-field min-w-0 flex-1 rounded-l-xl border p-3" type="number" min="0" step="0.1" value={beforeG || ''} onChange={e => { setBeforeG(numeric(e.target.value)); setWeightSource(s => ({ ...s, before: false })); }} /><button type="button" disabled={liveWeight === null} onClick={() => { setBeforeG(liveWeight ?? 0); setWeightSource(s => ({ ...s, before: true })); }} className="rounded-r-xl border px-3 text-xs">取读数</button></div></label><label className="text-xs text-[#766b65]">使用后瓶重（g）<div className="mt-1 flex"><input className="form-field min-w-0 flex-1 rounded-l-xl border p-3" type="number" min="0" step="0.1" value={afterG || ''} onChange={e => { setAfterG(numeric(e.target.value)); setWeightSource(s => ({ ...s, after: false })); }} /><button type="button" disabled={liveWeight === null} onClick={() => { setAfterG(liveWeight ?? 0); setWeightSource(s => ({ ...s, after: true })); }} className="rounded-r-xl border px-3 text-xs">取读数</button></div></label><button type="button" onClick={addEvent} className="self-end rounded-full bg-[#b9dfc1] px-5 py-3 text-sm font-semibold">记录加入锅中</button></div>
        <div className="mt-5 space-y-2">{events.length === 0 ? <p className="text-sm text-[#8a7f7a]">还没有倾倒记录。</p> : events.map(event => <div key={event.id} className="flex items-center gap-3 rounded-xl bg-[#fffaf6] p-3 text-sm"><span className="min-w-0 flex-1"><strong>{condiments.find(item => item.id === event.condimentId)?.name}</strong> → {event.potName} · {eventAmount(event)} g · {event.source === 'bluetooth' ? '秤读数' : '手动'}</span><button type="button" title="删除记录" onClick={() => { const next = events.filter(item => item.id !== event.id); setEvents(next); save({ events: next }); }} className="p-2"><Trash2 size={17} /></button></div>)}</div>
        <details className="mt-4 rounded-xl border p-3"><summary className="cursor-pointer text-sm font-semibold">添加包装标签中的调味品</summary><div className="mt-3 grid gap-2 sm:grid-cols-4"><input className="form-field rounded-xl border p-2" placeholder="名称" value={newCondiment.name} onChange={e => setNewCondiment({ ...newCondiment, name: e.target.value })} /><input className="form-field rounded-xl border p-2" type="number" placeholder="钠 mg/100g" onChange={e => setNewCondiment({ ...newCondiment, sodium: numeric(e.target.value) })} /><input className="form-field rounded-xl border p-2" type="number" placeholder="糖 g/100g" onChange={e => setNewCondiment({ ...newCondiment, sugar: numeric(e.target.value) })} /><div className="flex gap-2"><input className="form-field min-w-0 flex-1 rounded-xl border p-2" type="number" placeholder="脂肪 g/100g" onChange={e => setNewCondiment({ ...newCondiment, fat: numeric(e.target.value) })} /><button type="button" title="添加调味品" onClick={addCondiment} className="rounded-xl bg-[#eef7ef] p-2"><Plus size={18} /></button></div></div></details>
      </section>

      <section className="surface-card p-5 sm:p-6"><h2 className="text-lg font-semibold text-[#4b3f3a]">3. 出锅与个人分摊</h2><div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="text-xs text-[#766b65]">成品出锅净重（g）<input className="form-field mt-1 w-full rounded-xl border p-3" type="number" min="0" value={outputWeightG || ''} onChange={e => { const value = numeric(e.target.value); setOutputWeightG(value); save({ outputWeightG: value }); }} /></label><label className="text-xs text-[#766b65]">锅中未转移至成品的调味品估计比例：{residuePercent}%<input className="mt-3 w-full" type="range" min="0" max="30" step="1" value={residuePercent} onChange={e => { const value = numeric(e.target.value); setResiduePercent(value); save({ residuePercent: value }); }} /></label></div>
        <div className="mt-4 space-y-2">{portions.map((person, index) => <div key={person.id} className="grid gap-2 sm:grid-cols-[1fr_180px_44px]"><input aria-label={`成员 ${index + 1} 姓名`} className="form-field rounded-xl border p-3" value={person.name} onChange={e => { const next = portions.map(item => item.id === person.id ? { ...item, name: e.target.value } : item); setPortions(next); save({ portions: next }); }} /><input aria-label={`${person.name}食用重量`} className="form-field rounded-xl border p-3" type="number" min="0" placeholder="实际吃掉 g" value={person.eatenG || ''} onChange={e => { const next = portions.map(item => item.id === person.id ? { ...item, eatenG: numeric(e.target.value) } : item); setPortions(next); save({ portions: next }); }} /><button type="button" title="删除成员" disabled={portions.length === 1} onClick={() => { const next = portions.filter(item => item.id !== person.id); setPortions(next); save({ portions: next }); }} className="rounded-xl border p-3 disabled:opacity-30"><Trash2 size={17} /></button></div>)}</div><button type="button" onClick={() => { const next = [...portions, { id: crypto.randomUUID(), name: `成员${portions.length + 1}`, eatenG: 0 }]; setPortions(next); save({ portions: next }); }} className="mt-3 rounded-full border bg-white px-4 py-2 text-sm"><Plus className="mr-1 inline" size={16} />添加成员</button>
      </section>

      <section className="surface-card p-5 sm:p-6"><div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-lg font-semibold text-[#4b3f3a]">本餐隐形盐来源</h2><p className="mt-1 text-xs text-[#8a7f7a]">估算依据：{result.confidence === 'medium' ? '标签值与称重推算' : '需核对数据'}</p></div><div className="flex gap-4 text-sm"><span>钠 <strong>{result.totals.sodiumMg} mg</strong></span><span>糖 <strong>{result.totals.sugarG} g</strong></span><span>油脂 <strong>{result.totals.fatG} g</strong></span></div></div>
        <div className="mt-5 space-y-3">{result.sodiumSources.length === 0 ? <p className="text-sm text-[#8a7f7a]">记录含钠调味品后显示来源图。</p> : result.sodiumSources.map(source => <div key={source.id}><div className="mb-1 flex justify-between text-sm"><span>{source.name} · {source.amountG} g</span><strong>{source.percent}%</strong></div><div className="h-2 overflow-hidden rounded-full bg-[#eee6df]"><div className="h-full bg-[#d69a68]" style={{ width: `${source.percent}%` }} /></div><p className="mt-1 text-xs text-[#8a7f7a]">约 {source.sodiumMg} mg 钠</p></div>)}</div>
        <div className="mt-6 grid gap-3 sm:grid-cols-2">{result.diners.map(person => <div key={person.id} className="rounded-xl bg-[#eef7ef] p-4"><p className="font-semibold text-[#4b3f3a]">{person.name || '未命名成员'} · 成品 {person.share}%</p><p className="mt-2 text-sm text-[#67866d]">钠约 {person.sodiumMg ?? '待计算'} mg · 糖 {person.sugarG ?? '待计算'} g · 油脂 {person.fatG ?? '待计算'} g</p></div>)}</div>
        {result.issues.length > 0 && <ul className="mt-4 space-y-1 rounded-xl bg-[#fff0df] p-4 text-sm text-[#8a674e]">{result.issues.map(issue => <li key={issue}>{issue}</li>)}</ul>}
        <p className="mt-4 text-xs leading-5 text-[#8a7f7a]">仅统计调味品带入的营养，不含食材本身的钠、糖、脂肪或总碳水；内置数值是参考值，实际值请按包装每100克填写，按100毫升标注需先换算密度。分摊假设调味均匀；锅中损失比例默认0%，不能把水分蒸发当成钠损失，也不要重复扣除盘中剩菜。</p>
      </section>
      <section className="surface-card p-5 sm:p-6"><h2 className="text-lg font-semibold">4. 保存调味报告</h2><p className="mt-2 text-sm text-[#8a7f7a]">草稿自动保存在当前账号的本浏览器；报告独立保存，不会当作完整餐食加入周报，避免漏算食材或重复记账。</p><div className="mt-4 flex flex-wrap gap-3"><button type="button" onClick={archive} className="rounded-full bg-[#b9dfc1] px-5 py-3">保存本餐报告</button><button type="button" onClick={() => exportReport()} className="rounded-full border px-5 py-3">导出报告</button><button type="button" onClick={newMeal} className="rounded-full border px-5 py-3">开始新菜</button></div>{reports.map(report => <div key={report.id} className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-[#fffaf6] p-3 text-sm"><span>{report.state.dishName} · {new Date(report.savedAt).toLocaleString('zh-CN')}</span><button type="button" onClick={() => exportReport(report)} className="underline">导出详情</button></div>)}</section>
    </div>
  </main>;
}
