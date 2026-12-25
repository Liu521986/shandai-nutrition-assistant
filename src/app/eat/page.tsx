import Link from "next/link";
import { ArrowRight, CalendarDays, ChefHat, CookingPot, MapPin, Search, Utensils } from "lucide-react";
import { ShortcutList } from "../app-shortcuts";

export default function EatPage() {
  return (
    <main className="page-shell flex-1 px-4 py-7 sm:px-6 sm:py-10">
      <div className="mx-auto max-w-4xl">
        <h1 className="mb-5 text-3xl font-semibold tracking-tight sm:text-4xl">找吃的</h1>
        <Link href="/daily?view=recommend" className="flex min-h-32 items-center gap-4 rounded-3xl bg-[#dcebe0] p-5 text-[#244331] hover:bg-[#d1e6d5] sm:p-6">
          <Utensils aria-hidden="true" size={25} className="shrink-0" />
          <span className="min-w-0 flex-1">
            <strong className="block text-xl">帮我搭一餐</strong>
            <span className="mt-1 block text-sm">按你的口味和这餐的额度挑菜</span>
          </span>
          <ArrowRight aria-hidden="true" size={22} className="shrink-0" />
        </Link>
        <div className="mt-4 grid items-start gap-4 sm:grid-cols-2">
          <section className="surface-card min-w-0 p-4 sm:p-5" aria-labelledby="cook-at-home">
            <h2 id="cook-at-home" className="mb-2 text-lg font-semibold">在家做</h2>
            <ShortcutList items={[
              { href: "/now", label: "用家里食材找菜", detail: "看看手边食材能做什么", icon: CookingPot },
              { href: "/cook", label: "查一道菜的做法", detail: "看需要什么食材、怎么做", icon: ChefHat },
              { href: "/prep", label: "安排一周备餐", detail: "挑想吃的餐，顺手列好采购清单", icon: CalendarDays },
            ]} />
          </section>
          <section className="surface-card min-w-0 p-4 sm:p-5" aria-labelledby="choose-meal">
            <h2 id="choose-meal" className="mb-2 text-lg font-semibold">找外卖和查营养</h2>
            <ShortcutList items={[
              { href: "/takeout", label: "附近餐厅和外卖", detail: "按位置、口味和额度挑选", icon: MapPin },
              { href: "/check", label: "查菜和营养标签", detail: "点单或买东西前，看看碳水和钠", icon: Search },
            ]} />
          </section>
        </div>
      </div>
    </main>
  );
}
