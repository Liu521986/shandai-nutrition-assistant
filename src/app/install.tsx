"use client";

import { useEffect, useState } from "react";
import { Smartphone } from "lucide-react";

type Prompt = Event & { prompt(): Promise<void> };

export default function Install() {
  const [prompt, setPrompt] = useState<Prompt>();
  const [installed, setInstalled] = useState(false);
  useEffect(() => {
    const ready = (event: Event) => { event.preventDefault(); setPrompt(event as Prompt); };
    const finish = () => setInstalled(true);
    if (matchMedia("(display-mode: standalone)").matches || ("standalone" in navigator && navigator.standalone)) finish();
    window.addEventListener("beforeinstallprompt", ready);
    window.addEventListener("appinstalled", finish);
    return () => {
      window.removeEventListener("beforeinstallprompt", ready);
      window.removeEventListener("appinstalled", finish);
    };
  }, []);

  if (installed) return null;
  return <details className="install mt-4 text-sm">
    <summary className="cursor-pointer py-3 font-semibold text-accent"><Smartphone size={17} aria-hidden="true" className="mr-1 inline" />添加到手机桌面</summary>
    <div className="space-y-2 rounded-xl bg-inset p-4 leading-6">
      {prompt && <button className="task-primary" type="button" onClick={async () => {
        setPrompt(undefined);
        try { await prompt.prompt(); } catch { /* 下方保留手动安装步骤 */ }
      }}>安装膳待</button>}
      <p>苹果手机用 Safari 打开，点分享，选“添加到主屏幕”。</p>
      <p>安卓手机用 Chrome 打开，点菜单，选“安装应用”或“添加到主屏幕”。微信内请先选“在浏览器打开”。</p>
      <p className="text-muted">手机和网页版共用账号，联网后可查看已保存的饮食记录。更新后重新打开即可。</p>
    </div>
  </details>;
}
