import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/", name: "膳待 · 饮食助手", short_name: "膳待", lang: "zh-CN",
    start_url: "/", scope: "/", display: "standalone",
    background_color: "#fff7ed", theme_color: "#fff7ed",
    icons: [
      { src: "/shandai-192.png", sizes: "192x192", type: "image/png" },
      { src: "/shandai-512.png", sizes: "512x512", type: "image/png" },
      { src: "/shandai-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "记一餐", url: "/record" },
      { name: "推荐一餐", url: "/daily?view=recommend" },
    ],
  };
}
