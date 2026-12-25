"use client";

import { useState, useEffect, Suspense } from "react";
import Link from "next/link";
import type { NowEatResult } from "@/lib/pantry";
import { splitFoods } from "@/lib/spoken-food";
import VoiceInput from "@/app/voice-input";

const COMMON = ["鸡蛋", "番茄", "豆腐", "猪肉", "鸡胸", "鱼", "虾", "白菜", "黄瓜", "西兰花", "冬瓜", "香菇", "土豆", "青椒", "米饭", "紫薯"];
const REQUIREMENT_CHIPS = ["少油", "少盐", "清淡", "不吃辣", "不油炸"];

function load(key: string): string[] { try { const value: unknown = JSON.parse(localStorage.getItem(key) ?? '[]'); return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []; } catch { return []; } }
function save(key: string, list: string[]) { try { localStorage.setItem(key, JSON.stringify(list)); } catch { /* ignore */ } }

function NowPage() {
  const [inventory, setInventory] = useState<string[]>([]);
  const [history, setHistory] = useState<string[]>([]);
  const [custom, setCustom] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [canNow, setCanNow] = useState<NowEatResult[]>([]);
  const [nearly, setNearly] = useState<NowEatResult[]>([]);
  const [requirements, setRequirements] = useState<string[]>([]);
  const [requirementText, setRequirementText] = useState("");
  const [matchedRequirements, setMatchedRequirements] = useState<string[]>([]);

  useEffect(() => {
    function syncPantry() {
      setInventory(load("shandai:pantry"));
      setHistory(load("shandai:pantry-history"));
    }
    window.addEventListener("storage",syncPantry);
    syncPantry();
    return () => window.removeEventListener("storage",syncPantry);
  }, []);

  const updateInventory = (next:string[]) => {
    setInventory(next);
    save("shandai:pantry",next);
    setCanNow([]); setNearly([]); setError("");
  };
  const addToInventory = (names: string[]) => {
    const trimmed=names.map(n=>n.trim()).filter(Boolean);
    if(!trimmed.length)return;
    updateInventory([...new Set([...inventory,...trimmed])]);
    const recent=[...new Set([...history,...trimmed])].slice(-30);
    setHistory(recent);
    save("shandai:pantry-history",recent);
  };
  const removeFromInventory = (name: string) => updateInventory(inventory.filter(x=>x!==name));
  const toggleRequirement = (r: string) => {
    setRequirements(prev => prev.includes(r) ? prev.filter(x => x !== r) : [...prev, r]);
    setCanNow([]); setNearly([]); setError("");
  };
  const addRequirementText = () => {
    const tokens = splitFoods(requirementText);
    if (!tokens.length) return;
    setRequirements(prev => [...new Set([...prev, ...tokens])].slice(0, 12));
    setCanNow([]); setNearly([]); setError("");
    setRequirementText("");
  };

  const search = async () => {
    if (!inventory.length) { setError("请先添加家里现有食材。"); return; }
    setLoading(true); setError(""); setCanNow([]); setNearly([]);
    try {
      const res = await fetch("/api/now-eat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ingredients: inventory, requirements }) });
      const data = await res.json();
      if (!res.ok || data.error) { setError(data.error || "匹配失败，请重试。"); return; }
      setCanNow(data.canNow || []); setNearly(data.nearly || []);
      setMatchedRequirements(requirements);
      if (!(data.canNow || []).length && !(data.nearly || []).length) setError("没找到匹配的菜，试试补充更多食材。");
    } catch { setError("网络错误，请重试。"); } finally { setLoading(false); }
  };

  const results = [...canNow, ...nearly];
  const ready = results.filter(result => !result.missing.length);
  const needsIngredients = results.filter(result => result.missing.length > 0);
  const missingAll = [...new Set(needsIngredients.flatMap(r => r.missing))].slice(0, 30);
  const addMissingToShopping = () => {
    try {
      const cur = JSON.parse(localStorage.getItem("shandai:shopping-extra") ?? "[]");
      const next = [...new Set([...cur, ...missingAll])].slice(-50);
      localStorage.setItem("shandai:shopping-extra", JSON.stringify(next));
      alert(`已把 ${missingAll.length} 样缺的食材加入采购清单，去「一周备餐」查看。`);
    } catch { /* ignore */ }
  };

  const ResultCard = ({ r }: { r: NowEatResult }) => {
    const name = String(r.food.name);
    const complete = r.missing.length === 0;
    return (
      <div className="rounded-2xl border border-[#eee6df] bg-white p-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="font-semibold text-[#4b3f3a]">{name}</p>
            <p className="mt-0.5 text-xs text-[#8a7f7a]">{String(r.food.dish_category ?? "菜")} · 约 {r.price} 元 · {r.priceLevel}成本</p>
          </div>
          <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${complete ? "bg-[#ddefe0] text-[#5c7b63]" : "bg-[#fff0df] text-[#9a775c]"}`}>{complete ? "主料齐全" : `还缺 ${r.missing.length} 样`}</span>
        </div>
        <details open className="mt-3 rounded-xl bg-inset px-3 py-2 text-sm leading-6 text-muted">
          <summary className="cursor-pointer font-semibold text-foreground">{complete ? "家里的食材刚好用得上" : "做这道还要准备什么？"}</summary>
          <p>家里的{r.matched.join("、")}能用上。{complete ? "按常见做法，主料已经够了，做之前再看看调味料。" : `再准备${r.missing.join("、")}，就可以按常见做法试试。`}</p>
          {matchedRequirements.length > 0 && <p className="mt-1">
            你这次想要「{matchedRequirements.join("、")}」。{r.reqConflicts.length > 0
              ? `这道菜的常见做法可能${r.reqConflicts.join("或")}，做之前可以核对一下。`
              : r.reqFit < 1 ? "做法可能偏重口，烹调时可按你的口味调整。"
              : "常见做法里暂时没看到明显冲突，做时可以按自己的口味调味。"}
          </p>}
        </details>
        <div className="mt-2 flex gap-2">
          <Link href={`/cook?dish=${encodeURIComponent(name)}`} className="text-xs font-medium text-[#609dbb] hover:underline">🍳 学做法</Link>
          <Link href={`/record?dish=${encodeURIComponent(name)}`} className="text-xs font-medium text-[#609dbb] hover:underline">📝 记入今天</Link>
        </div>
      </div>
    );
  };

  return (
    <main className="page-shell flex min-h-screen flex-col items-center px-4 py-8 sm:px-6 sm:py-12">
      <div className="w-full max-w-2xl space-y-6">
        <div className="flex items-start justify-between gap-4 px-1">
          <div>
            <p className="mb-2 text-sm font-medium tracking-wide text-[#a58f7b]">SHANDAI · 此刻可吃</p>
            <h1 className="text-3xl font-semibold tracking-tight text-[#4b3f3a]">家里有什么，就吃什么</h1>
            <p className="mt-3 text-sm leading-6 text-[#8a7f7a]">把家里现有/买过/用过的食材记下来，膳待帮你找出现在就能做的菜。</p>
          </div>
          <Link href="/eat" className="shrink-0 rounded-full bg-white px-4 py-2 text-sm text-[#a58f7b] shadow-sm">← 返回找吃的</Link>
        </div>

        <div className="surface-card p-5 sm:p-6 space-y-5">
          <div>
            <div className="mb-2 flex items-center justify-between">
              <p className="text-xs font-medium text-[#a58f7b]">家里现有食材（点击移除）：</p>
              {inventory.length > 0 && <button onClick={() => updateInventory([])} className="text-xs text-[#a58f7b] hover:text-[#9b4052]">清空</button>}
            </div>
            {inventory.length === 0 ? <p className="text-sm text-[#a58f7b]">还没有记录，从下面选或输入。</p> : (
              <div className="flex flex-wrap gap-2">
                {inventory.map(s => <button key={s} onClick={() => removeFromInventory(s)} className="rounded-full bg-[#ddefe0] px-3 py-1.5 text-sm text-[#4b3f3a]">{s} ✕</button>)}
              </div>
            )}
          </div>

          <div>
            <p className="mb-2 text-xs font-medium text-[#a58f7b]">常见食材（点击添加）：</p>
            <div className="flex flex-wrap gap-2">
              {COMMON.map(s => (
                <button key={s} onClick={() => addToInventory([s])} className={`rounded-full px-3.5 py-2 text-sm transition ${inventory.includes(s) ? "border border-[#b9dfc1] bg-[#ddefe0] text-[#4b3f3a]" : "border border-[#e5ddd8] bg-white text-[#8a7f7a]"}`}>{s}</button>
              ))}
            </div>
          </div>

          <div>
            <div className="flex gap-2">
              <input value={custom} onChange={e => setCustom(e.target.value)} onKeyDown={e => { if (e.key === "Enter") { addToInventory(splitFoods(custom)); setCustom(""); } }}
                placeholder="其他食材，可一次输入多个：牛肉、豆角、胡萝卜…" className="form-field h-12 min-w-0 flex-1 rounded-xl border px-4 text-[#4b3f3a]" />
              <VoiceInput onResult={(t) => addToInventory(splitFoods(t))} />
              <button onClick={() => { addToInventory(splitFoods(custom)); setCustom(""); }} className="shrink-0 rounded-full bg-[#ffffff] px-4 text-sm font-semibold text-[#766b65] shadow-sm">添加</button>
            </div>
            <p className="mt-1.5 text-xs text-[#b3a69d]">用逗号、顿号或空格分隔可一次添加多个；也可以直接用语音说「家里有鸡蛋、番茄和黄瓜」。</p>
          </div>

          <div>
            <p className="mb-2 text-xs font-medium text-[#a58f7b]">口味需求（可选，会影响推荐排序）：</p>
            <div className="flex flex-wrap gap-2">
              {REQUIREMENT_CHIPS.map(r => (
                <button key={r} onClick={() => toggleRequirement(r)} className={`rounded-full px-3.5 py-2 text-sm transition ${requirements.includes(r) ? "border border-[#ffd3a6] bg-[#ffe4c9] text-[#4b3f3a]" : "border border-[#e5ddd8] bg-white text-[#8a7f7a]"}`}>{requirements.includes(r) ? "✓ " : ""}{r}</button>
              ))}
            </div>
            <div className="mt-2 flex gap-2">
              <input value={requirementText} onChange={e => setRequirementText(e.target.value)} onKeyDown={e => { if (e.key === "Enter") addRequirementText(); }}
                placeholder="或自己写，如：少油少盐、不吃香菜…" className="form-field h-11 min-w-0 flex-1 rounded-xl border px-4 text-[#4b3f3a]" />
              <button onClick={addRequirementText} className="shrink-0 rounded-full bg-white px-4 text-sm font-semibold text-[#766b65] shadow-sm">添加</button>
            </div>
          </div>

          {history.length > 0 && (
            <div>
              <p className="mb-2 text-xs font-medium text-[#a58f7b]">买过 / 用过（点击加回家里现有）：</p>
              <div className="flex flex-wrap gap-2">
                {history.slice(0, 20).map(s => !inventory.includes(s) && <button key={s} onClick={() => addToInventory([s])} className="rounded-full border border-[#eee7e2] bg-[#fffaf6] px-3 py-1.5 text-sm text-[#766b65]">＋ {s}</button>)}
              </div>
            </div>
          )}

          <button onClick={search} disabled={loading} className="w-full rounded-full bg-[#b9dfc1] py-4 font-semibold text-[#4b3f3a] disabled:opacity-50">
            {loading ? "正在匹配…" : "看看现在能吃什么"}
          </button>
          {error && <p role="alert" className="rounded-2xl bg-[#ffe1e8] px-4 py-3 text-sm text-[#a86f7d]">{error}</p>}
        </div>

        {ready.length > 0 && (
          <section className="space-y-3">
            <h2 className="px-1 text-lg font-semibold text-[#4b3f3a]">主料已配齐</h2>
            {ready.map(r => <ResultCard key={String(r.food.name)} r={r} />)}
          </section>
        )}
        {needsIngredients.length > 0 && (
          <section className="space-y-3">
            <h2 className="px-1 text-lg font-semibold text-[#4b3f3a]">补齐食材后可做</h2>
            {needsIngredients.map(r => <ResultCard key={String(r.food.name)} r={r} />)}
          </section>
        )}

        {missingAll.length > 0 && (
          <div className="surface-card p-4 space-y-2">
            <p className="text-sm font-semibold text-[#4b3f3a]">🛒 还缺的食材</p>
                <div className="flex flex-wrap gap-2">
                  {missingAll.map(s => <span key={s} className="rounded-full bg-[#fff0df] px-3 py-1 text-sm text-[#9a775c]">{s}</span>)}
                </div>
                <button onClick={addMissingToShopping} className="w-full rounded-full bg-[#ffd3a6] py-2.5 text-sm font-semibold text-[#4b3f3a]">把缺的 {missingAll.length} 样加入一周采购清单</button>
          </div>
        )}

        <p className="px-1 text-xs text-[#a58f7b]">匹配基于菜名与常见食材的启发式规则；食材库存保存在本机浏览器，供日常快速决策。</p>
      </div>
    </main>
  );
}

export default function NowPageWrapper() {
  return <Suspense fallback={<div className="min-h-screen flex items-center justify-center text-gray-500">加载中...</div>}><NowPage /></Suspense>;
}
