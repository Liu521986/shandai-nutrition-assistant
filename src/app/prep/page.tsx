"use client";

import { useState, useEffect, useRef, useMemo, Suspense } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { localDate } from "@/lib/recommendation";
import { AFFORDABLE_PROTEIN } from "@/lib/health";
import { buildWeeklyPrep, type WeeklyPrep, type WeeklyRequirements, type WeekDay, type WeekItem, type WeekPlan } from "@/lib/weekly-prep";

const MEAL_LABEL: Record<string, string> = { '早上': '早餐', '中午': '午餐', '晚上': '晚餐' };

function PrepPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<WeeklyPrep & { startDate: string; endDate: string; requirements: WeeklyRequirements } | null>(null);
  const avoidRef = useRef<string[]>([]);
  const [extraShop, setExtraShop] = useState<string[]>([]);
  const [pantry, setPantry] = useState<string[]>([]);
  const [requirementText, setRequirementText] = useState("");
  const [selectedMeals, setSelectedMeals] = useState<Set<string>>(new Set());

  useEffect(() => {
    const init = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { router.push("/login"); return; }
      try { setExtraShop(JSON.parse(localStorage.getItem("shandai:shopping-extra") ?? "[]")); } catch { /* ignore */ }
      try { setPantry(JSON.parse(localStorage.getItem("shandai:pantry") ?? "[]")); } catch { /* ignore */ }
    };
    init();
  }, [router]);

  const generate = async (swapAll = false) => {
    setLoading(true); setError("");
    let avoid = swapAll ? avoidRef.current : [];
    if (swapAll && result) {
      const names = result.plan.flatMap(d => d.meals.flatMap(m => m.names));
      avoid = [...new Set([...avoid, ...names])].slice(-150);
    }
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { router.push("/login"); return; }
      const res = await fetch("/api/weekly-prep", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ startDate: localDate(), avoid, requirements: requirementText }),
      });
      const data = await res.json();
      if (!res.ok || data.error) { setError(data.error || "生成失败，请重试。"); return; }
      avoidRef.current = avoid;
      setResult(data);
      setSelectedMeals(new Set(data.plan.flatMap((d: WeekDay) => d.meals.map(m => `${d.date}|${m.time}`))));
    } catch { setError("网络错误，请重试。"); } finally { setLoading(false); }
  };

  // 换某一天某一道菜（保持该餐其余两道不变，并避开全周已有菜）
  const swapWeekDish = async (day: WeekDay, mealIdx: number, itemIdx: number) => {
    if (!result || loading) return;
    setLoading(true); setError("");
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { router.push("/login"); return; }
      const meal = day.meals[mealIdx];
      const target: WeekItem = meal.items[itemIdx];
      const fixed = meal.items.filter((_, i) => i !== itemIdx).map(it => ({ role: it.role, portion: it.portion }));
      const allNames = result.plan.flatMap(d => d.meals.flatMap(m => m.names));
      const res = await fetch("/api/recommend", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ date: day.date, currentTime: meal.time, mode: 'plan', planHistory: [], avoid: [...new Set([...avoidRef.current, ...allNames])].slice(-200), swapRoles: [target.role], fixed }),
      });
      const data = await res.json();
      if (!res.ok || !data.plan) { setError(data.error || data.message || "换菜失败"); return; }
      const newItem = data.plan.items.find((i: WeekItem) => i.role === target.role);
      if (!newItem) { setError("换菜失败"); return; }
      setResult(prev => {
        if (!prev) return prev;
        const nextPlan = prev.plan.map(d => {
          if (d.date !== day.date) return d;
          return { ...d, meals: d.meals.map(m => {
            if (m.time !== meal.time) return m;
            const items = m.items.map((it, idx) => idx === itemIdx ? { name: newItem.portion.food_name, role: newItem.role as WeekItem['role'], portion: newItem.portion } as WeekItem : it);
            return { ...m, items, names: items.map(it => it.name), totals: data.plan.totals };
          }) };
        });
        return { ...prev, ...buildWeeklyPrep(nextPlan) };
      });
    } catch { setError("换菜失败"); } finally { setLoading(false); }
  };

  const totalMeals = result ? result.plan.reduce((n, d) => n + d.meals.length, 0) : 0;
  const fixedStaple = result?.requirements.stapleLock;
  const fixedStapleCount = fixedStaple ? result?.plan.flatMap(day => day.meals)
    .filter(meal => meal.items.some(item => item.role === 'staple' && item.name === fixedStaple)).length : 0;
  const allSelected = result ? result.plan.every(d => d.meals.every(m => selectedMeals.has(`${d.date}|${m.time}`))) : false;
  const toggleMeal = (key: string) => setSelectedMeals(prev => { const n = new Set(prev); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  const toggleAll = () => {
    if (!result) return;
    if (allSelected) setSelectedMeals(new Set());
    else setSelectedMeals(new Set(result.plan.flatMap(d => d.meals.map(m => `${d.date}|${m.time}`))));
  };

  // 用户勾选的套餐子集 → 重算采购清单、预算、备餐与合并提示（周级编排层，不动推荐引擎）。
  const selectedPlan = useMemo<WeekPlan | null>(() => {
    if (!result) return null;
    const plan = result.plan.map(day => ({ ...day, meals: day.meals.filter(m => selectedMeals.has(`${day.date}|${m.time}`)) }))
      .filter(day => day.meals.length > 0);
    return plan.length ? plan : null;
  }, [result, selectedMeals]);
  const selectedPrep = useMemo(() => selectedPlan ? buildWeeklyPrep(selectedPlan) : null, [selectedPlan]);

  return (
    <main className="page-shell flex min-h-screen flex-col items-center px-4 py-8 sm:px-6 sm:py-12">
      <div className="w-full max-w-3xl space-y-6">
        <div className="flex items-start justify-between gap-4 px-1">
          <div>
            <p className="mb-2 text-sm font-medium tracking-wide text-[#a58f7b]">SHANDAI · 一周备餐</p>
            <h1 className="text-3xl font-semibold tracking-tight text-[#4b3f3a]">一周采购 · 备餐 · 加热清单</h1>
            <p className="mt-3 text-sm leading-6 text-[#8a7f7a]">生成未来 7 天的三菜套餐，自动汇总采购清单、备餐步骤和加热说明，并估算一周预算。</p>
          </div>
          <Link href="/eat" className="shrink-0 rounded-full bg-white px-4 py-2 text-sm text-[#a58f7b] shadow-sm">← 返回找吃的</Link>
        </div>

        <div className="surface-card p-5 sm:p-6">
          <label htmlFor="weekly-requirements" className="mb-2 block text-sm font-semibold text-[#4b3f3a]">这一周想怎么吃？（可选）</label>
          <input id="weekly-requirements" value={requirementText} onChange={e => setRequirementText(e.target.value)}
            placeholder="例如：我不想每天换主食，主食都吃米饭；少油少盐；不吃辣"
            className="form-field h-12 w-full rounded-xl border px-4 text-[#4b3f3a]" />
          <p className="mt-1.5 text-xs leading-5 text-muted">例如「主食吃米饭」「少油少盐」「不吃辣」。固定主食时，超出本餐额度的餐次会保留合适的主食。</p>
          <button onClick={() => generate()} disabled={loading} className="mt-3 w-full rounded-full bg-[#b9dfc1] py-4 font-semibold text-[#4b3f3a] disabled:opacity-50">
            {loading ? "正在生成一周食谱…" : "生成未来 7 天食谱 + 采购备餐清单"}
          </button>
          {result && <button onClick={() => generate(true)} disabled={loading} className="mt-3 w-full rounded-full bg-[#ffd3a6] py-3.5 font-semibold text-[#4b3f3a] disabled:opacity-50">🔄 换一套周食谱</button>}
          {error && <p role="alert" className="mt-4 rounded-2xl bg-[#ffe1e8] px-4 py-3 text-sm text-[#a86f7d]">{error}</p>}
        </div>

        {loading && <div className="surface-card p-8 text-center text-sm text-[#8a7f7a]">正在按你的健康目标编排 7 天 × 3 餐，请稍候…</div>}

        {result && (
          <>
            <section className="surface-card p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-semibold text-[#4b3f3a]">📅 一周食谱（{result.startDate} ~ {result.endDate}）</h2>
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-[#eef7ef] px-3 py-1 text-xs font-semibold text-[#67866d]">已选 {selectedMeals.size} / {totalMeals} 餐</span>
                  <button onClick={toggleAll} className="rounded-full border border-[#eee6df] bg-white px-3 py-1 text-xs font-semibold text-[#766b65] hover:bg-[#eef7ef]">{allSelected ? "全不选" : "全选"}</button>
                </div>
              </div>
              <details open className="space-y-1 rounded-xl bg-inset p-3.5 text-sm leading-6 text-muted">
                <summary className="cursor-pointer font-semibold text-foreground">这周怎么吃、怎么备？</summary>
                <p>照着你的口味和每餐的碳水、钠额度，这周先安排了 {totalMeals} 餐。每天尽量换着搭，吃起来不那么重复。</p>
                {fixedStaple && <p>你说想吃{fixedStaple}，有 {fixedStapleCount} 餐给你安排上了。整餐额度不够时，会换回原先的主食。</p>}
                {result.requirements.avoid.length > 0 && <p>你提到不想吃「{result.requirements.avoid.join("、")}」，挑菜时先避开菜名里带这些字的菜。</p>}
                {result.requirements.light && <p>你想吃清淡一点，这次避开了菜库里标注或菜名看起来偏重口的做法。</p>}
                {result.requirements.prefer.length > 0 && <p>选菜时，也多考虑了你想吃的「{result.requirements.prefer.join("、")}」。</p>}
                {selectedPrep?.batchDishes.length ? <p>勾选的几餐里有相同的菜，往下看就知道哪些可以一起备好。</p> : null}
              </details>
              <p className="text-sm text-[#8a7f7a]">勾选你要采纳的几餐，下面的采购清单、预算和省心备餐提示会只按勾选的部分重新计算。</p>
              <div className="space-y-3">
                {result.plan.map((day: WeekDay) => (
                  <div key={day.date} className="rounded-2xl bg-[#fffaf6] p-4">
                    <p className="text-sm font-semibold text-[#4b3f3a]">{day.date}</p>
                    {day.meals.length === 0 && <p className="mt-2 text-sm text-muted">当天暂无符合当前条件的搭配。</p>}
                    <div className="mt-2 grid gap-2 sm:grid-cols-3">
                      {day.meals.map((m, mi) => {
                        const key = `${day.date}|${m.time}`;
                        const checked = selectedMeals.has(key);
                        return (
                          <div key={m.time} className={`rounded-xl border p-3 ${checked ? "border-[#b9dfc1] bg-white shadow-sm" : "border-[#eee6df] bg-[#faf6f1] opacity-70"}`}>
                            <div className="flex items-center justify-between gap-1">
                              <p className="text-xs font-semibold text-[#a58f7b]">{MEAL_LABEL[m.time] ?? m.time}</p>
                              <label className="flex shrink-0 items-center gap-1 text-xs text-[#766b65]">
                                <input type="checkbox" checked={checked} onChange={() => toggleMeal(key)} />采用
                              </label>
                            </div>
                            <ul className="mt-1 space-y-1 text-sm text-[#4b3f3a]">
                              {m.items.map((it, ii) => (
                                <li key={it.name} className="flex items-center justify-between gap-1">
                                  <span className="min-w-0 truncate">{it.name}</span>
                                  <button onClick={() => swapWeekDish(day, mi, ii)} disabled={loading} className="shrink-0 rounded-full border border-[#eee6df] bg-white px-2 py-0.5 text-xs text-[#766b65] hover:bg-[#eef7ef]" title="换这道菜">↻</button>
                                </li>
                              ))}
                            </ul>
                            <p className="mt-1.5 text-xs text-[#8a7f7a]">碳水 {Math.round(m.totals.carbs_g)}g · 钠 {Math.round(m.totals.sodium_mg)}mg</p>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="surface-card p-5 sm:p-6 space-y-4">
              <h2 className="text-lg font-semibold text-[#4b3f3a]">🛒 采购清单（按类别 · 已勾选的餐）</h2>
              {!selectedPrep ? <p className="text-sm text-[#8a7f7a]">还没有勾选任何一餐。</p> : <>
                {selectedPrep.byCategory.map(g => (
                  <div key={g.category}>
                    <p className="mb-2 text-sm font-semibold text-[#8a7f7a]">{g.category}</p>
                    <div className="flex flex-wrap gap-2">
                      {g.items.map((it, i) => (
                        <span key={i} className={`rounded-full border px-3 py-1.5 text-sm ${pantry.some(p => p === it.name || it.name.includes(p)) ? "border-[#b9dfc1] bg-[#eef7ef] text-[#5c7b63]" : "border-[#eee6df] bg-white text-[#4b3f3a]"}`}>
                          {it.name} {pantry.some(p => p === it.name || it.name.includes(p)) && "✅已有"} <span className="text-xs text-[#a58f7b]">· {it.amount} · 约 {it.price} 元</span>
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
                {extraShop.length > 0 && (
                  <div>
                    <p className="mb-2 text-sm font-semibold text-[#8a7f7a]">额外要买（来自「此刻可吃」缺的食材）</p>
                    <div className="flex flex-wrap gap-2">
                      {extraShop.map(s => <span key={s} className="rounded-full border border-[#ffd3a6] bg-[#fff0df] px-3 py-1.5 text-sm text-[#9a775c]">{s}</span>)}
                    </div>
                  </div>
                )}
                <p className="rounded-2xl bg-[#fff0df] px-4 py-3 text-sm text-[#7d644f]">合计预估：约 <strong>{selectedPrep.totalBudget} 元</strong>（粗估值，实际以市场价为准）</p>
              </>}
            </section>

            {selectedPrep && (selectedPrep.staplePlan || selectedPrep.batchDishes.length > 0) && (
              <section className="surface-card p-5 sm:p-6 space-y-3">
                <h2 className="text-lg font-semibold text-[#4b3f3a]">🔁 省心备餐提示</h2>
                {selectedPrep.staplePlan && <div className="rounded-2xl bg-[#eef7ef] px-4 py-3 text-sm leading-6 text-[#5c7b63]"><strong>主食合并：</strong>{selectedPrep.staplePlan.note}</div>}
                {selectedPrep.batchDishes.map(d => <div key={d.name} className="rounded-2xl bg-[#fff0df] px-4 py-3 text-sm leading-6 text-[#7d644f]"><strong>一锅多做：</strong>{d.note}</div>)}
              </section>
            )}

            <section className="surface-card p-5 sm:p-6 space-y-3">
              <h2 className="text-lg font-semibold text-[#4b3f3a]">🍱 备餐步骤</h2>
              {result.prepSteps.map((s, i) => (
                <div key={i} className="rounded-2xl border border-[#eee6df] bg-white p-4">
                  <p className="font-semibold text-[#4b3f3a]">{s.icon} {s.title}</p>
                  <p className="mt-1 text-sm leading-6 text-[#6f625c]">{s.detail}</p>
                </div>
              ))}
            </section>

            <section className="surface-card p-5 sm:p-6 space-y-3">
              <h2 className="text-lg font-semibold text-[#4b3f3a]">♨️ 加热与食用说明</h2>
              {result.reheatNotes.map((r, i) => (
                <div key={i} className="rounded-2xl bg-[#eef7ef] px-4 py-3 text-sm leading-6 text-[#5c7b63]">
                  <strong>{r.category}：</strong>{r.method}
                </div>
              ))}
            </section>

            <section className="surface-card p-5 sm:p-6 space-y-2">
              <h2 className="text-lg font-semibold text-[#4b3f3a]">💰 省钱 & 可及性提示</h2>
              {result.tips.map((t, i) => <p key={i} className="text-sm leading-6 text-[#6f625c]">· {t}</p>)}
            </section>

            <section className="surface-card p-5 sm:p-6 space-y-2">
              <h2 className="text-lg font-semibold text-[#4b3f3a]">🥚 耐储存平价蛋白清单</h2>
              {AFFORDABLE_PROTEIN.map((p, i) => (
                <div key={i} className="rounded-xl bg-[#fffaf6] px-4 py-2.5 text-sm">
                  <span className="font-semibold text-[#4b3f3a]">{p.name}</span>
                  <span className="ml-1 text-[#8a7f7a]">· {p.note}</span>
                </div>
              ))}
            </section>

            <div className="flex flex-wrap gap-2">
              <Link href="/cook" className="rounded-full bg-[#ffd3a6] px-4 py-2.5 text-sm font-semibold text-[#4b3f3a]">🍳 去学某道菜的做法</Link>
              <Link href="/now" className="rounded-full bg-white px-4 py-2.5 text-sm font-semibold text-[#8a7f7a] shadow-sm">🧺 此刻可吃</Link>
            </div>
          </>
        )}
      </div>
    </main>
  );
}

export default function PrepPageWrapper() {
  return <Suspense fallback={<div className="min-h-screen flex items-center justify-center text-gray-500">加载中...</div>}><PrepPage /></Suspense>;
}
