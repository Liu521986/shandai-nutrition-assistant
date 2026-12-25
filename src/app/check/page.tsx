"use client";

import Image from "next/image";
import { useState, useEffect, Suspense, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { localDate, defaultMealTime, MEAL_TIMES, MEAL_TIME_LABELS, type MealTime } from "@/lib/recommendation";
import { checkPortion, type CheckResult } from "@/lib/portion-check";
import { splitFoods, spokenMeal } from "@/lib/spoken-food";
import VoiceInput from "@/app/voice-input";

const FOOD_COLS = 'name,dish_category,cooking_methods,diet_type,gi_index,base_weight,carbs,sodium,calories,fat,fiber,potassium';

const findFood = async (name: string) => {
  const n = name.replace(/^\[AI推荐\]\s*/, "").trim();
  if (!n) return null;
  const { data } = await supabase.from("foods").select(FOOD_COLS).eq("name", n).limit(1);
  if (data?.length) return data[0];
  const { data: fuzzy } = await supabase.from("foods").select(FOOD_COLS).ilike("name", `%${n}%`).limit(1);
  return fuzzy?.[0] ?? null;
};

const checkFood = async (name: string, focus: string): Promise<CheckResult> => {
  const food = await findFood(name);
  if (food) return checkPortion(food, name, focus);
  const unavailable = { ...checkPortion(null, name, focus), reason: "暂时查不到这道菜的营养数据，请试试更准确的菜名。" };
  try {
    const response = await fetch("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: name, weightG: 200 }),
    });
    if (!response.ok) return unavailable;
    const data = await response.json();
    const result = checkPortion({
      base_weight: data.weight_g, carbs: data.carbs_g, sodium: data.sodium_mg, calories: data.calories,
    }, name, focus);
    if (result.per100.carbs == null || result.per100.sodium == null) return unavailable;
    return data.source === "foods" ? result : {
      ...result, estimated: true, reason: "AI 估算仅供参考，具体营养随食材和做法变化。",
    };
  } catch {
    return unavailable;
  }
};

function CheckPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [disease, setDisease] = useState("none");
  const [tab, setTab] = useState<"check" | "label" | "table">("check");

  // 能不能吃
  const [foodName, setFoodName] = useState("");
  const [checking, setChecking] = useState(false);
  const [checkResult, setCheckResult] = useState<CheckResult | null>(null);

  // 隐形盐
  const [labelImg, setLabelImg] = useState<string | null>(null);
  const [labelLoading, setLabelLoading] = useState(false);
  const [labelResult, setLabelResult] = useState<{ per?: string; serving_g?: number | null; energy_kcal?: number | null; protein_g?: number | null; fat_g?: number | null; saturated_fat_g?: number | null; carbs_g?: number | null; sugar_g?: number | null; sodium_mg?: number | null; ingredient_risks?: string[]; verdict?: string; tips?: string[] } | null>(null);
  const [labelError, setLabelError] = useState("");
  const labelInputRef = useRef<HTMLInputElement>(null);

  // 一桌菜
  const [tableDishes, setTableDishes] = useState<string[]>([]);
  const [tableInput, setTableInput] = useState("");
  const [tableResults, setTableResults] = useState<{ name: string; r: CheckResult }[]>([]);
  const [tableLoading, setTableLoading] = useState(false);
  const [recordTime, setRecordTime] = useState<MealTime>(defaultMealTime());
  const [recordMsg, setRecordMsg] = useState("");

  useEffect(() => {
    const init = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { router.push("/login"); return; }
      let profDisease = "none";
      const { data } = await supabase.from("profiles").select("disease").eq("id", user.id).maybeSingle();
      if (data?.disease && ["none", "diabetes", "hypertension", "both"].includes(data.disease)) profDisease = data.disease;
      setDisease(profDisease);
      const tableParam = searchParams.get("table");
      if (tableParam) {
        const list = tableParam.split(",").map(s => s.trim()).filter(Boolean).slice(0, 10);
        if (list.length) {
          setTableDishes(list);
          setTab("table");
          setTableLoading(true);
          const out: { name: string; r: CheckResult }[] = [];
          for (const d of list) out.push({ name: d, r: await checkFood(d, profDisease) });
          setTableResults(out);
          setTableLoading(false);
        }
      }
    };
    init();
  }, [router, searchParams]);

  const doCheck = async (name?: string) => {
    const target = (name ?? foodName).trim();
    if (!target) return;
    setChecking(true); setCheckResult(null);
    setCheckResult(await checkFood(target, disease));
    setChecking(false);
  };

  const doTable = async () => {
    if (!tableDishes.length) return;
    setTableLoading(true);
    const out: { name: string; r: CheckResult }[] = [];
    for (const d of tableDishes.slice(0, 10)) {
      out.push({ name: d, r: await checkFood(d, disease) });
    }
    setTableResults(out);
    setTableLoading(false);
  };

  const addTableInput = () => {
    const list = splitFoods(tableInput).slice(0, 10);
    if (!list.length) return;
    setTableDishes(prev => [...new Set([...prev, ...list])].slice(0, 10));
    setTableInput("");
    setTableResults([]);
  };

  const tableTotals = tableResults.reduce((acc, { r }) => {
    if (!r.found) return acc;
    const factor = r.portionG / 100;
    return {
      carbs: acc.carbs + (r.per100.carbs ?? 0) * factor,
      sodium: acc.sodium + (r.per100.sodium ?? 0) * factor,
      calories: acc.calories + (r.per100.calories ?? 0) * factor,
    };
  }, { carbs: 0, sodium: 0, calories: 0 });

  const tableAdvice = (() => {
    const parts = ['先吃蔬菜、再吃蛋白、主食减半'];
    if (disease === 'diabetes' || disease === 'both') parts.push('控糖：主食和高 GI 菜浅尝即止');
    if (disease === 'hypertension' || disease === 'both') parts.push('低钠：腌卤酱汁菜少夹、酱料另放');
    return parts.join('；') + '。';
  })();

  const insertMeal = async (name: string, portionG: number, carbs: number | null, sodium: number | null, calories: number | null, estimated?: boolean) => {
    if (carbs == null || sodium == null) { setRecordMsg('这道菜营养数据不完整，无法记录。'); return; }
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const factor = portionG / 100;
    const { error } = await supabase.from('meals').insert({
      user_id: user.id, eaten_date: localDate(), meal_time: recordTime,
      food_name: name, weight_g: portionG,
      carbs_g: Number((carbs * factor).toFixed(1)), sodium_mg: Number((sodium * factor).toFixed(0)),
      calories: calories != null ? Number((calories * factor).toFixed(0)) : null,
      ...(estimated ? { nutrition_source: 'estimated' } : {}),
    });
    setRecordMsg(error ? '记录失败，请重试。' : `已把「${name}」约 ${portionG} g 记到今天的${MEAL_TIME_LABELS[recordTime]}。`);
  };

  const recordTable = async () => {
    const rows = tableResults.filter(({ r }) => r.found);
    if (!rows.length) { setRecordMsg('没有可记录的菜。'); return; }
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const inserts = rows.map(({ r }) => {
      const factor = r.portionG / 100;
      return {
        user_id: user.id, eaten_date: localDate(), meal_time: recordTime,
        food_name: r.name, weight_g: r.portionG,
        carbs_g: r.per100.carbs != null ? Number((r.per100.carbs * factor).toFixed(1)) : null,
        sodium_mg: r.per100.sodium != null ? Number((r.per100.sodium * factor).toFixed(0)) : null,
        calories: r.per100.calories != null ? Number((r.per100.calories * factor).toFixed(0)) : null,
        ...(r.estimated ? { nutrition_source: 'estimated' } : {}),
      };
    }).filter(r => r.carbs_g != null && r.sodium_mg != null);
    if (!inserts.length) { setRecordMsg('这些菜营养数据不完整，无法记录。'); return; }
    const { error } = await supabase.from('meals').insert(inserts);
    setRecordMsg(error ? '记录失败，请重试。' : `已把 ${inserts.length} 道菜按推荐上限记到今天的${MEAL_TIME_LABELS[recordTime]}。`);
  };

  const recordPanel = (onRecord: () => void, label: string) => (
    <div className="rounded-xl border border-[#eee6df] bg-white p-3 space-y-2">
      <div className="flex items-center gap-2">
        <select value={recordTime} onChange={e => setRecordTime(e.target.value as MealTime)} className="form-field h-10 rounded-xl border px-2 text-sm" aria-label="记录时段">
          {MEAL_TIMES.map(t => <option key={t} value={t}>{MEAL_TIME_LABELS[t]}</option>)}
        </select>
        <button onClick={onRecord} className="rounded-full bg-[#b9dfc1] px-4 py-2 text-sm font-semibold text-[#4b3f3a]">{label}</button>
      </div>
      {recordMsg && <p className="text-xs text-[#8a7f7a]">{recordMsg}</p>}
    </div>
  );

  const onLabelFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onloadend = () => { setLabelImg(reader.result as string); setLabelResult(null); };
    reader.readAsDataURL(file);
  };

  const detectLabel = async () => {
    if (!labelImg) return;
    setLabelLoading(true); setLabelError(""); setLabelResult(null);
    try {
      const res = await fetch("/api/label-detect", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ imageBase64: labelImg }) });
      const data = await res.json();
      if (!res.ok || data.error) { setLabelError(data.error || "识别失败。"); return; }
      setLabelResult(data);
    } catch { setLabelError("网络错误，请重试。"); } finally { setLabelLoading(false); }
  };

  const copyNote = async () => {
    const note = "少油少盐、不要糖，酱料另放，主食减半";
    try { await navigator.clipboard.writeText(note); alert("已复制点餐备注：" + note); } catch { alert("点餐备注：" + note); }
  };

  const DISEASES = [{ v: "none", l: "日常健康" }, { v: "diabetes", l: "控糖" }, { v: "hypertension", l: "低钠" }, { v: "both", l: "控糖+低钠" }];

  return (
    <main className="page-shell flex min-h-screen flex-col items-center px-4 py-8 sm:px-6 sm:py-12">
      <div className="w-full max-w-2xl space-y-6">
        <div className="flex items-start justify-between gap-4 px-1">
          <div>
            <p className="mb-2 text-sm font-medium tracking-wide text-[#a58f7b]">SHANDAI · 自检工具</p>
            <h1 className="text-3xl font-semibold tracking-tight text-[#4b3f3a]">能不能吃，一看便知</h1>
            <p className="mt-3 text-sm leading-6 text-[#8a7f7a]">快查食物份量、识别包装里的隐形盐糖、规划一桌菜怎么吃。</p>
          </div>
          <Link href="/eat" className="shrink-0 rounded-full bg-white px-4 py-2 text-sm text-[#a58f7b] shadow-sm">← 返回找吃的</Link>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {DISEASES.map(d => (
            <button key={d.v} onClick={() => setDisease(d.v)} className={`choice-chip rounded-full px-4 py-2 text-sm ${disease === d.v ? "border border-[#b9dfc1] bg-[#ddefe0] text-[#4b3f3a]" : "border border-[#e5ddd8] bg-white text-[#8a7f7a]"}`}>{disease === d.v ? "✓ " : ""}{d.l}</button>
          ))}
        </div>

        <div className="segmented-control flex rounded-full bg-[#fff7ed] p-1">
          {([["check", "能不能吃"], ["label", "隐形盐侦探"], ["table", "一桌菜&点餐"]] as const).map(([k, l]) => (
            <button key={k} onClick={() => setTab(k)} className={`flex-1 rounded-full py-2.5 text-sm font-semibold transition ${tab === k ? "bg-[#ddefe0] text-[#4b3f3a] shadow-sm" : "text-[#a58f7b]"}`}>{l}</button>
          ))}
        </div>

        {tab === "check" && (
          <div className="surface-card p-5 sm:p-6 space-y-4">
            <p className="text-sm text-[#8a7f7a]">输入一种食物，告诉你「能吃、吃多少、约几口」。</p>
            <div className="flex gap-2">
              <input value={foodName} onChange={e => { setFoodName(e.target.value); setCheckResult(null); }} onKeyDown={e => e.key === "Enter" && doCheck()}
                placeholder="例如：西瓜、榴莲、粥、红薯…" className="form-field h-12 min-w-0 flex-1 rounded-xl border px-4 text-[#4b3f3a]" />
              <VoiceInput onResult={t => { setFoodName(spokenMeal(t).dish); setCheckResult(null); }} />
              <button onClick={() => doCheck()} disabled={checking} className="shrink-0 rounded-full bg-[#b9dfc1] px-5 font-semibold text-[#4b3f3a] disabled:opacity-50">{checking ? "查…" : "查一下"}</button>
            </div>
            {checkResult && (
              <div className="rounded-2xl bg-[#fffaf6] p-5 space-y-2">
                {checkResult.found ? (
                  <>
                    <p className="text-lg font-semibold text-[#4b3f3a]">✅ 可以吃，但建议不超过 <span className="text-[#d6925e]">{checkResult.portionG} g</span>（约 {checkResult.bites} 口）</p>
                    <p className="text-xs text-[#8a7f7a]">每 100g：碳水 {checkResult.per100.carbs ?? "—"}g · 钠 {checkResult.per100.sodium ?? "—"}mg · 热量 {checkResult.per100.calories ?? "—"}kcal{checkResult.gi ? ` · GI ${checkResult.gi}` : ""}</p>
                    <p className="text-sm leading-6 text-[#6f625c]">{checkResult.reason}</p>
                  </>
                ) : <p className="text-sm text-[#a86f7d]">{checkResult.reason}</p>}
                <Link href={`/cook?dish=${encodeURIComponent(foodName)}`} className="inline-block text-xs font-medium text-[#609dbb] hover:underline">去学这道菜的治疗性做法 →</Link>
                {checkResult.found && recordPanel(() => insertMeal(checkResult.name, checkResult.portionG, checkResult.per100.carbs, checkResult.per100.sodium, checkResult.per100.calories, checkResult.estimated), "记到今天")}
              </div>
            )}
          </div>
        )}

        {tab === "label" && (
          <div className="surface-card p-5 sm:p-6 space-y-4">
            <p className="text-sm text-[#8a7f7a]">拍下包装背面的「营养成分表 / 配料表」，帮你读全数值、揪出隐形盐糖和添加剂，并给出结论。</p>
            <input type="file" accept="image/*" capture="environment" className="hidden" ref={labelInputRef} onChange={onLabelFile} />
            <button onClick={() => labelInputRef.current?.click()} className="w-full rounded-3xl border-2 border-dashed border-[#c9dfce] bg-[#f5fbf5] px-6 py-10 text-center text-sm font-medium text-[#6f9075] hover:bg-[#eef7ef]">
              <span className="mb-2 block text-3xl">🏷️</span>{labelImg ? "重新选择图片" : "点击拍营养标签"}
            </button>
            {labelImg && <Image unoptimized width={800} height={480} src={labelImg} alt="标签预览" className="h-48 w-full rounded-2xl object-cover" />}
            {labelImg && <button onClick={detectLabel} disabled={labelLoading} className="w-full rounded-full bg-[#b9dfc1] py-3.5 font-semibold text-[#4b3f3a] disabled:opacity-50">{labelLoading ? "正在识别…" : "识别营养标签"}</button>}
            {labelError && <p className="text-sm text-error">{labelError}</p>}
            {labelResult && (
              <div className="space-y-3 text-sm">
                {labelResult.verdict && <div className="rounded-2xl bg-[#fff0df] px-4 py-3 font-semibold text-[#7d644f]">💡 {labelResult.verdict}</div>}
                <div className="rounded-2xl bg-[#fffaf6] p-4">
                  <p className="mb-2 font-semibold text-[#4b3f3a]">营养成分（{labelResult.per ?? "每100g/每份"}）</p>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[#6f625c] sm:grid-cols-3">
                    {([["能量", labelResult.energy_kcal, "kcal"], ["蛋白质", labelResult.protein_g, "g"], ["脂肪", labelResult.fat_g, "g"], ["饱和脂肪", labelResult.saturated_fat_g, "g"], ["碳水", labelResult.carbs_g, "g"], ["糖", labelResult.sugar_g, "g"], ["钠", labelResult.sodium_mg, "mg"]] as const).map(([label, v, unit]) => (
                      <p key={label}>{label}：<strong>{v == null ? "未标注" : `${v} ${unit}`}</strong></p>
                    ))}
                  </div>
                  {labelResult.serving_g != null && labelResult.sodium_mg != null && (
                    <p className="mt-2 text-xs text-[#8a7f7a]">每份约 {labelResult.serving_g} g，钠约 {Math.round(labelResult.sodium_mg * labelResult.serving_g / 100)} mg，约占每日参考（2000 mg）的 {Math.round(labelResult.sodium_mg * labelResult.serving_g / 100 / 2000 * 100)}%。</p>
                  )}
                </div>
                {labelResult.ingredient_risks && labelResult.ingredient_risks.length > 0 && (
                  <div className="rounded-xl bg-[#ffe1e8] px-4 py-3">
                    <p className="font-semibold text-[#a86f7d]">⚠️ 配料表里的隐形盐/糖/添加剂</p>
                    <ul className="mt-1 space-y-1 text-[#a86f7d]">{labelResult.ingredient_risks.map((t, i) => <li key={i}>· {t}</li>)}</ul>
                  </div>
                )}
                {labelResult.tips && labelResult.tips.length > 0 && (
                  <div className="rounded-xl bg-[#eef7ef] px-4 py-3">
                    <p className="font-semibold text-[#5c7b63]">建议</p>
                    <ul className="mt-1 space-y-1 text-[#5c7b63]">{labelResult.tips.map((t, i) => <li key={i}>· {t}</li>)}</ul>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {tab === "table" && (
          <div className="surface-card p-5 sm:p-6 space-y-4">
            <p className="text-sm text-[#8a7f7a]">列出桌上/菜单上的菜，告诉你能吃多少，并生成外卖点餐备注。</p>
            <div className="flex gap-2">
              <input value={tableInput} onChange={e => setTableInput(e.target.value)} onKeyDown={e => { if (e.key === "Enter") addTableInput(); }}
                placeholder="例如：红烧肉、清蒸鱼、米饭、炒青菜" className="form-field h-12 min-w-0 flex-1 rounded-xl border px-4 text-[#4b3f3a]" />
              <VoiceInput onResult={t => setTableDishes(prev => [...new Set([...prev, ...splitFoods(t)])].slice(0, 10))} />
              <button onClick={addTableInput} disabled={!tableInput.trim()} className="shrink-0 rounded-full bg-white px-4 text-sm font-semibold text-[#766b65] shadow-sm disabled:opacity-50">添加</button>
            </div>
            {tableDishes.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-[#fffaf6] p-3">
                <span className="text-xs text-[#a58f7b]">已列 {tableDishes.length} 道：</span>
                {tableDishes.map(d => <button key={d} onClick={() => { setTableDishes(tableDishes.filter(x => x !== d)); setTableResults([]); }} className="rounded-full bg-[#ddefe0] px-3 py-1 text-sm text-[#4b3f3a]">{d} ✕</button>)}
              </div>
            )}
            <button onClick={doTable} disabled={tableLoading || !tableDishes.length} className="w-full rounded-full bg-[#b9dfc1] py-3.5 font-semibold text-[#4b3f3a] disabled:opacity-50">{tableLoading ? "计算中…" : "算一算每样吃多少"}</button>
            {tableResults.length > 0 && (
              <div className="space-y-2">
                {tableResults.map(({ name, r }) => (
                  <div key={name} className="rounded-xl border border-[#eee6df] bg-white px-4 py-3 text-sm">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-[#4b3f3a]">{name}</span>
                      <span className="text-[#d6925e]">{r.found ? `≤ ${r.portionG} g（约 ${r.bites} 口）` : "未收录"}</span>
                    </div>
                    {r.found && <p className="mt-0.5 text-xs text-[#8a7f7a]">{r.gi ? `GI ${r.gi} · ` : ""}每100g 碳水 {r.per100.carbs ?? "—"}g · 钠 {r.per100.sodium ?? "—"}mg</p>}
                  </div>
                ))}
                <div className="rounded-2xl bg-[#fff0df] px-4 py-3 text-sm text-[#7d644f]">
                  <p className="font-semibold">按上限吃，整桌约：碳水 {Math.round(tableTotals.carbs)} g · 钠 {Math.round(tableTotals.sodium)} mg · 热量 {Math.round(tableTotals.calories)} kcal</p>
                  <p className="mt-1 text-xs leading-5">怎么吃：{tableAdvice}</p>
                </div>
                <button onClick={copyNote} className="w-full rounded-full bg-[#ffd3a6] py-3 font-semibold text-[#4b3f3a]">📋 复制外卖点餐备注</button>
                {tableResults.some(({ r }) => r.found) && recordPanel(recordTable, "把整桌记到今天")}
              </div>
            )}
          </div>
        )}

        <p className="px-1 text-xs text-[#a58f7b]">份量建议为日常参考，非医疗处方；用药与治疗请遵医嘱。</p>
      </div>
    </main>
  );
}

export default function CheckPageWrapper() {
  return <Suspense fallback={<div className="min-h-screen flex items-center justify-center text-gray-500">加载中...</div>}><CheckPage /></Suspense>;
}
