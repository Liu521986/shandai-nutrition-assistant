import Link from "next/link";
import { Recycle, Scale, SlidersHorizontal } from "lucide-react";
import { ShortcutList } from "../app-shortcuts";

export default function FamilyPage() {
  return (
    <main className="page-shell flex-1 px-4 py-7 sm:px-6 sm:py-10">
      <div className="mx-auto max-w-2xl">
        <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-3xl font-semibold tracking-tight">家庭厨房工具</h1>
          <Link href="/profile" className="surface-link border bg-surface px-3 text-sm">返回我的档案</Link>
        </header>
        <section className="surface-card p-4 sm:p-5" aria-label="厨房工具">
          <ShortcutList items={[
            { href: "/taste-training", label: "试试咸淡对比", detail: "尝两份做法相同、盐量不同的菜", icon: SlidersHorizontal },
            { href: "/kitchen-black-box", label: "记下调味用量", detail: "记一锅用了多少调料，算每人吃了多少", icon: Scale },
            { href: "/leftover-learning", label: "记录剩菜和份量", detail: "看看剩了多少，下次准备得更合适", icon: Recycle },
          ]} />
        </section>
      </div>
    </main>
  );
}
