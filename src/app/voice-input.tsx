"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";
import { cleanSpeech } from "@/lib/spoken-food";

type Recognition = {
  lang: string;
  onresult(event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }): void;
  onerror(event: {error:string}): void;
  onend(): void;
  start(): void;
  stop(): void;
  abort(): void;
};
type Constructor = new () => Recognition;
const errors: Record<string,string> = {
  "not-allowed":"未获麦克风权限，请在网站设置中允许录音。",
  "service-not-allowed":"浏览器禁用了语音服务，请改用文字。",
  "audio-capture":"没有可用的麦克风，请检查设备是否被占用。",
  "no-speech":"未收到语音结果，请重试，或使用手机键盘的听写功能。",
  network:"语音服务连接失败，请检查网络或改用文字。",
  unsupported:"当前浏览器不支持语音识别，请改用文字输入。",
  insecure:"语音输入需要安全连接，请打开 HTTPS 网址。",
};
type Props = {
  onResult(text:string,ms:number):void;
  onFailure?(message:string,ms:number):void;
  className?:string;
  disabled?:boolean;
};
export default function VoiceInput({onResult,onFailure,className="",disabled}:Props) {
  const active = useRef<Recognition|null>(null);
  const timer = useRef<number>(0);
  const [listening,setListening] = useState(false);
  const [message,setMessage] = useState("");
  useEffect(()=>()=> {
    clearTimeout(timer.current);
    const rec = active.current;
    active.current = null;
    rec?.abort();
  },[]);

  function toggle() {
    const start = performance.now();
    if (active.current) {
      try { active.current.stop(); } catch { active.current?.onend(); }
      return;
    }
    clearTimeout(timer.current);
    const browser = window as Window & {SpeechRecognition?:Constructor;webkitSpeechRecognition?:Constructor};
    const SR = browser.SpeechRecognition || browser.webkitSpeechRecognition;
    function finish(text:string,error:string) {
      const ms = Math.round(performance.now()-start);
      clearTimeout(timer.current);
      active.current = null;
      setListening(false);
      const feedback=errors[error] ?? "识别未完成，请重试或改用文字。";
      setMessage(text ? "已识别 “"+text+"”，请核对" : feedback);
      timer.current=window.setTimeout(()=>setMessage(""),4500);
      if (text) onResult(text,ms);
      else onFailure?.(feedback,ms);
    }
    if (!window.isSecureContext) return finish("","insecure");
    if (!SR) return finish("","unsupported");
    try {
      const rec = new SR();
      rec.lang="zh-CN";
      active.current=rec;
      rec.onresult=e=>{
        if (active.current!==rec) return;
        const text=cleanSpeech(Array.from(e.results,r=>r[0]?.transcript ?? "").join(""));
        finish(text,"no-speech");
      };
      rec.onerror=e=>{if(active.current===rec) finish("",e.error);};
      rec.onend=()=>{if(active.current===rec) finish("","no-speech");};
      setListening(true);
      setMessage("正在听，请说话。再点一次停止");
      timer.current=window.setTimeout(()=>{if(active.current===rec){finish("","no-speech");rec.abort();}},20000);
      rec.start();
    } catch { finish("","start"); }
  }

  return <>
    <button type="button" onClick={toggle} disabled={disabled && !listening}
      aria-label={listening?"停止识别":"语音输入"} aria-pressed={listening}
      className={"voice-button "+className}>
      {listening?<Square size={18}/>:<Mic size={21}/>}
    </button>
    <span role="status" className="voice-message">{message}</span>
  </>;
}
