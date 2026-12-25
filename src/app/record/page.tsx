"use client";

import Image from "next/image";
import { useState, useRef, Suspense } from "react";
import { supabase } from "@/lib/supabase";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { defaultMealTime, isMealTime, localDate, validDate, numeric, MEAL_TIMES, MEAL_TIME_LABELS, type MealTime } from '@/lib/recommendation';
import { normalizeNutrition, type NutritionDraft } from '@/lib/nutrition-input';
import { spokenMeal } from "@/lib/spoken-food";
import VoiceInput from '@/app/voice-input';

function RecordForm() {
  const searchParams = useSearchParams();
  const today = localDate();
  const requestedDate = searchParams.get('date');
  const [targetDate, setTargetDate] = useState(() => validDate(requestedDate) && requestedDate <= today ? requestedDate : today);
  const [mealTime, setMealTime] = useState<MealTime>(() => {
    const time = searchParams.get('time'); return isMealTime(time) ? time : defaultMealTime();
  });
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);

  // 新增：记录模式（image 或 text）
  const [mode, setMode] = useState<"image" | "text">(() => searchParams.get('dish') ? "text" : "image");

  // 图片相关状态
  const [image, setImage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // 文字相关状态
  const [textFoodName, setTextFoodName] = useState(() => searchParams.get('dish') ?? "");
  // 默认重量改成 200
  const [textWeight, setTextWeight] = useState("200");
  // 分量是否已知 + 描述估算（不知道分量时用语音/文字描述推断）
  const [weightKnown, setWeightKnown] = useState(true);
  const [description, setDescription] = useState("");
  const [estimating, setEstimating] = useState(false);
  const [estimateNote, setEstimateNote] = useState("");
  const [showAdjust, setShowAdjust] = useState(false);
  // 记餐后闭环：满意度 + 餐后血糖
  const [savedMeal, setSavedMeal] = useState<{ id: string; foodName: string; carbs: number; lowGlucose: boolean } | null>(null);
  const [glucoseInput, setGlucoseInput] = useState("");
  const [glucoseMsg, setGlucoseMsg] = useState("");
  const [savingGlucose, setSavingGlucose] = useState(false);

  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<NutritionDraft | null>(null);
  const [estimated, setEstimated] = useState(false);
  // 识别/分析得到的原始营养，作为重量联动换算的固定基准
  const baseNutritionRef = useRef<NutritionDraft | null>(null);
  const journalHref = `/daily?date=${validDate(targetDate) ? targetDate : today}&time=${encodeURIComponent(mealTime)}`;
  const nutritionSource = estimated ? '以下营养含估算值，请核对份量。' : '按菜库数据和本次重量换算。';
  const missingFields = result ? (['weight_g', 'carbs_g', 'sodium_mg', 'calories'] as const)
    .filter(key => result[key] === null).map(key => ({weight_g:'重量',carbs_g:'碳水',sodium_mg:'钠',calories:'热量'}[key])) : [];

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setImage(reader.result as string);
        setResult(null); 
      };
      reader.readAsDataURL(file);
    }
  };

  // 统一的分析提交函数
  const analyzeData = async () => {
    setLoading(true);
    setSaveError('');
    try {
      const bodyData = mode === "image" 
        ? { imageBase64: image }
        : { text: textFoodName, weightG: Number(textWeight) };

      if (mode === "image" && !image) return;
      if (mode === "text" && (!textFoodName || !textWeight)) {
        alert("请填写菜品名称和大概重量！");
        return;
      }

      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(session ? { Authorization: `Bearer ${session.access_token}` } : {}) },
        body: JSON.stringify(bodyData),
      });
      const data = await res.json();
      
      if (!res.ok || data.error) {
        alert(data.error || '营养分析失败，请重试。');
      } else {
        const parsed = normalizeNutrition(data);
        if (!parsed.food_name || !parsed.weight_g) {
          alert('未能识别菜名或重量，请重新分析。');
          return;
        }
        
        setResult(parsed);
        baseNutritionRef.current = parsed;
        setEstimated(data.source !== 'foods' || !weightKnown || mode === 'image');
      }
    } catch {
      setSaveError('营养分析请求失败，请检查网络后重试。');
    } finally {
      setLoading(false);
    }
  };

  // 【核心修改】处理用户的输入修改，加入重量联动逻辑
  const handleResultChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    if (!result) return;

    // 如果修改的是重量，则进行比例换算
    if (name === 'weight_g') {
      const base = baseNutritionRef.current;
      const newWeight = numeric(value);
      // 以识别出的原始营养为基准，按新重量等比例换算（避免用户清空/逐位输入时基准被污染）
      if (newWeight !== null && newWeight > 0 && base && base.weight_g != null && base.weight_g > 0) {
        const ratio = newWeight / base.weight_g;
        const scale = (v: number | null) => v !== null ? Number((v * ratio).toFixed(2)) : null;
        setResult({
          ...result,
          weight_g: newWeight,
          carbs_g: scale(base.carbs_g),
          sodium_mg: scale(base.sodium_mg),
          calories: scale(base.calories),
          protein_g: scale(base.protein_g),
        });
        return;
      }
      // 重量为空或暂时无效时只更新重量，营养保持原样，等有效重量再联动
      setResult({ ...result, weight_g: newWeight });
      return;
    }

    // 其他字段正常修改
    setResult({
      ...result,
      [name]: name === 'food_name' ? value : numeric(value)
    });
  };

  // 按描述估算分量（不知道重量时，用语音/文字描述推断可食部分质量）
  const estimateWeight = async (applyToResult = false) => {
    const desc = description.trim();
    if (!desc) { alert("请先描述一下这道菜（大小、是否油腻、可吃部分多少）。"); return; }
    setEstimating(true); setEstimateNote("");
    try {
      const res = await fetch("/api/estimate-weight", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ description: desc }),
      });
      const data = await res.json();
      if (!res.ok || data.error) { setEstimateNote(data.error || "估算失败，请重试。"); return; }
      const w = numeric(data.weight_g);
      if (applyToResult && result) {
        const base = baseNutritionRef.current;
        const src = base ?? result;
        const oldWeight = src.weight_g;
        if (w !== null && w > 0 && oldWeight != null && oldWeight > 0) {
          const ratio = w / oldWeight;
          const scale = (v: number | null) => v !== null ? Number((v * ratio).toFixed(2)) : null;
          setEstimated(true);
          setResult({ ...result, weight_g: w, carbs_g: scale(src.carbs_g), sodium_mg: scale(src.sodium_mg), calories: scale(src.calories), protein_g: scale(src.protein_g) });
        }
        setEstimateNote(`已按描述调整为约 ${w} g${data.note ? "。" + data.note : ""}（营养数值已按比例联动）`);
      } else {
        if (w !== null) setTextWeight(String(w));
        setEstimateNote(`估算约 ${w} g${data.note ? "。" + data.note : ""}。可继续手动微调。`);
      }
    } catch { setEstimateNote("估算失败，请重试。"); } finally { setEstimating(false); }
  };

  const saveMeal = async () => {
    if (saving || !result) return;
    if (!validDate(targetDate) || targetDate > localDate()) {
      setSaveError('请选择今天或更早的用餐日期。');
      return;
    }
    if ([result.weight_g, result.carbs_g, result.sodium_mg, result.calories].some(v => numeric(v) === null) || result.weight_g === null || result.weight_g <= 0 || !result.food_name.trim()) {
      setSaveError('请填写有效菜名、重量及非负营养数值。'); return;
    }
    setSaving(true); setSaveError('');
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        alert("请先登录！");
        return;
      }

      const { data: inserted, error } = await supabase
        .from('meals')
        .insert([
          {
            user_id: user.id,
            eaten_date: targetDate,
            meal_time: mealTime,
            food_name: result.food_name,
            weight_g: result.weight_g,
            carbs_g: result.carbs_g,
            sodium_mg: result.sodium_mg,
            protein_g: numeric(result.protein_g),
            calories: result.calories,
            ...(estimated ? {nutrition_source: 'estimated'} : {}),
          }
        ])
        .select('id');

      if (error) throw error;
      const carbs = numeric(result.carbs_g) ?? 0;
      let lowGlucose = false;
      try { if (JSON.parse(localStorage.getItem("shandai:meds") ?? '{"hypo":false}').hypo === true && carbs < 30) lowGlucose = true; } catch { /* ignore */ }
      setSavedMeal({ id: inserted?.[0]?.id ?? "", foodName: result.food_name, carbs, lowGlucose });
      
      // 清空状态（不跳转，先做闭环）
      setImage(null);
      setTextFoodName("");
      setTextWeight("200");
      setResult(null);
      setGlucoseInput(""); setGlucoseMsg("");
    } catch (error) {
      const message = error && typeof error === 'object' && 'message' in error ? String(error.message) : '';
      setSaveError(/meal_time|protein_g/.test(message) ? '请先按说明运行“餐时预算_新增字段.sql”，再保存记录。' : '保存失败，请检查网络和数据库权限后重试。');
    } finally {
      setSaving(false);
    }
  };

  const saveGlucose = async () => {
    const v = Number(glucoseInput);
    if (!v || v <= 0) { setGlucoseMsg("请填写有效血糖值"); return; }
    setSavingGlucose(true); setGlucoseMsg("");
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { error } = await supabase.from('health_metrics').insert({ user_id: user.id, metric_type: 'postprandial_glucose', value: v, measured_at: localDate() });
      if (error) { setGlucoseMsg(error.message.includes("does not exist") || error.message.includes("relation") ? "健康指标表还没建，先去 Supabase 运行 health_metrics.sql" : "保存失败，请重试"); return; }
      setGlucoseMsg("✅ 已记录餐后血糖");
      setGlucoseInput("");
    } catch { setGlucoseMsg("保存失败，请重试"); } finally { setSavingGlucose(false); }
  };

  return (
    <main className="page-shell flex min-h-screen flex-col items-center px-4 py-8 sm:px-6 sm:py-12">
          <div className="w-full max-w-2xl">
            <header className="mb-7 px-1">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h1 className="text-3xl font-semibold tracking-tight text-[#4b3f3a]">记录这一餐</h1>
                <Link href={journalHref} className="surface-link border bg-white px-4 text-sm">返回饮食日记</Link>
              </div>
              <p className="mt-3 text-sm leading-6 text-[#8a7f7a]">拍张照片，或者告诉我你吃了什么</p>
            </header>
            <div className="rounded-3xl bg-white p-6 shadow-sm sm:p-8">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block min-w-0 text-sm font-semibold text-[#4b3f3a]">
                  用餐日期
                  <input type="date" required max={today} disabled={saving || Boolean(savedMeal)} value={targetDate}
                    onChange={e => setTargetDate(e.target.value)}
                    className="form-field mt-2 block h-12 w-full min-w-0 rounded-xl border bg-white px-3" />
                </label>
                <div>
                  <label htmlFor="record-meal-time" className="block text-sm font-semibold text-[#4b3f3a]">用餐时段</label>
                  <select id="record-meal-time" disabled={saving || Boolean(savedMeal)} value={mealTime} onChange={e => setMealTime(e.target.value as MealTime)} className="form-field mt-2 h-12 w-full rounded-xl border p-3 bg-white">{MEAL_TIMES.map(time => <option key={time} value={time}>{MEAL_TIME_LABELS[time]}</option>)}</select>
                </div>
              </div>
              {saveError && <p role="alert" className="mt-5 rounded-2xl bg-[#ffe1e8] px-4 py-3 text-sm leading-6 text-[#a86f7d]">{saveError}</p>}

              {savedMeal && (
                <div className="mt-7 space-y-4 rounded-3xl bg-[#eef7ef] p-5 sm:p-6">
                  <h2 className="text-lg font-semibold text-[#4b3f3a]">已记录「{savedMeal.foodName}」</h2>
                  <p className="text-sm text-[#52715a]">{targetDate} · {MEAL_TIME_LABELS[mealTime]}</p>
                  {targetDate === today && savedMeal.lowGlucose && <p className="rounded-2xl bg-[#ffe1e8] px-4 py-3 text-sm leading-6 text-[#a86f7d]">⚠️ 这餐碳水偏少（约 {Math.round(savedMeal.carbs)} g）。你使用易致低血糖的药物，请 2 小时后测血糖，随身备 15g 快糖。</p>}
                  {targetDate === today && <div className="mt-2">
                    <p className="text-sm font-medium text-[#4b3f3a]">记个餐后 2 小时血糖（可选）</p>
                    <div className="mt-2 flex gap-2">
                      <input type="number" step="0.1" placeholder="mmol/L" value={glucoseInput} onChange={e => setGlucoseInput(e.target.value)} className="form-field h-11 w-32 rounded-xl border px-3 text-[#4b3f3a]" />
                      <button onClick={saveGlucose} disabled={savingGlucose} className="rounded-full bg-[#ffd3a6] px-4 py-2 text-sm font-semibold text-[#4b3f3a] disabled:opacity-50">{savingGlucose ? "保存中…" : "保存血糖"}</button>
                    </div>
                    {glucoseMsg && <p className="mt-1 text-xs text-[#8a7f7a]">{glucoseMsg}</p>}
                  </div>}
                  <Link href={journalHref} className="block w-full rounded-full bg-[#b9dfc1] py-3 text-center font-semibold text-[#4b3f3a]">完成，查看这天的记录</Link>
                  <button type="button" onClick={() => {
                    setSavedMeal(null);
                    setSaveError(''); setDescription(''); setEstimateNote(''); setShowAdjust(false); setWeightKnown(true);
                  }} className="w-full rounded-full border bg-white py-3 text-sm font-semibold">继续记一餐</button>
                </div>
              )}

              {!savedMeal && !result && <div className="segmented-control mt-7 flex rounded-full bg-[#fffaf6] p-1"><button onClick={() => setMode("image")} className={`flex-1 rounded-full py-3 text-sm font-semibold transition ${mode === "image" ? "bg-[#eef7ef] text-[#4b3f3a] shadow-sm" : "text-[#766b65]"}`}>📷 拍照识别</button><button onClick={() => setMode("text")} className={`flex-1 rounded-full py-3 text-sm font-semibold transition ${mode === "text" ? "bg-[#b9dfc1] text-[#4b3f3a] shadow-sm" : "text-[#766b65]"}`}>文字或语音</button></div>}
              {!savedMeal && !result && mode === "image" && <div className="mt-7 space-y-5"><input type="file" accept="image/*" capture="environment" className="hidden" ref={fileInputRef} onChange={handleImageChange} /><button onClick={() => fileInputRef.current?.click()} className="w-full rounded-3xl border-2 border-dashed border-line-strong bg-[#fffaf6] px-6 py-12 text-center text-sm font-medium text-[#52715a] transition hover:bg-[#eef7ef]"><span className="mb-3 block text-4xl">🥗</span>{image ? "重新选择图片" : "点击这里拍照或上传图片"}<span className="mt-2 block text-xs font-normal text-[#766b65]">让膳待帮你看看这一餐</span></button>{image && <Image unoptimized width={800} height={480} src={image} alt="预览" className="h-56 w-full rounded-2xl object-cover shadow-sm" />}{image && <button onClick={analyzeData} disabled={loading} className="w-full rounded-full bg-[#b9dfc1] py-4 font-semibold text-[#4b3f3a] disabled:opacity-50">{loading ? "正在认真看这张照片..." : "开始识别营养"}</button>}</div>}
              {!savedMeal && !result && mode === "text" && <div className="mt-7 space-y-5"><div><label className="mb-2 block text-sm font-medium text-[#766b65]">菜品名称</label><div className="flex gap-2"><input type="text" placeholder="可说“米饭两百克”" value={textFoodName} onChange={(e) => setTextFoodName(e.target.value)} onBlur={() => { const parsed=spokenMeal(textFoodName); if(parsed.weight){setTextFoodName(parsed.dish);setTextWeight(String(parsed.weight));setWeightKnown(true);} }} className="form-field h-12 min-w-0 flex-1 rounded-xl border px-4 text-[#4b3f3a]" /><VoiceInput onResult={(t) => {
                const {dish,weight}=spokenMeal(t);
                setTextFoodName(dish);
                setTextWeight(weight ? String(weight) : "");
                setWeightKnown(true);
              }} /></div></div><div><label className="mb-2 block text-sm font-medium text-[#766b65]">这道菜的分量，你知道大概重量吗？</label><div className="segmented-control flex rounded-full bg-[#fffaf6] p-1"><button onClick={() => setWeightKnown(true)} className={`flex-1 rounded-full py-2.5 text-sm font-semibold ${weightKnown ? "bg-[#eef7ef] text-[#4b3f3a]" : "text-[#766b65]"}`}>知道重量</button><button onClick={() => setWeightKnown(false)} className={`flex-1 rounded-full py-2.5 text-sm font-semibold ${!weightKnown ? "bg-[#b9dfc1] text-[#4b3f3a]" : "text-[#766b65]"}`}>不确定</button></div></div>{weightKnown ? <div><label className="mb-2 block text-sm font-medium text-[#766b65]">大概重量（克）</label><input type="number" placeholder="例如：200" value={textWeight} onChange={(e) => setTextWeight(e.target.value)} className="form-field h-12 w-full rounded-xl border px-4 text-[#4b3f3a]" /></div> : <div className="space-y-2"><label className="mb-2 block text-sm font-medium text-[#766b65]">描述一下这道菜（大小、是否油腻、可吃部分多少）</label><div className="flex gap-2"><textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="例如：一盘清炒时蔬，盘子直径约20厘米，看着不油，没有汤和骨头，能吃的部分基本占满盘" className="form-field h-24 min-w-0 flex-1 rounded-xl border px-3 py-2 text-[#4b3f3a]" /><VoiceInput onResult={(t) => setDescription(t)} /></div><button onClick={() => estimateWeight(false)} disabled={estimating} className="w-full rounded-full bg-[#b9dfc1] py-3 text-sm font-semibold text-[#4b3f3a] disabled:opacity-50">{estimating ? "正在估算…" : "🤖 按描述估算分量"}</button>{estimateNote && <p className="text-xs text-[#766b65]">{estimateNote}</p>}</div>}<button onClick={analyzeData} disabled={loading} className="w-full rounded-full bg-[#b9dfc1] py-4 font-semibold text-[#4b3f3a] disabled:opacity-50">{loading ? "正在计算这餐的营养..." : "确认并分析营养"}</button></div>}
              {!savedMeal && result && <div className="mt-7 space-y-5 rounded-3xl bg-[#eef7ef] p-5 sm:p-6"><div><h3 className="text-xl font-semibold text-[#4b3f3a]">看起来很不错，请核对一下</h3><p className="mt-2 text-sm text-[#52715a]">{nutritionSource}</p></div>{missingFields.length > 0 && <p role="status" className="rounded-2xl bg-warning-soft px-4 py-3 text-sm text-warning">以下数值未能自动估算，请手动补充后再保存：{missingFields.join('、')}。</p>}<div><label className="text-sm font-medium text-[#766b65]">菜品名称</label><input type="text" name="food_name" value={result.food_name} onChange={handleResultChange} className="form-field mt-2 h-11 w-full rounded-xl border px-3 text-[#4b3f3a]" /></div><div className="grid grid-cols-2 gap-3">{([['weight_g','重量 (g)'],['calories','热量 (kcal)'],['carbs_g','碳水 (g)'],['sodium_mg','钠 (mg)']]).map(([name,label]) => <div key={name}><label className="text-xs font-medium text-[#766b65]">{label}</label><input type="number" name={name} value={result[name as keyof NutritionDraft] ?? ''} onChange={handleResultChange} className="form-field mt-2 h-11 w-full rounded-xl border px-3 text-[#4b3f3a]" /></div>)}</div><div><button onClick={() => setShowAdjust(!showAdjust)} className="text-xs text-[#52715a] hover:underline">{showAdjust ? "收起" : "分量不确定？按描述调整"}</button>{showAdjust && <div className="mt-2 space-y-2"><div className="flex gap-2"><textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="描述大小、是否油腻、可吃部分多少…" className="form-field h-20 min-w-0 flex-1 rounded-xl border px-3 py-2 text-[#4b3f3a]" /><VoiceInput onResult={(t) => setDescription(t)} /></div><button onClick={() => estimateWeight(true)} disabled={estimating} className="rounded-full bg-[#b9dfc1] px-4 py-2 text-sm font-semibold text-[#4b3f3a] disabled:opacity-50">{estimating ? "估算中…" : "按描述调整分量"}</button>{estimateNote && <p className="text-xs text-[#766b65]">{estimateNote}</p>}</div>}</div><button disabled={saving} onClick={saveMeal} className="w-full rounded-full bg-[#b9dfc1] py-4 font-semibold text-[#4b3f3a] disabled:opacity-50">{saving ? '正在保存…' : '确认并记录这餐'}</button><button onClick={() => setResult(null)} className="w-full text-sm text-[#766b65]">返回重填</button></div>}
            </div>
          </div>
    </main>
  );
}

function RecordRoute() {
  const params = useSearchParams();
  return <RecordForm key={params.toString()} />;
}

export default function RecordPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center text-gray-500">加载中...</div>}>
      <RecordRoute />
    </Suspense>
  );
}
