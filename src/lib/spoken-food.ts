export function cleanSpeech(raw: string) {
  return raw.normalize("NFKC").trim().replace(/[。.!！?？,，、\s]+$/u, "").trim();
}

export function splitFoods(raw: string) {
  const parts = cleanSpeech(raw).replace(/^(?:我家里|家里|我)?(?:还有|有了?|吃了)/, "")
    .split(/[,，、;；。\s]+|还有|以及|和|跟/).map(s => s.trim()).filter(Boolean);
  return [...new Set(parts)];
}

function grams(token: string) {
  if (/^\d/.test(token)) return Number(token);
  const text = token.replaceAll("两","二");
  const digits = "零一二三四五六七八九";
  if (!/^(?:[一二三四五六七八九]千)?(?:[一二三四五六七八九]百)?(?:零?[一二三四五六七八九]?十)?(?:零?[一二三四五六七八九])?$/.test(text)) return 0;
  if (/[千百][一二三四五六七八九]$/.test(text)) return 0;
  let sum = 0, digit = 0;
  for (const c of text) {
    const unit = c === "千" ? 1000 : c === "百" ? 100 : c === "十" ? 10 : 0;
    if (unit) { sum += (digit || 1) * unit; digit = 0; }
    else digit = digits.indexOf(c);
  }
  return sum + digit;
}

export function spokenMeal(raw: string) {
  const text = cleanSpeech(raw).replace(/^(?:我)?(?:今天|中午|早上|晚上)?(?:吃了|吃的|记录一下)\s*/, "");
  // 仅提取明确说出的克数，不把碗、勺、斤或多道菜换算成一份。
  const matches = [...text.matchAll(/(\d+(?:\.\d+)?|[零一二两三四五六七八九十百千]+)\s*(?:克|g(?![a-z]))/gi)];
  if (matches.length === 1 && !/[+\-]/.test(text) && !/[,，、;；]|还有|以及|和|跟/.test(text)) {
    const match = matches[0];
    const dish = text.replace(match[0],"").trim().replace(/^的/,"").trim();
    const weight = grams(match[1]);
    if (dish && weight > 0 && weight <= 5000 && (match.index === 0 || text.endsWith(match[0]))) return {dish,weight};
  }
  return {dish:text,weight:null};
}
