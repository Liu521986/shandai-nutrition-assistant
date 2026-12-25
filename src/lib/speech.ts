// 语音播报（Web Speech API，Chrome/Edge 最佳）。
export function speak(text: string) {
  try {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) { alert("当前浏览器不支持语音播报，请用 Chrome/Edge。"); return; }
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "zh-CN";
    u.rate = 1;
    u.pitch = 1;
    window.speechSynthesis.speak(u);
  } catch {
    alert("语音播报失败，请重试。");
  }
}
