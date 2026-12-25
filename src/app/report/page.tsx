"use client";

import { useState, useEffect, useRef, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { round, localDate, validDate } from "@/lib/recommendation";
import { METRIC_LABELS, METRIC_UNITS, FAST_SUGAR, type MetricType } from "@/lib/health";
import { toPng } from 'html-to-image';

type Report = {
  startDate: string; endDate: string; carbLimit: number; sodiumLimit: number; disease: string;
  days: { date: string; carbs: number; sodium: number; count: number }[];
  recordedDays: number; overCarbDays: number; overSodiumDays: number; totalMeals: number;
  problemFoods: { name: string; carbs: number; sodium: number }[];
  summary: string; metricsTableExists: boolean;
  metricsDigest: {
    latestGlucose: { value: number; type: string; status: { level: string; text: string } } | null;
    latestBp: { systolic: number; diastolic: number; status: { level: string; text: string } } | null;
    lowCount: number;
  };
};

function ReportPage() {
  const router = useRouter();
  const fromDate = useSearchParams().get("fromDate");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [report, setReport] = useState<Report | null>(null);

  // 指标记录表单
  const [mType, setMType] = useState<MetricType>("fasting_glucose");
  const [mValue, setMValue] = useState("");
  const [mValue2, setMValue2] = useState("");
  const [mDate, setMDate] = useState(localDate());
  const [savingMetric, setSavingMetric] = useState(false);
  const [metricMsg, setMetricMsg] = useState("");
  const reportRef = useRef<HTMLDivElement>(null);
  const [exporting, setExporting] = useState(false);

  const exportImage = async () => {
    const node = reportRef.current;
    if (!node) return;
    setExporting(true);
    try {
      const dataUrl = await toPng(node, {
        cacheBust: true,
        pixelRatio: 2,
        backgroundColor: '#fff7ed',
        filter: (n) => !(n.dataset && n.dataset.noexport),
      });
      const a = document.createElement('a');
      a.download = `复诊报告-${report?.endDate ?? 'report'}.png`;
      a.href = dataUrl;
      a.click();
    } catch {
      alert('导出图片失败，请稍后重试。');
    } finally {
      setExporting(false);
    }
  };

  const load = async (token: string) => {
    setLoading(true); setError("");
    try {
      const res = await fetch("/api/report", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` } });
      const data = await res.json();
      if (!res.ok || data.error) { setError(data.error || "生成失败，请重试。"); return; }
      setReport(data);
    } catch { setError("网络错误，请重试。"); } finally { setLoading(false); }
  };

  useEffect(() => {
    const init = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { router.push("/login"); return; }
      await load(session.access_token);
    };
    init();
  }, [router]);

  const saveMetric = async () => {
    const v = Number(mValue);
    if (!v || v <= 0) { setMetricMsg("请填写有效数值。"); return; }
    setSavingMetric(true); setMetricMsg("");
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const row: Record<string, unknown> = { user_id: user.id, metric_type: mType, value: v, measured_at: mDate };
      if (mType === "blood_pressure") {
        const v2 = Number(mValue2);
        if (!v2 || v2 <= 0) { setMetricMsg("请填写舒张压（低压）。"); setSavingMetric(false); return; }
        row.value2 = v2;
      }
      const { error } = await supabase.from("health_metrics").insert(row);
      if (error) {
        setMetricMsg(error.message.includes("does not exist") || error.message.includes("关系") || error.message.includes("relation")
          ? "健康指标表还没建。请先在 Supabase SQL Editor 运行 sql/health_metrics.sql，再回来记录。"
          : "保存失败，请重试。");
        return;
      }
      setMValue(""); setMValue2("");
      setMetricMsg("✅ 已记录，报告将自动更新。");
      const { data: { session } } = await supabase.auth.getSession();
      if (session) load(session.access_token);
    } catch { setMetricMsg("保存失败，请重试。"); } finally { setSavingMetric(false); }
  };

  if (loading) return <div className="min-h-screen flex items-center justify-center text-gray-500">正在生成复诊报告…</div>;

  return (
    <main className="page-shell flex min-h-screen flex-col items-center px-4 py-8 sm:px-6 sm:py-12">
      <div className="w-full max-w-2xl space-y-6">
        <div className="flex items-start justify-between gap-3 px-1">
          <div>
            <p className="mb-2 text-sm font-medium tracking-wide text-[#a58f7b]">SHANDAI · 复诊助手</p>
            <h1 className="text-3xl font-semibold tracking-tight text-[#4b3f3a]">复诊报告</h1>
            <p className="mt-3 text-sm leading-6 text-[#8a7f7a]">把近两周饮食和指标整理成一页，就诊时截图给医生看。</p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {report && <button onClick={exportImage} disabled={exporting} className="surface-link border bg-white px-3 text-sm disabled:opacity-50">📷 {exporting ? "生成中…" : "导出图片"}</button>}
            <Link href={validDate(fromDate) ? `/daily?date=${fromDate}` : "/"} className="surface-link border bg-white px-3 text-sm">
              {validDate(fromDate) ? "返回饮食日记" : "返回首页"}
            </Link>
          </div>
        </div>

        {error && <p role="alert" className="rounded-2xl bg-[#ffe1e8] px-4 py-3 text-sm text-[#a86f7d]">{error}</p>}

        {report && (
          <div ref={reportRef} className="space-y-6">
            <section className="surface-card p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold text-[#4b3f3a]">📋 饮食小结（{report.startDate} ~ {report.endDate}）</h2>
                <span className="rounded-full bg-[#eef7ef] px-3 py-1 text-xs text-[#67866d]">{report.disease === "none" ? "日常健康" : report.disease === "diabetes" ? "控糖" : report.disease === "hypertension" ? "低钠" : "控糖+低钠"}</span>
              </div>
              <p className="rounded-2xl bg-[#fff7ed] px-4 py-3 text-sm leading-7 text-[#6d5543]">{report.summary}</p>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-2xl bg-[#fffaf6] p-3 text-center"><p className="text-2xl font-semibold text-[#4b3f3a]">{report.recordedDays}</p><p className="text-xs text-[#8a7f7a]">记录天数</p></div>
                <div className="rounded-2xl bg-[#fffaf6] p-3 text-center"><p className="text-2xl font-semibold text-[#d6925e]">{report.overCarbDays}</p><p className="text-xs text-[#8a7f7a]">碳水超标天数</p></div>
                <div className="rounded-2xl bg-[#fffaf6] p-3 text-center"><p className="text-2xl font-semibold text-[#7fa88a]">{report.overSodiumDays}</p><p className="text-xs text-[#8a7f7a]">钠超标天数</p></div>
                <div className="rounded-2xl bg-[#fffaf6] p-3 text-center"><p className="text-2xl font-semibold text-[#4b3f3a]">{report.totalMeals}</p><p className="text-xs text-[#8a7f7a]">总记录条数</p></div>
              </div>
            </section>

            <section className="surface-card p-5 sm:p-6 space-y-4">
              <h2 className="text-lg font-semibold text-[#4b3f3a]">🩺 健康指标</h2>
              {!report.metricsTableExists && (
                <p className="rounded-2xl bg-[#fff0df] px-4 py-3 text-sm text-[#9a775c]">健康指标表尚未创建，暂时无法记录血糖/血压。请先在 Supabase 运行 <code className="font-mono text-xs">sql/health_metrics.sql</code>。</p>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-2xl bg-[#eef7ef] p-4">
                  <p className="text-xs font-semibold text-[#67866d]">最近血糖</p>
                  {report.metricsDigest.latestGlucose ? (
                    <p className="mt-1 text-sm text-[#4b3f3a]"><strong>{report.metricsDigest.latestGlucose.value}</strong> mmol/L · {report.metricsDigest.latestGlucose.status.text}</p>
                  ) : <p className="mt-1 text-sm text-[#8a7f7a]">未记录</p>}
                </div>
                <div className="rounded-2xl bg-[#fff0df] p-4">
                  <p className="text-xs font-semibold text-[#9a775c]">最近血压</p>
                  {report.metricsDigest.latestBp ? (
                    <p className="mt-1 text-sm text-[#4b3f3a]"><strong>{report.metricsDigest.latestBp.systolic}/{report.metricsDigest.latestBp.diastolic}</strong> mmHg · {report.metricsDigest.latestBp.status.text}</p>
                  ) : <p className="mt-1 text-sm text-[#8a7f7a]">未记录</p>}
                </div>
              </div>
              {report.metricsDigest.lowCount > 0 && (
                <p className="rounded-2xl bg-[#ffe1e8] px-4 py-3 text-sm font-semibold text-[#a86f7d]">⚠️ 近两周有 {report.metricsDigest.lowCount} 次血糖偏低记录，请随身携带快糖并告知医生。</p>
              )}
              {report.metricsTableExists && (
                <div data-noexport className="rounded-2xl border border-[#eee6df] bg-white p-4 space-y-3">
                  <p className="text-sm font-semibold text-[#4b3f3a]">记录一次指标</p>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <select value={mType} onChange={e => setMType(e.target.value as MetricType)} className="form-field h-11 rounded-xl border px-3 text-[#4b3f3a]">
                      {(Object.keys(METRIC_LABELS) as MetricType[]).map(k => <option key={k} value={k}>{METRIC_LABELS[k]}</option>)}
                    </select>
                    <input type="number" step="0.1" placeholder={mType === "blood_pressure" ? "收缩压(高压)" : METRIC_UNITS[mType]} value={mValue} onChange={e => setMValue(e.target.value)} className="form-field h-11 rounded-xl border px-3 text-[#4b3f3a]" />
                    {mType === "blood_pressure" && <input type="number" placeholder="舒张压(低压)" value={mValue2} onChange={e => setMValue2(e.target.value)} className="form-field h-11 rounded-xl border px-3 text-[#4b3f3a]" />}
                  </div>
                  <div className="flex items-center gap-3">
                    <input type="date" value={mDate} onChange={e => setMDate(e.target.value)} className="form-field h-11 rounded-xl border px-3 text-[#4b3f3a]" />
                    <button onClick={saveMetric} disabled={savingMetric} className="shrink-0 rounded-full bg-[#b9dfc1] px-5 py-2.5 font-semibold text-[#4b3f3a] disabled:opacity-50">{savingMetric ? "保存中…" : "保存"}</button>
                  </div>
                  {metricMsg && <p className="text-xs text-[#8a7f7a]">{metricMsg}</p>}
                </div>
              )}
            </section>

            <section className="surface-card p-5 sm:p-6 space-y-3">
              <h2 className="text-lg font-semibold text-[#4b3f3a]">🍬 低血糖口袋方案（15g 快糖）</h2>
              <p className="text-xs text-[#8a7f7a]">感觉心慌、手抖、出冷汗、头晕时，先测血糖；若低于 3.9 mmol/L，立即补 15g 快糖，15 分钟后再测。</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {FAST_SUGAR.map(s => (
                  <div key={s.name} className="rounded-xl bg-[#fffaf6] px-3 py-2 text-sm"><span className="font-semibold text-[#4b3f3a]">{s.name}</span> <span className="text-[#8a7f7a]">· {s.amount}</span></div>
                ))}
              </div>
            </section>

            <section className="surface-card p-5 sm:p-6 space-y-3">
              <h2 className="text-lg font-semibold text-[#4b3f3a]">🥘 近两周钠/碳水较高的菜</h2>
              {report.problemFoods.length === 0 ? <p className="text-sm text-[#8a7f7a]">暂无记录。</p> : report.problemFoods.map((f, i) => (
                <div key={i} className="flex items-center justify-between rounded-xl bg-[#fffaf6] px-4 py-2.5 text-sm">
                  <span className="text-[#4b3f3a]">{f.name}</span>
                  <span className="text-xs text-[#8a7f7a]">碳水 {round(f.carbs)}g · 钠 {round(f.sodium)}mg</span>
                </div>
              ))}
            </section>

            <p className="px-1 text-xs text-[#a58f7b]">本报告为日常饮食参考，不构成医疗诊断；用药与治疗请遵医嘱。</p>
            <div data-noexport className="flex flex-wrap gap-2">
              <Link href="/check" className="rounded-full bg-[#ffd3a6] px-4 py-2.5 text-sm font-semibold text-[#4b3f3a]">🔍 能不能吃 · 快查</Link>
              <Link href="/daily" className="rounded-full bg-white px-4 py-2.5 text-sm font-semibold text-[#8a7f7a] shadow-sm">📅 去记饮食</Link>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}

export default function ReportPageWrapper() {
  return <Suspense fallback={<div className="min-h-screen flex items-center justify-center text-gray-500">加载中...</div>}><ReportPage /></Suspense>;
}
