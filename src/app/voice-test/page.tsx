"use client";

import { useState } from "react";
import Link from "next/link";
import VoiceInput from "../voice-input";
import { spokenMeal, splitFoods } from "@/lib/spoken-food";

const phrases = ["清蒸鲈鱼","西红柿炒鸡蛋","米饭两百克","一百五十克豆腐","鸡蛋、番茄和黄瓜","家里有白菜，还有香菇"];
type Trial = {prompt:string;result:string;error:string;ms:number;match:boolean};
function normalize(text:string) {
  return splitFoods(text).map(t=>{const m=spokenMeal(t);return m.dish.replaceAll(" ","")+(m.weight ?? "");}).join("、");
}

export default function VoiceTest(){
  const [trials,setTrials]=useState<Trial[]>([]);
  const prompt=phrases[trials.length % phrases.length];
  const count=trials.length;
  const ok=trials.filter(t=>t.match).length;
  const received=trials.filter(t=>!t.error);
  function add(result:string,ms:number,error=""){
    setTrials(old=>[...old,{prompt,result,error,ms,match:normalize(result)===normalize(prompt)}]);
  }
  function exportResults(){
    const file=new Blob([JSON.stringify({browser:navigator.userAgent,trials},null,2)],{type:"application/json"});
    const a=document.createElement("a");
    a.download="膳待语音测试.json"; a.href=URL.createObjectURL(file); a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  }
  return <main className="mx-auto w-full max-w-xl space-y-5 px-5 py-8">
    <Link className="text-sm font-semibold text-accent" href="/profile">返回我的档案</Link>
    <h1>语音识别测试</h1>
    <p className="text-muted">每次点麦克风后读出一行，六句为一轮。浏览器可能联网处理声音，膳待不保存录音，测试结果只留在当前页面。</p>
    <section className="surface-card p-5">
      <p className="text-sm text-muted">第 {Math.floor(count/phrases.length)+1} 轮 · {count%phrases.length+1} / 6</p>
      <div className="my-3 flex items-center justify-between gap-2">
        <strong className="text-xl">{prompt}</strong>
        <VoiceInput onResult={add} onFailure={(err,ms)=>add("",ms,err)}/>
      </div>
      <p className="text-sm text-muted">按菜名、克数和食材顺序比对，忽略标点和数字写法差异。无结果也算一次尝试。</p>
    </section>
    {count>0 && <>
      <p aria-live="polite" className="font-semibold">匹配 {ok} / {count}（{Math.round(ok/count*100)}%） · 无结果 {count-received.length} 次</p>
      {received.length>0 && <p>从点击到收到文字平均 {(received.reduce((n,t)=>n+t.ms,0)/received.length/1000).toFixed(1)} 秒，包含说话时间。</p>}
      <div className="flex gap-4"><button className="task-primary" onClick={exportResults}>导出测试记录</button>
        <button onClick={()=>setTrials([])}>清空重测</button></div>
      <ol>{trials.map((t,i)=><li key={i} className="border-t border-line py-3">
        <strong>{i+1}. {t.prompt}</strong> · {t.match?"匹配":t.error?"无结果":"未匹配"} · {t.ms} ms
        <p className="text-muted">{t.error||t.result}</p>
      </li>).reverse()}</ol>
    </>}
  </main>;
}
