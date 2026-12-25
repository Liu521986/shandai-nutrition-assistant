"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabase";

// 补充了 "清淡" 和 "鲜"
const TASTE_OPTIONS = ["清淡", "鲜", "酸", "甜", "辣", "咸鲜", "重口味", "少油少盐"];

// 融合了老菜和新加的健康菜
const FOOD_OPTIONS = [
  "清蒸鳕鱼", "白灼秋葵", "蒸紫薯", "虾仁蒸蛋羹", "卤牛腱子", "杂粮粥", "番茄豆腐鱼片汤",
  "红烧肉", "清蒸鱼", "糖醋排骨", "麻婆豆腐", "水煮牛肉", "西红柿炒鸡蛋", "宫保鸡丁",
  "凉拌黄瓜", "清炒西兰花", "炸鸡", "烤鸭", "排骨汤", "沙拉"
];

export default function PreferencesPage() {
  const router = useRouter();
  const [selectedTastes, setSelectedTastes] = useState<string[]>([]);
  const [selectedFoods, setSelectedFoods] = useState<string[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const toggleTaste = (taste: string) => {
    setSelectedTastes(prev => prev.includes(taste) ? prev.filter(t => t !== taste) : [...prev, taste]);
  };

  const toggleFood = (food: string) => {
    setSelectedFoods(prev => prev.includes(food) ? prev.filter(f => f !== food) : [...prev, food]);
  };

  const handleSubmit = async () => {
    setIsSubmitting(true);
    try {
      let aiInference = "";
      if (selectedFoods.length > 0) {
        const res = await fetch("/api/infer-taste", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ foods: selectedFoods }),
        });
        const data = await res.json();
        aiInference = data.inferred;
      }

      const finalTastes = [...selectedTastes];
      if (aiInference && !finalTastes.includes(aiInference)) {
        finalTastes.push(aiInference);
      }

      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        const { error } = await supabase
          .from("profiles")
          .update({
            tastes: finalTastes,
            favorite_foods: selectedFoods,
          })
          .eq("id", user.id);
          
        if (error) throw error;
        localStorage.setItem("tastes", JSON.stringify(finalTastes));
        localStorage.setItem("favorite_foods", JSON.stringify(selectedFoods));
      }

      alert(`✅ 口味档案已生成！\n您的标签：${finalTastes.join("、")}`);
      router.push("/");
    } catch (error) {
      console.error(error);
      alert("保存失败，请重试");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <main className="page-shell flex min-h-screen flex-col items-center px-4 py-8 sm:px-6 sm:py-12">
          <div className="w-full max-w-3xl">
            <div className="mb-7 flex items-start justify-between gap-4 px-1">
              <div>
                <p className="mb-2 text-sm font-medium tracking-wide text-[#a58f7b]">SHANDAI · 膳待</p>
                <h1 className="text-3xl font-semibold tracking-tight text-[#4b3f3a] sm:text-4xl">告诉我你爱吃什么</h1>
                <p className="mt-3 text-sm leading-6 text-[#8a7f7a]">我们会根据你的偏好，推荐更合口味的健康菜谱</p>
              </div>
              <Link href="/profile" className="shrink-0 rounded-full bg-white px-4 py-2 text-sm text-[#a58f7b] shadow-sm">← 返回我的档案</Link>
            </div>
            <div className="rounded-3xl bg-white p-6 shadow-sm sm:p-8">
              <div className="mb-8 rounded-2xl bg-[#eef7ef] p-5">
                <div className="mb-1 flex items-center gap-2 text-sm font-semibold text-[#4b3f3a]"><span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#b9dfc1]">♡</span>我的口味偏好</div>
                <p className="text-xs leading-5 text-[#8a7f7a]">选几个你喜欢的味道，膳待会记住它们。</p>
              </div>
              <div className="mb-9">
                <label className="mb-4 block text-base font-semibold text-[#4b3f3a]">我喜欢的口味</label>
                <div className="flex flex-wrap gap-3">
                  {TASTE_OPTIONS.map(taste => (
                    <button key={taste} onClick={() => toggleTaste(taste)} className={`choice-chip rounded-full px-5 py-3 text-sm font-medium transition ${selectedTastes.includes(taste) ? "border border-[#b9dfc1] bg-[#ddefe0] text-[#4b3f3a] shadow-sm" : "border border-[#e5ddd8] bg-white text-[#8a7f7a] hover:border-[#b9dfc1]"}`}>
                      {selectedTastes.includes(taste) && <span className="mr-1">✓</span>}{taste}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <div className="mb-4 flex items-end justify-between gap-3">
                  <label className="block text-base font-semibold text-[#4b3f3a]">这些菜我常吃</label>
                  <span className="text-xs text-[#a58f7b]">可多选</span>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {FOOD_OPTIONS.map(food => (
                    <button key={food} onClick={() => toggleFood(food)} className={`rounded-2xl px-3 py-3 text-sm transition ${selectedFoods.includes(food) ? "border border-[#ffd3a6] bg-[#ffe4c9] font-medium text-[#4b3f3a]" : "border border-[#eee7e2] bg-[#fffaf6] text-[#766b65] hover:border-[#ffd3a6]"}`}>
                      {selectedFoods.includes(food) && <span className="mr-1">✓</span>}{food}
                    </button>
                  ))}
                </div>
              </div>
              <button onClick={handleSubmit} disabled={isSubmitting} className="mt-9 w-full rounded-full bg-[#b9dfc1] py-4 text-base font-semibold text-[#4b3f3a] shadow-sm transition hover:bg-[#a8d5b1] disabled:opacity-50">
                {isSubmitting ? "正在为你整理偏好..." : "生成我的口味档案"}
              </button>
              <p className="mt-4 text-center text-xs text-[#a58f7b]">偏好可以随时改，推荐也会跟着一起更新</p>
            </div>
          </div>
        </main>
  );
}