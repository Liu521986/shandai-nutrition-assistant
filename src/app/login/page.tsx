"use client";

import Image from "next/image";
import Install from "../install";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";

export default function LoginPage() {
  const [isLogin, setIsLogin] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const router = useRouter();

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg("");
    setSuccessMsg("");

    try {
      if (isLogin) {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: `${window.location.origin}/login` },
        });
        if (error) throw error;
        if (!data.session) {
          setSuccessMsg("注册成功。请打开验证邮件完成确认，再返回登录。");
          return;
        }
      }

      router.push("/");
      router.refresh();
    } catch (error) {
      const message = error && typeof error === "object" && "code" in error && error.code === "invalid_credentials"
        ? "邮箱或密码有误，请检查后重试。"
        : error instanceof Error ? error.message : "操作失败，请重试。";
      setErrorMsg(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <main
      className="login-screen min-h-dvh overflow-hidden px-5 py-8 text-[#4b3f3a] sm:px-8 sm:py-12"
      style={{ background: "radial-gradient(ellipse at 12% 8%, #fff0df 0, transparent 32%), radial-gradient(ellipse at 88% 86%, #f8e8e8 0, transparent 28%), #fff7ed" }}
    >
      <div className="mx-auto flex min-h-[calc(100dvh-4rem)] w-full max-w-5xl flex-col justify-center gap-8 sm:min-h-[calc(100dvh-6rem)] lg:flex-row lg:items-center lg:gap-14">
        <section className="w-full text-center lg:max-w-sm lg:text-left">
          <div className="mb-6 inline-flex items-center gap-3">
            <Image src="/shandai-192.png" width={64} height={64} alt="膳待" className="rounded-[18px] shadow-sm" />
            <div className="text-left">
              <p className="text-2xl font-bold leading-none text-[#4b3f3a]">膳待</p>
              <p className="mt-1.5 text-xs font-semibold tracking-[0.22em] text-[#a58f7b]">SHANDAI</p>
            </div>
          </div>
          <h1 className="text-3xl font-semibold leading-tight text-[#4b3f3a] sm:text-4xl">把每一餐，<br className="hidden lg:block" />变成温柔的照顾</h1>
          <p className="mx-auto mt-4 max-w-xs text-sm leading-7 text-[#8a7f7a] lg:mx-0">记录日常饮食，了解身体需要，在适合自己的节奏里吃得安心。</p>
          <div className="mt-7 hidden gap-3 lg:flex">
            <span className="rounded-full bg-[#fff0df] px-4 py-2 text-xs text-[#7d644f]">饮食记录</span>
            <span className="rounded-full bg-[#eef7ef] px-4 py-2 text-xs text-[#5c7b63]">健康建议</span>
            <span className="rounded-full bg-[#fdf2f4] px-4 py-2 text-xs text-[#9b6b6b]">复诊报告</span>
          </div>
        </section>

        <section className="w-full max-w-[440px] self-center overflow-hidden rounded-[30px] border border-[#eee6df] bg-white shadow-[0_20px_55px_rgba(92,72,57,0.12)] lg:max-w-[440px]">
          <div className="bg-[#fff0df] px-7 py-6 sm:px-10 sm:py-7">
            <h2 className="mt-2 text-2xl font-semibold text-[#4b3f3a]">{isLogin ? "欢迎回到膳待" : "注册膳待账号"}</h2>
            <p className="mt-2 text-sm text-[#8a7f7a]">{isLogin ? "继续管理你的慢病饮食" : "开启你的个性化健康之旅"}</p>
          </div>

          <div className="px-7 py-8 sm:px-10 sm:py-9">
            <form onSubmit={handleAuth} className="space-y-6">
              <div>
                <label htmlFor="auth-email" className="mb-2.5 block text-sm font-medium text-[#4b3f3a]">邮箱</label>
                <input
                  id="auth-email" autoComplete="email" type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  className="h-14 w-full rounded-2xl border border-[#e5ddd8] bg-[#fffdfa] px-4 text-[#4b3f3a] outline-none transition placeholder:text-[#b3a69d] focus:border-[#b9dfc1] focus:bg-white focus:ring-4 focus:ring-[#ddefe0]"
                  placeholder="you@example.com"
                />
              </div>
              <div>
                <label htmlFor="auth-password" className="mb-2.5 block text-sm font-medium text-[#4b3f3a]">密码</label>
                <input
                  id="auth-password" autoComplete={isLogin ? "current-password" : "new-password"} type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={6}
                  className="h-14 w-full rounded-2xl border border-[#e5ddd8] bg-[#fffdfa] px-4 text-[#4b3f3a] outline-none transition placeholder:text-[#b3a69d] focus:border-[#b9dfc1] focus:bg-white focus:ring-4 focus:ring-[#ddefe0]"
                  placeholder="至少 6 位字符"
                />
              </div>

              {errorMsg && <p role="alert" className="rounded-2xl border border-[#f0cdd6] bg-[#ffe1e8] px-4 py-3 text-sm leading-6 text-[#9b4052]">{errorMsg}</p>}
              {successMsg && <p role="status" className="rounded-2xl border border-[#dce8de] bg-[#eef7ef] px-4 py-3 text-sm leading-6 text-[#5c7b63]">{successMsg}</p>}

              <button
                type="submit"
                disabled={loading}
                className="h-14 w-full rounded-full bg-[#b9dfc1] text-base font-semibold text-[#4b3f3a] shadow-[0_9px_18px_rgba(185,223,193,0.45)] transition hover:bg-[#abd3b4] disabled:opacity-50"
              >
                {loading ? "处理中..." : isLogin ? "登录" : "注册"}
              </button>
            </form>

            <div className="mt-7 border-t border-[#eee6df] pt-6 text-center">
              <button
                onClick={() => { setIsLogin(!isLogin); setErrorMsg(""); setSuccessMsg(""); }}
                className="text-sm font-semibold text-[#45694f] hover:underline"
              >
                {isLogin ? "没有账号？去注册" : "已有账号？去登录"}
              </button>
            </div>
            <Install />
          </div>
        </section>
      </div>
    </main>
  );
}
