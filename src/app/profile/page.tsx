"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Install from "../install";
import Link from "next/link";
import { supabase } from "@/lib/supabase";

export default function ProfilePage() {
  const router = useRouter();
  const [disease, setDisease] = useState("none");
  const [carbLimit, setCarbLimit] = useState(250);
  const [sodiumLimit, setSodiumLimit] = useState(2000);
  const [isLoading, setIsLoading] = useState(true);
  const [hypoMeds, setHypoMeds] = useState(false);
  const [largeText, setLargeText] = useState(false);
    const [highContrast, setHighContrast] = useState(false);
  const [displayReady, setDisplayReady] = useState(false);
  const [heightCm, setHeightCm] = useState("");
  const [weightKg, setWeightKg] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [activityLevel, setActivityLevel] = useState("中");
  const [sleepHours, setSleepHours] = useState("");
  const [sleepQuality, setSleepQuality] = useState("一般");
  const [mood, setMood] = useState("平稳");
  const [stressLevel, setStressLevel] = useState("");

  useEffect(() => {
    const fetchProfile = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        router.push("/login");
        return;
      }

      try { setHypoMeds(JSON.parse(localStorage.getItem("shandai:meds") ?? '{"hypo":false}').hypo === true); } catch { /* ignore */ }
      try { setLargeText(localStorage.getItem("shandai:largeText") === "1"); } catch { /* ignore */ }
      try { setHighContrast(localStorage.getItem("shandai:highContrast") === "1"); } catch { /* ignore */ }
      setDisplayReady(true);
      const { data } = await supabase.from("profiles").select("*").eq("id", user.id).single();
      if (data) {
        setDisease(data.disease || "none");
        setCarbLimit(Number(data.carb_limit) || 250);
        setSodiumLimit(Number(data.sodium_limit) || 2000);
        setHeightCm(data.height_cm == null ? "" : String(data.height_cm));
        setWeightKg(data.weight_kg == null ? "" : String(data.weight_kg));
        setBirthDate(data.birth_date ?? "");
      }
      setIsLoading(false);
    };
    fetchProfile();
  }, [router]);

  // 无障碍设置立即生效并持久化
  useEffect(() => {
    if (!displayReady) return;
    document.documentElement.classList.toggle("text-larger", largeText);
    document.documentElement.classList.toggle("high-contrast", highContrast);
    try { localStorage.setItem("shandai:largeText", largeText ? "1" : "0"); localStorage.setItem("shandai:highContrast", highContrast ? "1" : "0"); } catch { /* ignore */ }
  }, [largeText, highContrast, displayReady]);

  const saveMeds = (hypo: boolean) => {
    setHypoMeds(hypo);
    try { localStorage.setItem("shandai:meds", JSON.stringify({ hypo })); } catch { /* ignore */ }
  };

  const handleDiseaseChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    setDisease(val);
    if (val === "diabetes") { setCarbLimit(130); setSodiumLimit(2000); }
    else if (val === "hypertension") { setCarbLimit(250); setSodiumLimit(1500); }
    else if (val === "both") { setCarbLimit(130); setSodiumLimit(1500); }
    else { setCarbLimit(250); setSodiumLimit(2000); }
  };

  const saveLifestyle = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { router.push('/login'); return; }
    const hours = sleepHours ? Number(sleepHours) : null;
    const stress = stressLevel ? Number(stressLevel) : null;
    if (hours !== null && (!Number.isFinite(hours) || hours < 0 || hours > 24) || stress !== null && (!Number.isFinite(stress) || stress < 0 || stress > 10)) {
      alert('请填写有效的睡眠时长和压力等级。'); return;
    }
    const { error } = await supabase.from('lifestyle_logs').insert({ user_id: user.id, activity_level: activityLevel, sleep_hours: hours, sleep_quality: sleepQuality, mood, stress_level: stress });
    if (error) { alert('生活记录表尚未创建，请先运行 sql/lifestyle_context.sql。'); return; }
    alert('今日生活状态已记录，下一次推荐会参考。');
  };

  const handleSave = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { router.push('/login'); return; }
      if (![carbLimit, sodiumLimit].every(n => Number.isFinite(n) && n > 0)) {
        alert('请填写大于零的每日参考量。'); return;
      }

            const { error } = await supabase.from("profiles").upsert({
        id: user.id,
        disease,
        carb_limit: carbLimit,
        sodium_limit: sodiumLimit,
        height_cm: heightCm ? Number(heightCm) : null,
        weight_kg: weightKg ? Number(weightKg) : null,
        birth_date: birthDate || null,
      });

      if (error) throw error;

      localStorage.setItem("carb_limit", carbLimit.toString());
      localStorage.setItem("sodium_limit", sodiumLimit.toString());
      localStorage.setItem("has_profile", "true"); // 标记档案已填

      alert("✅ 健康档案已保存！");
      router.push("/");
      router.refresh();
    } catch {
      alert("保存失败，请重试");
    }
  };

  if (isLoading) return <div className="min-h-screen flex items-center justify-center text-gray-500">加载中...</div>;

  return (
    <main className="page-shell flex min-h-screen flex-col items-center px-4 py-8 sm:px-6 sm:py-12">
          <div className="w-full max-w-2xl">
            <div className="mb-7 flex items-start justify-between gap-4 px-1">
              <div>
                <h1 className="text-3xl font-semibold tracking-tight text-[#4b3f3a] sm:text-4xl">我的饮食档案</h1>
              </div>
              <Link href="/" className="shrink-0 rounded-full bg-white px-4 py-2 text-sm text-[#a58f7b] shadow-sm">← 返回</Link>
            </div>
            <nav aria-label="档案快捷入口" className="mb-5 flex flex-wrap gap-2">
              <Link href="#lifestyle" className="surface-link border bg-white px-3 text-sm">记今天的状态</Link>
              <Link href="/preferences" className="surface-link border bg-white px-3 text-sm">改口味偏好</Link>
              <Link href="/family" className="surface-link border bg-white px-3 text-sm">家庭厨房工具</Link>
            </nav>
            <div className="relative rounded-3xl bg-white p-6 shadow-sm sm:p-8">
              <div className="mb-8 rounded-2xl bg-[#fff7ed] p-5">
                <h2 className="text-lg font-semibold text-[#4b3f3a]">当前饮食关注点</h2>
                <p className="mt-1 text-sm text-[#8a7f7a]">选择适合自己的日常参考，不必追求完美。</p>
              </div>
              <div>
              <label className="mb-3 block text-sm font-medium text-[#6f625c]">你目前更关注哪方面？</label>
              <select value={disease} onChange={handleDiseaseChange} className="h-12 w-full rounded-xl border border-[#e5ddd8] bg-[#fffdfa] px-4 text-[#4b3f3a] outline-none focus:border-[#b9dfc1] focus:ring-4 focus:ring-[#ddefe0]">
                <option value="none">日常健康饮食</option>
                <option value="diabetes">控糖饮食</option>
                <option value="hypertension">低钠饮食</option>
                <option value="both">控糖 + 低钠饮食</option>
              </select>
              </div>
              <div className="mt-7 grid grid-cols-1 gap-5 sm:grid-cols-2">
                <div className="rounded-2xl bg-[#eef7ef] p-5">
                  <label className="mb-3 block text-sm font-medium text-[#6f625c]">每日碳水参考值</label>
                  <input type="number" value={carbLimit} onChange={(e) => setCarbLimit(Number(e.target.value))} className="h-12 w-full rounded-xl border border-[#dce8de] bg-white px-4 text-[#4b3f3a] outline-none focus:border-[#b9dfc1] focus:ring-4 focus:ring-[#ddefe0]" />
                  <span className="mt-2 block text-xs text-[#8a7f7a]">克 / 天</span>
                </div>
                <div className="rounded-2xl bg-[#fff4e9] p-5">
                  <label className="mb-3 block text-sm font-medium text-[#6f625c]">每日钠参考值</label>
                  <input type="number" value={sodiumLimit} onChange={(e) => setSodiumLimit(Number(e.target.value))} className="h-12 w-full rounded-xl border border-[#eee0d1] bg-white px-4 text-[#4b3f3a] outline-none focus:border-[#d8b795] focus:ring-4 focus:ring-[#fff0df]" />
                  <span className="mt-2 block text-xs text-[#8a7f7a]">毫克 / 天</span>
                </div>
              </div>
              <p className="mt-5 rounded-xl bg-[#fffaf6] px-4 py-3 text-xs leading-5 text-[#8a7f7a]">用于帮你估算每餐的合理份量，仅作饮食参考。</p>

              <div id="lifestyle" className="mt-6 scroll-mt-4 rounded-2xl bg-[#f1f5f9] p-5">
                <h2 className="text-sm font-semibold text-[#4b3f3a]">身体与生活状态</h2>
                <p className="mt-1 text-xs leading-5 text-[#8a7f7a]">这些信息只用于调整推荐侧重点，不会改变已设定的碳水和钠上限。</p>
                <div className="mt-4 grid grid-cols-2 gap-3">
                  <label className="text-xs text-[#6f625c]">身高（cm）<input type="number" min="80" max="250" value={heightCm} onChange={e => setHeightCm(e.target.value)} className="form-field mt-1 h-11 w-full rounded-xl border px-3" /></label>
                  <label className="text-xs text-[#6f625c]">体重（kg）<input type="number" min="20" max="400" value={weightKg} onChange={e => setWeightKg(e.target.value)} className="form-field mt-1 h-11 w-full rounded-xl border px-3" /></label>
                  <label className="text-xs text-[#6f625c]">
                    出生日期
                    <span className="relative mt-1 block">
                      <input
                        type="date"
                        aria-label="出生日期"
                        value={birthDate}
                        onChange={e => setBirthDate(e.target.value)}
                        style={!birthDate ? { color: 'transparent' } : undefined}
                        className="form-field h-11 w-full rounded-xl border px-3"
                      />
                      {!birthDate && <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-[#8a7f7a]">请选择出生日期</span>}
                    </span>
                  </label>
                  <label className="text-xs text-[#6f625c]">运动量<select value={activityLevel} onChange={e => setActivityLevel(e.target.value)} className="form-field mt-1 h-11 w-full rounded-xl border px-3"><option>久坐</option><option>低</option><option>中</option><option>中高</option><option>高</option></select></label>
                  <label className="text-xs text-[#6f625c]">睡眠时长（小时）<input type="number" min="0" max="24" step="0.5" value={sleepHours} onChange={e => setSleepHours(e.target.value)} className="form-field mt-1 h-11 w-full rounded-xl border px-3" /></label>
                  <label className="text-xs text-[#6f625c]">睡眠质量<select value={sleepQuality} onChange={e => setSleepQuality(e.target.value)} className="form-field mt-1 h-11 w-full rounded-xl border px-3"><option>好</option><option>一般</option><option>差</option></select></label>
                  <label className="text-xs text-[#6f625c]">情绪<select value={mood} onChange={e => setMood(e.target.value)} className="form-field mt-1 h-11 w-full rounded-xl border px-3"><option>平稳</option><option>愉快</option><option>焦虑</option><option>紧张</option><option>压力大</option><option>低落</option></select></label>
                  <label className="text-xs text-[#6f625c]">压力等级（0-10）<input type="number" min="0" max="10" value={stressLevel} onChange={e => setStressLevel(e.target.value)} className="form-field mt-1 h-11 w-full rounded-xl border px-3" /></label>
                </div>
                <button type="button" onClick={saveLifestyle} className="mt-4 rounded-full bg-white px-4 py-2.5 text-sm font-semibold text-[#4b3f3a] shadow-sm">记录今日状态</button>
              </div>

              <div className="mt-6 rounded-2xl bg-[#fff4f6] p-5">
                <p className="text-sm font-semibold text-[#4b3f3a]">💊 用药与低血糖</p>
                <label className="mt-3 flex items-center gap-2 text-sm text-[#6f625c]">
                  <input type="checkbox" checked={hypoMeds} onChange={e => saveMeds(e.target.checked)} className="h-4 w-4" />
                  我使用胰岛素或格列类（磺脲类）降糖药（易引起低血糖）
                </label>
                <p className="mt-2 text-xs leading-5 text-[#a86f7d]">勾选后，当你某餐碳水偏少时会提醒你测血糖、备快糖。非医疗建议。</p>
              </div>

              <div className="mt-6 rounded-2xl bg-[#eef2f7] p-5">
                <p className="text-sm font-semibold text-[#4b3f3a]">♿ 无障碍</p>
                <div className="mt-3 flex flex-wrap gap-3">
                  <button onClick={() => setLargeText(!largeText)} className={`rounded-full px-4 py-2 text-sm ${largeText ? "bg-[#b9dfc1] text-[#4b3f3a]" : "border border-[#e5ddd8] bg-white text-[#8a7f7a]"}`}>{largeText ? "✓ " : ""}大字号</button>
                  <button onClick={() => setHighContrast(!highContrast)} className={`rounded-full px-4 py-2 text-sm ${highContrast ? "bg-[#b9dfc1] text-[#4b3f3a]" : "border border-[#e5ddd8] bg-white text-[#8a7f7a]"}`}>{highContrast ? "✓ " : ""}高对比度</button>
                </div>
              </div>

              <button onClick={handleSave} className="mt-7 w-full rounded-full bg-[#b9dfc1] py-4 text-base font-semibold text-[#4b3f3a] shadow-sm transition hover:bg-[#a8d5b1]">
                保存档案，继续探索
              </button>
              <Install />
              <Link className="surface-link mt-2 text-sm font-semibold" href="/voice-test">测试语音识别 →</Link>
              <button type="button" className="mt-4 block min-h-11 text-sm text-[#766b65]" onClick={async () => {
                const {error} = await supabase.auth.signOut({scope: 'local'});
                if (error) { alert("退出失败，请重试。"); return; }
                try { for (const key of ["has_profile", "tastes", "favorite_foods", "carb_limit", "sodium_limit", "shandai:meds"]) localStorage.removeItem(key); } catch {}
                window.location.replace("/login");
              }}>退出当前账号</button>
            </div>
          </div>
        </main>
  );
}
