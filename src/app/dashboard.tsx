"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowRight, CalendarDays, CookingPot, MapPin, NotebookPen, Stethoscope, TrendingUp, Utensils } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { speak } from "@/lib/speech";
import { sumIntake } from "@/lib/intake-summary";
import { localDate, round } from "@/lib/recommendation";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine, ResponsiveContainer } from "recharts";
import type { MouseHandlerDataParam } from "recharts";
import { ShortcutList } from "./app-shortcuts";

const HISTORY_DAYS = 30;
const WINDOW_DAYS = 7;
const LATEST_WINDOW_START = HISTORY_DAYS - WINDOW_DAYS;

const homeShortcuts = [
  { href: "/now", label: "用家里食材找菜", detail: "手边有什么，就用什么", icon: CookingPot },
  { href: "/takeout", label: "附近餐厅和外卖", detail: "看看这一餐可以点什么", icon: MapPin },
  { href: "/prep", label: "安排一周备餐", detail: "选好几餐，列好采购清单", icon: CalendarDays },
  { href: "/report", label: "查看复诊报告", detail: "汇总近两周的饮食和指标", icon: Stethoscope },
];

type ChartPoint = {
  dateKey: string;
  date: string;
  carbs: number | null;
  sodium: number | null;
  hasRecord: boolean;
  recordCount: number;
  carbMissing: boolean;
  sodiumMissing: boolean;
  uncertainMeals: number;
};

type ChartTooltipProps = {
  active?: boolean;
  payload?: Array<{ name?: string; value?: number | null; color?: string }>;
  label?: string;
  coordinate?: { x?: number; y?: number };
};

function dateFromOffset(offset: number) {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() + offset);
  return date;
}

function ChartTooltip({ active, payload, label }: ChartTooltipProps) {
  if (!active || !payload?.length) return null;

  return (
    <div className="chart-tooltip">
      <p className="font-semibold text-foreground">{label}</p>
      {payload.map((entry) => (
        <p key={entry.name} style={{ color: entry.color }}>
          {entry.name}：{entry.value == null ? "无记录" : entry.value.toFixed(2)}
        </p>
      ))}
    </div>
  );
}

