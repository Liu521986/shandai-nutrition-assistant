"use client";

import Link from "next/link";
import Image from "next/image";
import { Suspense, useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { BookOpen, House, NotebookPen, UserRound, Utensils } from "lucide-react";

const tabs = [
  { href: "/", label: "今天", icon: House, routes: ["/", "/trends"] },
  { href: "/eat", label: "找吃的", icon: Utensils, routes: ["/eat", "/now", "/cook", "/takeout", "/prep", "/check"] },
  { href: "/record", label: "记一餐", icon: NotebookPen, routes: ["/record"] },
  { href: "/daily", label: "饮食日记", icon: BookOpen, routes: ["/daily", "/report"] },
  { href: "/profile", label: "我的", icon: UserRound, routes: ["/profile", "/preferences", "/voice-test", "/family", "/taste-training", "/kitchen-black-box", "/leftover-learning"] },
] as const;

function Navigation({ activePath, pathname }: { activePath: string; pathname: string }) {
  return (
    <header className="app-navigation">
      <div className="app-navigation-inner">
        <Link href="/" className="app-brand" aria-label="膳待首页">
          <Image src="/shandai-192.png" width={36} height={36} alt="" />
          <span>膳待</span>
        </Link>
        <nav className="app-tabs" aria-label="主导航">
          {tabs.map(({ href, label, icon: Icon, routes }) => {
            const isActive = routes.some(route => route === activePath);
            const isCurrentPage = isActive && href === pathname;
            return (
              <Link key={href} href={href} className={`app-tab${isActive ? " is-active" : ""}`}
                aria-current={isCurrentPage ? "page" : isActive ? "location" : undefined}>
                <Icon aria-hidden="true" size={20} strokeWidth={isActive ? 2.3 : 1.9} />
                <span>{label}</span>
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}

function CurrentNavigation({ pathname }: { pathname: string }) {
  const recommendView = useSearchParams().get("view") === "recommend";
  return <Navigation pathname={pathname} activePath={pathname === "/daily" && recommendView ? "/eat" : pathname} />;
}

export default function AppNavigation() {
  const pathname = usePathname();
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
    try {
      document.documentElement.classList.toggle("text-larger", localStorage.getItem("shandai:largeText") === "1");
      document.documentElement.classList.toggle("high-contrast", localStorage.getItem("shandai:highContrast") === "1");
    } catch { /* 未启用本机存储时使用默认显示 */ }
  }, []);

  if (pathname === "/login") return null;

  return <Suspense fallback={<Navigation activePath={pathname} pathname={pathname} />}>
    <CurrentNavigation pathname={pathname} />
  </Suspense>;
}
