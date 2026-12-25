import Link from "next/link";
import { ChevronRight, type LucideIcon } from "lucide-react";

type Shortcut = { href: string; label: string; detail: string; icon: LucideIcon };

export function ShortcutList({ items }: { items: Shortcut[] }) {
  return (
    <ul className="divide-y divide-line">
      {items.map(({ href, label, detail, icon: Icon }) => (
        <li key={href}>
          <Link href={href} className="group flex min-h-[68px] items-center gap-3 rounded-xl px-1.5 py-3 text-foreground hover:bg-inset">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
              <Icon aria-hidden="true" size={19} strokeWidth={1.8} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold leading-snug">{label}</span>
              <span className="mt-1 block text-sm leading-snug text-muted">{detail}</span>
            </span>
            <ChevronRight aria-hidden="true" size={17} className="shrink-0 text-accent" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