export default function Dashboard() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [chartData, setChartData] = useState<ChartPoint[]>([]);
  const [mealsUnavailable, setMealsUnavailable] = useState(false);
  const [metric, setMetric] = useState<"carbs" | "sodium">("carbs");
  const [month, setMonth] = useState(false);
  const [windowStart, setWindowStart] = useState(LATEST_WINDOW_START);
  const [aiSummary, setAiSummary] = useState("");
  const [isSummaryLoading, setIsSummaryLoading] = useState(false);
  const [carbLimit, setCarbLimit] = useState(250);
  const [sodiumLimit, setSodiumLimit] = useState(2000);
  const dragRef = useRef<{ x: number } | null>(null);
  const suppressClickRef = useRef(false);

  useEffect(() => {
    const init = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        router.push("/login");
        return;
      }

      // 1. 查数据库里的档案 (以此为准，解决换设备登录被拦截的问题)
      const { data: profile, error: profileError } = await supabase.from('profiles').select('*').eq('id', user.id).maybeSingle();
      if (profileError) { setMealsUnavailable(true); setLoading(false); return; }

      if (profile) {
        setCarbLimit(Number(profile.carb_limit ?? 250));
        setSodiumLimit(Number(profile.sodium_limit ?? 2000));
        if (!profile.tastes?.length) {
          router.push(localStorage.getItem("has_profile") ? "/preferences" : "/profile");
          return;
        }
      } else {
        // 数据库里查不到，说明极端异常，去填表
        router.push("/profile");
        return;
      }

      const today = localDate();
      const firstOffset = 1 - HISTORY_DAYS;
      const { data, error } = await supabase
        .from("meals")
        .select("eaten_date, carbs_g, sodium_mg, nutrition_source")
        .eq("user_id", user.id)
        .gte("eaten_date", localDate(dateFromOffset(firstOffset)))
        .lte("eaten_date", today);

      const dailyMap: Record<string, ChartPoint> = {};
      for (let i = firstOffset; i <= 0; i += 1) {
        const date = dateFromOffset(i);
        const dateKey = localDate(date);
        dailyMap[dateKey] = {
          dateKey,
          date: `${date.getMonth() + 1}/${date.getDate()}`,
          carbs: null,
          sodium: null,
          hasRecord: false,
          recordCount: 0,
          carbMissing: false,
          sodiumMissing: false,
          uncertainMeals: 0,
        };
      }

      if (!error && data) {
        data.forEach((meal) => {
          const point = dailyMap[meal.eaten_date];
          if (!point) return;
          point.hasRecord = true;
          point.recordCount += 1;
          const carbs = sumIntake([meal], 'carbs_g'), sodium = sumIntake([meal], 'sodium_mg');
          if (carbs.total !== null) point.carbs = (point.carbs ?? 0) + carbs.total;
          else point.carbMissing = true;
          if (sodium.total !== null) point.sodium = (point.sodium ?? 0) + sodium.total;
          else point.sodiumMissing = true;
          if (meal.nutrition_source && meal.nutrition_source !== 'merchant') point.uncertainMeals += 1;
        });
      }

      setChartData(Object.values(dailyMap));
      setMealsUnavailable(Boolean(error));
      setLoading(false);
    };

    init().catch(() => { setMealsUnavailable(true); setLoading(false); });
  }, [router]);

  useEffect(() => {
    if (loading) return;
    const scrollToSection = () => {
      const target = window.location.hash.slice(1);
      if (window.matchMedia("(max-width: 767px)").matches && (target === "meal-tools" || target === "family-tools")) {
        router.replace(target === "meal-tools" ? "/eat" : "/family");
        return;
      }
      document.getElementById(target)?.scrollIntoView();
    };
    scrollToSection();
    window.addEventListener("hashchange", scrollToSection);
    return () => window.removeEventListener("hashchange", scrollToSection);
  }, [loading, router]);

  const visibleChartData = useMemo(() => (month ? chartData : chartData.slice(windowStart, windowStart + WINDOW_DAYS)).map(day => ({
    ...day, carbs: day.carbMissing ? null : day.carbs, sodium: day.sodiumMissing ? null : day.sodium,
  })), [chartData, windowStart, month]);
  const visibleStart = visibleChartData[0]?.dateKey;
  const visibleEnd = visibleChartData.at(-1)?.dateKey;
  const canGoEarlier = windowStart > 0;
  const canGoLater = windowStart < LATEST_WINDOW_START;

  const moveWindow = (direction: -1 | 1) => {
    setWindowStart((current) => Math.max(0, Math.min(LATEST_WINDOW_START, current + direction * WINDOW_DAYS)));
  };

  // 可靠的左右拖拽：用窗口级 pointerup 监听，避免图表 tooltip/DOM 变动吞掉事件。
  const startChartDrag = (clientX: number) => {
    suppressClickRef.current = false;
    if (month) return;
    dragRef.current = { x: clientX };
    const finish = (e?: PointerEvent) => {
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      const start = dragRef.current; dragRef.current = null;
      if (!start || !e) return;
      const dx = e.clientX - start.x;
      if (Math.abs(dx) >= 40) { moveWindow(dx < 0 ? 1 : -1); suppressClickRef.current = true; }
    };
    const onUp = (e: PointerEvent) => finish(e);
    const onCancel = () => finish(undefined);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  };

  const handleChartClick = (state: MouseHandlerDataParam) => {
    if (suppressClickRef.current) { suppressClickRef.current = false; return; }
    const index = state.activeTooltipIndex;
    const point = index == null ? undefined : visibleChartData[Number(index)];
    if (point?.dateKey) router.push(`/daily?date=${point.dateKey}`);
  };

  const latestWeek = chartData.slice(-WINDOW_DAYS);
  const hasWeeklyRecords = latestWeek.some((day) => day.hasRecord);
  const hasRecords = chartData.some(day => day.hasRecord);
  const trendDetails = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const details = trendDetails.current;
    if (!details) return;
    const desktop = window.matchMedia("(min-width: 768px)");
    const syncDetails = () => { details.open = desktop.matches; };
    syncDetails();
    desktop.addEventListener("change", syncDetails);
    return () => desktop.removeEventListener("change", syncDetails);
  }, [loading, hasRecords, mealsUnavailable]);

  const fetchAiSummary = async () => {
    setIsSummaryLoading(true);
    try {
      const res = await fetch("/api/summary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ data: latestWeek, carbLimit, sodiumLimit }),
      });
      const result = await res.json();
      setAiSummary(result.summary || "获取周报分析失败。");
    } catch {
      setAiSummary("网络错误，无法获取 AI 周报。");
    } finally {
      setIsSummaryLoading(false);
    }
  };

  if (loading) return <div className="min-h-screen flex items-center justify-center text-muted">加载中...</div>;

  const today = chartData.at(-1);
  const metrics = [
    { label: "碳水", total: today?.carbs, limit: carbLimit, missing: today?.carbMissing, unit: "克" },
    { label: "钠", total: today?.sodium, limit: sodiumLimit, missing: today?.sodiumMissing, unit: "毫克" },
  ];
  const active = metrics[metric === "carbs" ? 0 : 1];
  const values = visibleChartData.filter(d => d[metric] != null && !d.uncertainMeals).map(d => d[metric]!);
  const average = values.length ? round(values.reduce((sum,n) => sum + n,0) / values.length) : null;

  return (
    <main className="page-shell flex-1 px-4 py-6 sm:px-6 sm:py-9">
      <div className="mx-auto max-w-[74rem]">
        <header className="mb-5 flex flex-wrap items-end justify-between gap-2">
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">今天</h1>
          <p className="pb-0.5 text-sm text-muted">{new Intl.DateTimeFormat("zh-CN", {month:"long",day:"numeric",weekday:"long"}).format(new Date())}</p>
        </header>
        <div className="home-workspace">
        <section aria-label="饮食快捷操作" className="home-actions grid min-w-0 grid-cols-2 gap-3 md:grid-cols-1">
          <Link href="/daily?view=recommend" className="flex min-h-36 flex-col justify-between gap-3 rounded-3xl bg-[#2f5541] p-4 text-white hover:bg-[#284c39] md:grid md:min-h-0 md:grid-cols-[auto_minmax(0,1fr)_auto] md:items-center md:gap-5 md:p-6">
            <div className="flex items-start justify-between gap-2 md:contents">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/12 sm:size-12"><Utensils size={22} aria-hidden="true" /></span>
              <ArrowRight size={19} aria-hidden="true" className="mt-1 shrink-0 md:col-start-3 md:row-start-1 md:mt-0" />
            </div>
            <div className="md:col-start-2 md:row-start-1">
              <h2 className="text-lg font-semibold leading-snug sm:text-2xl">这餐吃什么</h2>
              <p className="mt-1 text-sm leading-snug text-[#e3ede7]">按口味和额度搭一餐</p>
            </div>
          </Link>
          <Link href="/record" className="flex min-h-36 flex-col justify-between gap-3 rounded-3xl border border-[#ead9c3] bg-[#fff4e4] p-4 text-[#4e3927] hover:bg-[#ffeed7] md:grid md:min-h-0 md:grid-cols-[auto_minmax(0,1fr)_auto] md:items-center md:gap-5 md:p-6">
            <div className="flex items-start justify-between gap-2 md:contents">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white sm:size-12"><NotebookPen size={22} aria-hidden="true" /></span>
              <ArrowRight size={19} aria-hidden="true" className="mt-1 shrink-0 md:col-start-3 md:row-start-1 md:mt-0" />
            </div>
            <div className="md:col-start-2 md:row-start-1">
              <h2 className="text-lg font-semibold leading-snug sm:text-2xl">记一餐</h2>
              <p className="mt-1 text-sm leading-snug text-[#725b48]">拍照、文字或语音</p>
            </div>
          </Link>
        </section>
        <section className="home-intake surface-card min-w-0 p-4 sm:p-5" aria-label="今日营养">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">今日摄入</h2>
            <Link href="/daily" className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-accent">饮食日记 <ArrowRight size={16}/></Link>
          </div>
          {mealsUnavailable ? <p role="alert">暂时读不到记录。<button className="underline" onClick={() => location.reload()}>重试</button></p> :
            <>
              <div className="intake-pair">
                {metrics.map(({label,total,limit,missing,unit},i) => {
                  const reliable = total != null && !missing && limit > 0 && !today?.uncertainMeals;
                  const color = i ? "var(--sodium)" : "var(--carbs)";
                  const percent = reliable ? Math.round(total * 100 / limit) : null;
                  return <a key={label} href="#diet-trends" onClick={() => setMetric(i ? "sodium" : "carbs")} style={{color}}>
                    <div className="flex items-center justify-between"><strong>{label}</strong><span>{percent == null ? "查看趋势" : percent + "%"}</span></div>
                    <p className="my-1"><b className="text-2xl">{total == null ? "—" : round(total)}</b> {unit}</p>
                    <div className="intake-track"><i style={{width:Math.min(100,percent ?? 0)+"%"}} /></div>
                    <p className="mt-2 leading-6 text-muted">每日参考 {limit} {unit}<br/>{reliable ? (total > limit ? "已超过 " : "还剩 ") + round(Math.abs(limit-total)) + " " + unit : missing ? "记录不完整" : today?.uncertainMeals ? "含估算值" : "暂无完整记录"}</p>
                  </a>;
                })}
              </div>
              <p className="mt-3 text-sm text-muted">{today?.hasRecord ? "今天已添加 " + today.recordCount + " 条记录" : "今天还没记录，先记下吃过的第一餐吧。"}{today?.uncertainMeals ? "，含估算或参考配方，暂不计算余量。" : ""}</p>
            </>}
        </section>
        <section id="meal-tools" className="home-links surface-card hidden min-w-0 self-start scroll-mt-4 p-5 md:block" aria-labelledby="meal-tools-title">
          <div className="mb-1 flex flex-wrap items-center justify-between gap-x-2">
            <h2 id="meal-tools-title" className="text-lg font-semibold">常用入口</h2>
            <Link href="/eat" className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-accent">更多找吃的方式 <ArrowRight size={15} aria-hidden="true" /></Link>
          </div>
          <ShortcutList items={homeShortcuts} />
          <Link id="family-tools" href="/family" className="inline-flex min-h-11 items-center gap-1 text-sm text-muted hover:text-accent">家庭厨房工具 <ArrowRight size={15} aria-hidden="true" /></Link>
        </section>

        <section id="diet-trends" aria-labelledby="diet-trends-heading" className="home-trend surface-card min-w-0 scroll-mt-4 border-t-[3px] border-t-accent p-4 sm:p-5 md:border-t">
          <h2 id="diet-trends-heading" className="mb-3 flex items-center gap-2 text-xl font-semibold md:text-lg">
            <TrendingUp size={20} aria-hidden="true" className="text-accent md:hidden" />饮食趋势
          </h2>
          {mealsUnavailable ? (
            <p role="status" className="text-sm text-muted">暂时读不到趋势，请稍后刷新。</p>
          ) : !hasRecords ? (
            <p className="rounded-xl bg-inset px-3 py-4 text-sm leading-6 text-muted">记下第一餐后，就能在这里看碳水和钠的变化。</p>
          ) : (
            <div>
              <div className="trend-switch">
                <div role="group" aria-label="营养指标">
                  <button aria-pressed={metric === "carbs"} onClick={()=>setMetric("carbs")}>碳水</button>
                  <button aria-pressed={metric === "sodium"} onClick={()=>setMetric("sodium")}>钠</button>
                </div>
                <div role="group" aria-label="趋势天数">
                  <button aria-pressed={!month} onClick={()=>setMonth(false)}>7 天</button>
                  <button aria-pressed={month} onClick={()=>setMonth(true)}>近 30 天</button>
                </div>
              </div>
              <p className="mt-3 text-sm text-muted md:mt-4">{visibleStart} 至 {visibleEnd}</p>
              <p className="mt-1 font-semibold md:my-2" aria-live="polite">{average == null ? "暂无完整记录可算日均" : active.label + "日均 " + average + " " + active.unit + " · " + values.length + " 天有完整记录"}</p>
              <div className="h-48 sm:h-56" style={{touchAction:"pan-y"}} onPointerDown={e=>startChartDrag(e.clientX)}>
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={visibleChartData} margin={{top:18,right:15,bottom:0,left:0}} onClick={handleChartClick}>
                    <CartesianGrid className="chart-grid" vertical={false}/>
                    <XAxis dataKey="date" axisLine={false} tickLine={false} minTickGap={12} tick={{fill:"var(--muted)",fontSize:12}}/>
                    <YAxis width={44} axisLine={false} tickLine={false} tick={{fill:"var(--muted)",fontSize:12}}/>
                    <Tooltip content={<ChartTooltip />}/>
                    <ReferenceLine y={active.limit} ifOverflow="extendDomain" stroke="var(--muted)" strokeDasharray="4 4" />
                    <Line dataKey={metric} name={active.label+" ("+active.unit+")"} stroke={"var(--"+metric+")"} strokeWidth={2.5} dot={{r:month?2:4}} activeDot={{r:6}} isAnimationActive={false}/>
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <details ref={trendDetails} className="border-t border-line md:border-0">
                <summary className="cursor-pointer py-2.5 text-sm font-semibold text-accent md:hidden">{hasWeeklyRecords ? "趋势明细与周报" : "查看趋势明细"}</summary>
                <p className="text-sm leading-6 text-muted">虚线为每日参考 {active.limit} {active.unit}。点选日期查看日记，缺失值会留空，估算值不计入日均。</p>
                {!month && <div className="my-3 flex flex-wrap gap-2">
                  <button onClick={()=>moveWindow(-1)} disabled={!canGoEarlier} className="range-button">更早</button>
                  <button onClick={()=>setWindowStart(LATEST_WINDOW_START)} className="range-button">回到今日</button>
                  <button onClick={()=>moveWindow(1)} disabled={!canGoLater} className="range-button">更晚</button>
                </div>}
                {hasWeeklyRecords && (
                  <div className="my-3">
                    {!aiSummary && <button type="button" onClick={fetchAiSummary} disabled={isSummaryLoading} className="range-button">
                      {isSummaryLoading ? "正在分析…" : "生成最近 7 天周报"}
                    </button>}
                    {aiSummary && (
                      <div className="rounded-2xl bg-accent-soft p-4 text-sm leading-relaxed text-accent" aria-live="polite">
                        <p className="mb-1 font-semibold">最近 7 天饮食周报</p>
                        <p>{aiSummary}</p>
                        <button type="button" onClick={() => speak(aiSummary)} className="mt-1 min-h-11 font-semibold hover:underline">朗读</button>
                      </div>
                    )}
                  </div>
                )}
                <details>
                  <summary className="cursor-pointer py-3 text-sm font-semibold text-accent">逐日明细与日记</summary>
                  {visibleChartData.map(day=><Link key={day.dateKey} className="flex min-h-11 items-center justify-between border-t border-line text-sm" href={"/daily?date="+day.dateKey}>
                    <span>{day.dateKey}</span><span>{day[metric] == null ? "暂无完整记录" : round(day[metric])+" "+active.unit+(day.uncertainMeals?"（含估算）":"")} →</span>
                  </Link>)}
                </details>
              </details>
            </div>
          )}
        </section>
        </div>
      </div>
    </main>
  );
}
