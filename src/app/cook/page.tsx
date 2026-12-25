"use client";

import { useState, useEffect, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import type { Disease } from "@/lib/recommendation";
import type { DishGuide } from "@/lib/cooking";
import { spokenMeal } from "@/lib/spoken-food";
import VoiceInput from "@/app/voice-input";

const QUICK_DISHES = ["清蒸鲈鱼", "番茄炒蛋", "冬瓜汤", "白灼虾", "清炒西兰花", "虾仁蒸蛋", "麻婆豆腐", "红烧肉", "杂粮粥", "凉拌黄瓜"];
const DISEASE_OPTIONS: { value: Disease; label: string }[] = [
  { value: "none", label: "日常健康" }, { value: "diabetes", label: "控糖" },
  { value: "hypertension", label: "低钠" }, { value: "both", label: "控糖+低钠" },
];

function CookPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [disease, setDisease] = useState<Disease>("none");
  const [device, setDevice] = useState("常规");
  const [dishName, setDishName] = useState("");
  const [loading, setLoading] = useState(false);
  const [singleGuide, setSingleGuide] = useState<DishGuide | null>(null);
  const [dishList, setDishList] = useState<string[]>([]);
  const [activeDish, setActiveDish] = useState(0);
  const [guides, setGuides] = useState<Record<string, DishGuide>>({});
  const [error, setError] = useState("");

  const DEVICES = ["常规", "电饭煲", "微波炉", "无厨房"];
  const DEVICE_HINTS: Record<string, string> = {
    "电饭煲": "用电饭煲可一锅出：下层蒸鱼/蒸蛋，上层蒸蔬菜或热杂粮饭，选「蒸/煮」档，几乎不用油。",
    "微波炉": "用微波炉：适合蒸蛋、加热杂粮饭、焯过的蔬菜；肉类切薄片加盖、高火短时加热，中途翻动。",
    "无厨房": "没有厨房时优先：凉拌（黄瓜/番茄）、开水白灼、即食蛋白（水煮蛋/无糖酸奶/豆腐），避免爆炒油炸。",
  };

  const fetchGuide = async (name: string, d: Disease): Promise<DishGuide | null> => {
    try {
      const res = await fetch("/api/cook", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dishName: name, disease: d }) });
      const data = await res.json();
      if (!res.ok || data.error) { setError(data.error || "生成失败，请重试。"); return null; }
      return data as DishGuide;
    } catch { setError("网络错误，请重试。"); return null; }
  };

  const runGenerate = async (targetRaw: string, d: Disease) => {
    const target = targetRaw.trim();
    if (!target) { setError("请先输入或选择一道菜。"); return; }
    setDishName(target);
    setLoading(true); setError(""); setSingleGuide(null);
    const g = await fetchGuide(target, d);
    if (g) setSingleGuide(g);
    setLoading(false);
  };

  useEffect(() => {
    const init = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { router.push("/login"); return; }
      let d: Disease = "none";
      const { data } = await supabase.from("profiles").select("disease").eq("id", user.id).maybeSingle();
      if (data?.disease && ["none", "diabetes", "hypertension", "both"].includes(data.disease)) d = data.disease as Disease;
      setDisease(d);
      const dishesParam = searchParams.get("dishes");
      if (dishesParam) {
        const list = dishesParam.split(",").map(s => s.trim()).filter(Boolean).slice(0, 5);
        if (list.length) {
          setDishList(list); setActiveDish(0); setLoading(true);
          const results = await Promise.all(list.map(name => fetchGuide(name, d)));
          const map: Record<string, DishGuide> = {};
          list.forEach((name, i) => { if (results[i]) map[name] = results[i]; });
          setGuides(map); setLoading(false);
          return;
        }
      }
      const dishParam = searchParams.get("dish");
      if (dishParam) runGenerate(dishParam, d);
    };
    init();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router]);

  const guide = dishList.length > 1 ? guides[dishList[activeDish]] : singleGuide;

  return (
    <main className="page-shell flex min-h-screen flex-col items-center px-4 py-8 sm:px-6 sm:py-12">
      <div className="w-full max-w-2xl space-y-6">
        <div className="flex items-start justify-between gap-4 px-1">
          <div>
            <p className="mb-2 text-sm font-medium tracking-wide text-[#a58f7b]">SHANDAI · 治疗性烹饪</p>
            <h1 className="text-3xl font-semibold tracking-tight text-[#4b3f3a]">把想吃的菜，做成适合你的版本</h1>
            <p className="mt-3 text-sm leading-6 text-[#8a7f7a]">选一道菜，膳待会给你一套控盐/控糖/少油的步骤，每步都有安全动作、份量和成本。</p>
          </div>
          <Link href="/eat" className="shrink-0 rounded-full bg-white px-4 py-2 text-sm text-[#a58f7b] shadow-sm">← 返回找吃的</Link>
        </div>

        <div className="surface-card p-5 sm:p-6 space-y-5">
          <div>
            <label className="mb-2 block text-sm font-semibold text-[#4b3f3a]">我的健康目标</label>
            <div className="flex flex-wrap gap-2">
              {DISEASE_OPTIONS.map(o => (
                <button key={o.value} onClick={() => setDisease(o.value)}
                  className={`choice-chip rounded-full px-4 py-2.5 text-sm font-medium transition ${disease === o.value ? "border border-[#b9dfc1] bg-[#ddefe0] text-[#4b3f3a]" : "border border-[#e5ddd8] bg-white text-[#8a7f7a]"}`}>
                  {disease === o.value && "✓ "}{o.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-2 block text-sm font-semibold text-[#4b3f3a]">烹饪设备（可选）</label>
            <div className="flex flex-wrap gap-2">
              {DEVICES.map(d => (
                <button key={d} onClick={() => setDevice(d)}
                  className={`choice-chip rounded-full px-4 py-2 text-sm transition ${device === d ? "border border-[#ffd3a6] bg-[#ffe4c9] text-[#4b3f3a]" : "border border-[#e5ddd8] bg-white text-[#8a7f7a]"}`}>
                  {device === d ? "✓ " : ""}{d}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-2 block text-sm font-semibold text-[#4b3f3a]">想吃什么菜？</label>
            <div className="flex gap-2">
              <input value={dishName} onChange={e => setDishName(e.target.value)} onKeyDown={e => e.key === "Enter" && runGenerate(dishName, disease)}
                placeholder="例如：红烧肉、清蒸鱼…" className="form-field h-12 min-w-0 flex-1 rounded-xl border px-4 text-[#4b3f3a]" />
              <VoiceInput onResult={(t) => { setDishName(spokenMeal(t).dish); }} />
              <button onClick={() => runGenerate(dishName, disease)} disabled={loading} className="shrink-0 rounded-full bg-[#b9dfc1] px-6 font-semibold text-[#4b3f3a] disabled:opacity-50">
                {loading ? "生成中…" : "生成步骤"}
              </button>
            </div>
          </div>

          <div>
            <p className="mb-2 text-xs font-medium text-[#a58f7b]">或快速选择常见菜：</p>
            <div className="flex flex-wrap gap-2">
              {QUICK_DISHES.map(d => (
                <button key={d} onClick={() => runGenerate(d, disease)}
                  className="rounded-full border border-[#eee7e2] bg-[#fffaf6] px-3 py-2 text-sm text-[#766b65] transition hover:border-[#b9dfc1] hover:bg-[#eef7ef]">
                  {d}
                </button>
              ))}
            </div>
          </div>

          {error && <p role="alert" className="rounded-2xl bg-[#ffe1e8] px-4 py-3 text-sm text-[#a86f7d]">{error}</p>}
        </div>

        {loading && <div className="surface-card p-8 text-center text-sm text-[#8a7f7a]">正在按你的健康目标改造这道菜…</div>}

        {dishList.length > 1 && (
          <div className="surface-card p-4 space-y-2">
            <p className="text-xs font-semibold text-[#8a7f7a]">这一餐的菜，点菜名切换做法：</p>
            <div className="flex flex-wrap gap-2">
              {dishList.map((name, i) => (
                <button key={name} onClick={() => setActiveDish(i)} className={`rounded-full px-3 py-2 text-sm transition ${i === activeDish ? "bg-[#ddefe0] text-[#4b3f3a] shadow-sm" : "border border-[#eee6df] bg-white text-[#8a7f7a]"}`}>{name}</button>
              ))}
            </div>
          </div>
        )}

        {guide && (
          <div className="surface-card p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <h2 className="text-2xl font-semibold text-[#4b3f3a]">{guide.name}</h2>
              <span className="rounded-full bg-[#eef7ef] px-3 py-1 text-xs font-semibold text-[#67866d]">{guide.diseaseLabel} · 人均约 {guide.totalPrice} 元 · {guide.budgetLevel}成本</span>
            </div>
            <p className="rounded-2xl bg-[#fff7ed] px-4 py-3 text-sm leading-6 text-[#6d5543]">{guide.adjust}</p>
            <p className="text-sm text-[#4b3f3a]"><span className="font-semibold">份量指南：</span>{guide.portion}</p>
            {device !== "常规" && DEVICE_HINTS[device] && (
              <p className="rounded-2xl bg-[#eef7ef] px-4 py-3 text-sm leading-6 text-[#5c7b63]"><strong>🔌 {device}适配：</strong>{DEVICE_HINTS[device]}</p>
            )}

            <div>
              <h3 className="mb-2 text-sm font-semibold text-[#4b3f3a]">🥬 食材清单（人份）</h3>
              <ul className="space-y-2">
                {guide.ingredients.map((ing, i) => (
                  <li key={i} className="rounded-2xl bg-[#fffaf6] px-4 py-3 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[#4b3f3a]">{ing.name} <span className="text-[#8a7f7a]">· {ing.amount}</span></span>
                      <span className="text-xs text-[#a58f7b]">约 {ing.price} 元</span>
                    </div>
                    {ing.swap && <p className="mt-1 text-xs text-[#8d735f]">💡 平价替换：{ing.swap.name}（{ing.swap.amount}，约 {ing.swap.price} 元）— {ing.swap.note}</p>}
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <h3 className="mb-2 text-sm font-semibold text-[#4b3f3a]">👨‍🍳 治疗性烹饪步骤</h3>
              <ol className="space-y-3">
                {guide.steps.map(step => (
                  <li key={step.index} className="rounded-2xl border border-[#eee6df] bg-white p-4">
                    <div className="flex items-center gap-3">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#b9dfc1] text-sm font-bold text-[#4b3f3a]">{step.index}</span>
                      <div className="min-w-0">
                        <p className="font-semibold text-[#4b3f3a]">{step.title} <span className="ml-1 text-xs font-normal text-[#a58f7b]">约 {step.minutes} 分钟</span></p>
                        <p className="mt-1 text-sm leading-6 text-[#6f625c]">{step.detail}</p>
                        <p className="mt-2 rounded-xl bg-[#eef7ef] px-3 py-2 text-xs leading-5 text-[#5c7b63]"><span className="font-semibold">🛡️ {step.safety.title}：</span>{step.safety.detail}</p>
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            </div>

            {guide.swaps.length > 0 && (
              <div className="rounded-2xl bg-[#fff0df] px-4 py-3">
                <p className="text-sm font-semibold text-[#7d644f]">💰 省钱 & 可及性建议</p>
                <ul className="mt-1 space-y-1 text-sm text-[#8d735f]">{guide.swaps.map((s, i) => <li key={i}>· {s}</li>)}</ul>
              </div>
            )}

            <p className="text-xs text-[#a58f7b]">烹饪步骤为日常饮食参考，不构成医疗处方；如为特定疾病饮食请遵医嘱。</p>
            <div className="flex flex-wrap gap-2">
              <Link href="/now" className="rounded-full bg-[#ffd3a6] px-4 py-2.5 text-sm font-semibold text-[#4b3f3a]">🧺 我有食材，看看此刻能吃什么</Link>
              <Link href="/prep" className="rounded-full bg-white px-4 py-2.5 text-sm font-semibold text-[#8a7f7a] shadow-sm">📋 一周采购备餐</Link>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}

export default function CookPageWrapper() {
  return <Suspense fallback={<div className="min-h-screen flex items-center justify-center text-gray-500">加载中...</div>}><CookPage /></Suspense>;
}
