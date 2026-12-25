// 食材识别与匹配：从菜名抽取“隐含食材”，用于“此刻可吃”和采购清单聚合。
// 启发式规则，非精确营养数据。

export type IngredientCategory = '蛋白' | '蔬菜' | '主食' | '调味';

export const INGREDIENT_KEYWORDS: { kw: string; category: IngredientCategory }[] = [
  { kw: '鸡蛋', category: '蛋白' }, { kw: '鸭蛋', category: '蛋白' }, { kw: '鹅蛋', category: '蛋白' },
  { kw: '蛋', category: '蛋白' },
  { kw: '豆腐', category: '蛋白' }, { kw: '豆干', category: '蛋白' }, { kw: '腐竹', category: '蛋白' }, { kw: '毛豆', category: '蛋白' },
  { kw: '猪肉', category: '蛋白' }, { kw: '肉', category: '蛋白' }, { kw: '排骨', category: '蛋白' }, { kw: '五花', category: '蛋白' }, { kw: '叉烧', category: '蛋白' },
  { kw: '牛肉', category: '蛋白' }, { kw: '牛腩', category: '蛋白' }, { kw: '鸡肉', category: '蛋白' }, { kw: '鸡', category: '蛋白' },
  { kw: '鸭', category: '蛋白' }, { kw: '鹅', category: '蛋白' },
  { kw: '鱼', category: '蛋白' }, { kw: '虾', category: '蛋白' }, { kw: '蟹', category: '蛋白' }, { kw: '贝', category: '蛋白' }, { kw: '蛤', category: '蛋白' }, { kw: '蚝', category: '蛋白' }, { kw: '鱿', category: '蛋白' },
  { kw: '番茄', category: '蔬菜' }, { kw: '西红柿', category: '蔬菜' },
  { kw: '白菜', category: '蔬菜' }, { kw: '娃娃菜', category: '蔬菜' }, { kw: '包菜', category: '蔬菜' }, { kw: '卷心菜', category: '蔬菜' },
  { kw: '黄瓜', category: '蔬菜' }, { kw: '西兰花', category: '蔬菜' }, { kw: '花菜', category: '蔬菜' }, { kw: '菜花', category: '蔬菜' },
  { kw: '冬瓜', category: '蔬菜' }, { kw: '丝瓜', category: '蔬菜' }, { kw: '苦瓜', category: '蔬菜' }, { kw: '南瓜', category: '蔬菜' },
  { kw: '芹菜', category: '蔬菜' }, { kw: '青菜', category: '蔬菜' }, { kw: '菠菜', category: '蔬菜' }, { kw: '生菜', category: '蔬菜' }, { kw: '油菜', category: '蔬菜' }, { kw: '油麦菜', category: '蔬菜' }, { kw: '韭菜', category: '蔬菜' }, { kw: '茼蒿', category: '蔬菜' },
  { kw: '土豆', category: '蔬菜' }, { kw: '萝卜', category: '蔬菜' }, { kw: '茄子', category: '蔬菜' }, { kw: '豆角', category: '蔬菜' }, { kw: '荷兰豆', category: '蔬菜' }, { kw: '四季豆', category: '蔬菜' },
  { kw: '青椒', category: '蔬菜' }, { kw: '辣椒', category: '蔬菜' }, { kw: '秋葵', category: '蔬菜' }, { kw: '芦笋', category: '蔬菜' }, { kw: '莴笋', category: '蔬菜' }, { kw: '竹笋', category: '蔬菜' },
  { kw: '香菇', category: '蔬菜' }, { kw: '蘑菇', category: '蔬菜' }, { kw: '杏鲍菇', category: '蔬菜' }, { kw: '金针菇', category: '蔬菜' }, { kw: '木耳', category: '蔬菜' }, { kw: '海带', category: '蔬菜' }, { kw: '紫菜', category: '蔬菜' },
  { kw: '莲藕', category: '蔬菜' }, { kw: '山药', category: '蔬菜' }, { kw: '芋头', category: '蔬菜' }, { kw: '洋葱', category: '蔬菜' },
  { kw: '米饭', category: '主食' }, { kw: '米', category: '主食' }, { kw: '粥', category: '主食' }, { kw: '面', category: '主食' }, { kw: '馒头', category: '主食' }, { kw: '饺子', category: '主食' }, { kw: '包子', category: '主食' },
  { kw: '紫薯', category: '主食' }, { kw: '红薯', category: '主食' }, { kw: '玉米', category: '主食' }, { kw: '土豆', category: '主食' },
];

const ALIASES: Record<string, string> = {
  '西红柿': '番茄', '洋柿子': '番茄', '鸡蛋': '蛋', '鸡子': '蛋', '鸡胸': '鸡', '鸡腿': '鸡', '鸡翅': '鸡',
  '猪': '肉', '牛': '肉', '鱼片': '鱼', '虾仁': '虾', '大白菜': '白菜', '小白菜': '青菜', '油菜': '青菜',
  '蒜苔': '蔬菜', '葱': '蔬菜', '姜': '调味', '蒜': '调味',
};

export function normalizeIngredient(s: string): string {
  let t = s.trim();
  t = ALIASES[t] ?? t;
  return t;
}

// 从菜名抽取“隐含食材”关键词（去除 [AI推荐] 前缀）。
export function impliedIngredients(name: string): string[] {
  const n = name.replace(/^\[AI推荐\]\s*/, '').replace(/（.*?）|\(.*?\)/g, '');
  const found: string[] = [];
  for (const { kw } of INGREDIENT_KEYWORDS) {
    if (n.includes(kw) && !found.includes(kw)) found.push(kw);
  }
  // 去重叠：像「米饭」会同时命中「米饭」和「米」、「猪肉」会同时命中「猪肉」和「肉」，
  // 这里只保留更长的关键词，避免采购清单与“此刻可吃”的覆盖度被重复计数。
  const dedup: string[] = [];
  for (const kw of [...found].sort((a, b) => b.length - a.length)) {
    if (!dedup.some(d => d.includes(kw))) dedup.push(kw);
  }
  return dedup;
}

// 判断某道菜的一个隐含食材关键词，是否能被“现有食材”覆盖。
export function covers(kw: string, availableNormalized: string[]): boolean {
  const kwN = normalizeIngredient(kw);
  return availableNormalized.some(a => {
    const aN = normalizeIngredient(a);
    if (!aN) return false;
    return aN === kwN || aN.includes(kwN) || kwN.includes(aN);
  });
}

export type ShopItem = { category: IngredientCategory; name: string; amount: string; price: number };
// 把一组菜名聚合成采购清单（份数=菜名出现次数）。
export function aggregateShopping(dishNames: string[]): ShopItem[] {
  const count = new Map<string, number>();
  for (const name of dishNames) for (const kw of impliedIngredients(name)) count.set(kw, (count.get(kw) ?? 0) + 1);
  const items: ShopItem[] = [];
  for (const [kw, n] of count) {
    const meta = INGREDIENT_KEYWORDS.find(k => k.kw === kw);
    const price = meta?.category === '蛋白' ? 4 : meta?.category === '蔬菜' ? 2.5 : meta?.category === '主食' ? 1 : 0.3;
    items.push({ category: meta?.category ?? '调味', name: kw, amount: `约 ${n} 份`, price: Math.round(price * n * 10) / 10 });
  }
  return items.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name, 'zh-CN'));
}
