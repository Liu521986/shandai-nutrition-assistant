// 健康指标阈值、低血糖安全规则、15g 快糖口袋方案、吃错了补救建议。
// 仅作日常参考，非医疗诊断。

export type MetricType = 'fasting_glucose' | 'postprandial_glucose' | 'blood_pressure' | 'weight';

export const METRIC_LABELS: Record<MetricType, string> = {
  fasting_glucose: '空腹血糖', postprandial_glucose: '餐后2小时血糖', blood_pressure: '血压', weight: '体重',
};
export const METRIC_UNITS: Record<MetricType, string> = {
  fasting_glucose: 'mmol/L', postprandial_glucose: 'mmol/L', blood_pressure: 'mmHg', weight: 'kg',
};

// 15g 快糖口袋方案（低血糖自救）。
export const FAST_SUGAR = [
  { name: '葡萄糖片', amount: '15 g（约 3–4 片）' },
  { name: '白砂糖 / 方糖', amount: '3 块方糖 或 1 汤匙' },
  { name: '含糖果汁', amount: '半杯（约 120 ml）' },
  { name: '蜂蜜', amount: '1 汤匙' },
  { name: '含糖饮料（可乐等）', amount: '半罐（约 150 ml）' },
];

export type GlucoseStatus = { level: 'low' | 'normal' | 'high' | 'unknown'; text: string };
// 单位 mmol/L
export function glucoseStatus(type: 'fasting_glucose' | 'postprandial_glucose', value: number): GlucoseStatus {
  if (value < 3.9) return { level: 'low', text: '偏低，可能有低血糖风险' };
  if (type === 'fasting_glucose') {
    if (value <= 6.1) return { level: 'normal', text: '空腹血糖在理想范围' };
    if (value <= 7.0) return { level: 'high', text: '空腹血糖偏高' };
    return { level: 'high', text: '空腹血糖明显偏高' };
  }
  if (value <= 7.8) return { level: 'normal', text: '餐后血糖在理想范围' };
  return { level: 'high', text: '餐后血糖偏高' };
}

export function bpStatus(sys: number, dia: number): { level: 'normal' | 'high'; text: string } {
  if (sys < 140 && dia < 90) return { level: 'normal', text: '血压在可接受范围' };
  return { level: 'high', text: '血压偏高，请关注低钠饮食并遵医嘱' };
}

// 吃错了的补救建议（按超标类型）。
export type OverType = 'carbs' | 'sodium' | 'both';
export function remediation(over: OverType): string {
  if (over === 'carbs') return '下一餐主食减半、多吃蔬菜；饭后散步 20–30 分钟有助利用血糖。';
  if (over === 'sodium') return '下一餐尽量清淡；多喝水，选高钾蔬菜（菠菜、番茄、冬瓜）帮助排出多余钠。';
  return '下一餐减主食、多吃蔬菜；饭后散步 20–30 分钟；今天多喝水、清淡饮食。';
}

// 判断是否使用易致低血糖的药物（口服磺脲类/格列类、或胰岛素），仅靠用户自报。
export const HYPOGLYCEMIC_MEDS = ['胰岛素', '格列', '磺脲', '格列美脲', '格列齐特', '格列吡嗪', '格列本脲'];
export function mayCauseHypoglycemia(meds: string[]): boolean {
  return meds.some(m => HYPOGLYCEMIC_MEDS.some(k => m.includes(k)));
}

// 耐储存平价蛋白清单（低收入/可及性友好）。
export const AFFORDABLE_PROTEIN = [
  { name: '鸡蛋', note: '最便宜的优质蛋白，约 1 元/个，可水煮/蒸蛋' },
  { name: '豆腐/豆干', note: '植物蛋白，价低且低脂，适合替代部分肉类' },
  { name: '冷冻鱼柳/冻虾仁', note: '比活鲜便宜且耐放，白灼/清蒸少油' },
  { name: '鸡胸肉', note: '低脂高蛋白，冷冻分装更省钱' },
  { name: '罐头豆类（鹰嘴豆/芸豆）', note: '耐储存，可入汤入沙拉，注意选无盐款' },
  { name: '牛奶/无糖酸奶', note: '平价蛋白+钙，选无糖' },
];
