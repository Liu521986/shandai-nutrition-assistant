import type { Metadata, Viewport } from "next";
import "./globals.css";
import AppNavigation from "./app-navigation";

export const viewport: Viewport = { themeColor: "#fff7ed", viewportFit: "cover" };

export const metadata: Metadata = {
  appleWebApp: { capable: true, title: "膳待" },
  title: "膳待 SHANDAI · 慢病饮食助手",
  description: "记录日常饮食，在适合自己的节奏里吃得安心",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN" className="h-full antialiased">
      <body className="min-h-full flex flex-col">
        <AppNavigation />
        {children}
      </body>
    </html>
  );
}
