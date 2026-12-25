// 治疗性烹饪执行引擎：把一道菜改造成适合慢病（控糖/低钠）的步骤序列，
// 每一步都内嵌一条 safety 动作；同时给出份量、食材清单、人均成本与平价替换。
// 本模块是日常参考，不是临床营养处方。
import { strings, type Disease } from './recommendation';

export type SafetyNote = { title: string; detail: string };
export type CookingStep = { index: number; title: string; detail: string; minutes: number; safety: SafetyNote };
export type Ingredient = {
  name: string; amount: string; price: number;           // 元（人份）
  swap?: { name: string; amount: string; price: number; note: string };
};
export type DishGuide = {
  name: string;
  disease: Disease;
  diseaseLabel: string;
  adjust: string;                 // 针对疾病的整体改造说明
  portion: string;                // 份量指南
  ingredients: Ingredient[];
  steps: CookingStep[];
  totalPrice: number;             // 人均成本（元）
  budgetLevel: '低' | '中' | '高';
  swaps: string[];                // 可负担/可及性替换建议
  source: 'curated' | 'template' | 'ai';
};

const DISEASE_LABEL: Record<Disease, string> = {
  none: '日常健康', diabetes: '控糖', hypertension: '低钠', both: '控糖+低钠',
};

function diseaseLabel(d: Disease) { return DISEASE_LABEL[d] ?? '日常健康'; }

// 按“步骤类型 × 疾病”给出 safety 动作。
function safety(disease: Disease, kind: string): SafetyNote {
  if (disease === 'diabetes' || disease === 'both') {
    if (kind === 'season') return { title: '控糖调味', detail: '不加糖、少放含糖酱料；用葱姜蒜、菌菇、醋、香辛料提味，如需甜味用少量代糖或洋葱/番茄的自然甜。' };
    if (kind === 'starch') return { title: '控糖主食', detail: '主食总量按份量指南控制；优先杂粮/全麦，避免额外勾芡和糖水。' };
  }
  if (disease === 'hypertension' || disease === 'both') {
    if (kind === 'season') return { title: '控盐', detail: '每人份食盐 ≤ 2 g，用低钠酱油或直接减半；用醋、柠檬、葱姜蒜、香辛料补味。' };
    if (kind === 'salt') return { title: '控盐处理', detail: '咸味食材（腌菜、酱、火腿）先用清水冲洗/浸泡去盐，或用新鲜食材替换。' };
  }
  switch (kind) {
    case 'prep': return { title: '安全清洗', detail: '生熟分开，蔬菜流水洗净；肉类冷藏解冻，不反复冻融。' };
    case 'cut': return { title: '安全切配', detail: '生熟砧板刀具分开；蔬菜现切现做，不长时间浸泡以免营养流失。' };
    case 'blanch': return { title: '焯水', detail: '绿叶菜快速焯水去草酸；肉类焯水去浮沫，减少嘌呤与油脂。' };
    case 'oil': return { title: '少油', detail: '用不粘锅或喷油壶，每人份烹调用油 ≤ 5 g，避免二次用油。' };
    case 'cook': return { title: '温和烹饪', detail: '优先蒸、煮、炖、白灼，替代煎炸；确需煎时用小火少油。' };
    case 'done': return { title: '控温出锅', detail: '出锅即食，避免长时间保温；剩菜及时冷藏，食用前彻底加热。' };
    case 'plate': return { title: '按份量盛取', detail: '按份量指南装盘，先盛蔬菜和蛋白质，主食最后装，避免超量。' };
    default: return { title: '安全提示', detail: '全程保持厨具清洁，食材新鲜，不确定用量时宁少勿多。' };
  }
}

// —— 常用中餐治疗性改造步骤库（覆盖常见菜，含成本与平价替换） ——
// 价格为“人份”粗估（元），仅用于可负担性排序，非市场精确价。
const CURATED: Record<string, Omit<DishGuide, 'disease' | 'diseaseLabel' | 'adjust' | 'source'>> = {
  '清蒸鲈鱼': {
    name: '清蒸鲈鱼', portion: '鱼肉约 120 g，配 150 g 蔬菜',
    ingredients: [
      { name: '鲈鱼', amount: '1 条（约 250 g）', price: 8, swap: { name: '罗非鱼/鳕鱼', amount: '250 g', price: 5, note: '价格更低，蛋白相近' } },
      { name: '姜葱', amount: '适量', price: 0.5 },
      { name: '低钠酱油', amount: '1 勺（约 8 g）', price: 0.3 },
      { name: '食用油', amount: '5 g', price: 0.3 },
    ],
    steps: [
      { index: 1, title: '处理', detail: '鲈鱼去鳞去内脏洗净，两面划刀，用姜片和少量料酒腌 10 分钟去腥。', minutes: 10, safety: safety('hypertension', 'prep') },
      { index: 2, title: '上锅蒸', detail: '水开后大火蒸 8 分钟，关火再焖 2 分钟，倒掉盘中腥水。', minutes: 10, safety: safety('hypertension', 'cook') },
      { index: 3, title: '调味', detail: '铺葱丝，淋低钠酱油，浇少许热油激香（油 ≤ 5 g）。', minutes: 3, safety: safety('hypertension', 'season') },
      { index: 4, title: '装盘', detail: '按份量盛取，配焯水青菜同食。', minutes: 2, safety: safety('hypertension', 'plate') },
    ],
    totalPrice: 9, budgetLevel: '中', swaps: ['鲈鱼可换罗非鱼/冻鳕鱼，每餐省约 3 元'],
  },
  '清蒸鱼': {
    name: '清蒸鱼', portion: '鱼肉约 120 g，配 150 g 蔬菜',
    ingredients: [
      { name: '淡水鱼', amount: '250 g', price: 7, swap: { name: '冻鱼柳', amount: '250 g', price: 5, note: '冷冻更耐存放、更便宜' } },
      { name: '姜葱', amount: '适量', price: 0.5 },
      { name: '低钠酱油', amount: '1 勺', price: 0.3 },
      { name: '食用油', amount: '5 g', price: 0.3 },
    ],
    steps: [
      { index: 1, title: '处理', detail: '鱼洗净划刀，用姜、少量料酒腌 10 分钟。', minutes: 10, safety: safety('hypertension', 'prep') },
      { index: 2, title: '清蒸', detail: '水开大火蒸 8 分钟，倒掉腥水。', minutes: 8, safety: safety('hypertension', 'cook') },
      { index: 3, title: '调味装盘', detail: '葱丝 + 低钠酱油，热油少许激香。', minutes: 3, safety: safety('hypertension', 'season') },
    ],
    totalPrice: 8, budgetLevel: '中', swaps: ['冻鱼柳比活鱼便宜且耐放'],
  },
  '白灼虾': {
    name: '白灼虾', portion: '虾约 100 g（约 8–10 只），配蔬菜',
    ingredients: [
      { name: '鲜虾/冻虾', amount: '200 g', price: 8, swap: { name: '冷冻虾仁', amount: '150 g', price: 6, note: '冻虾仁性价比更高' } },
      { name: '姜', amount: '2 片', price: 0.2 },
      { name: '蘸汁（低钠酱油+醋）', amount: '1 勺', price: 0.3 },
    ],
    steps: [
      { index: 1, title: '处理', detail: '虾去虾线洗净（冻虾冷水解冻）。', minutes: 5, safety: safety('hypertension', 'prep') },
      { index: 2, title: '白灼', detail: '水沸后下姜片和虾，煮 2–3 分钟至变红卷曲即捞出，不过久。', minutes: 3, safety: safety('hypertension', 'cook') },
      { index: 3, title: '蘸食', detail: '低钠酱油加少许醋做蘸汁，控制蘸取量。', minutes: 1, safety: safety('hypertension', 'season') },
    ],
    totalPrice: 8.5, budgetLevel: '中', swaps: ['冻虾仁便宜且免剥壳，控制蘸汁盐量'],
  },
  '清炒西兰花': {
    name: '清炒西兰花', portion: '约 200 g',
    ingredients: [
      { name: '西兰花', amount: '250 g', price: 3, swap: { name: '菜花/包菜', amount: '250 g', price: 2, note: '价格更低，口感相近' } },
      { name: '蒜', amount: '2 瓣', price: 0.2 },
      { name: '食用油', amount: '5 g', price: 0.3 },
      { name: '盐', amount: '≤ 1 g', price: 0.05 },
    ],
    steps: [
      { index: 1, title: '处理', detail: '西兰花切小朵，盐水浸泡 5 分钟后流水冲净。', minutes: 6, safety: safety('none', 'prep') },
      { index: 2, title: '焯水', detail: '沸水加几滴油焯 1 分钟，捞出沥干（保持脆绿、去农残）。', minutes: 2, safety: safety('none', 'blanch') },
      { index: 3, title: '快炒', detail: '少油爆香蒜末，下西兰花大火快炒 1–2 分钟。', minutes: 2, safety: safety('none', 'oil') },
      { index: 4, title: '调味出锅', detail: '出锅前少量盐调味即可。', minutes: 1, safety: safety('hypertension', 'season') },
    ],
    totalPrice: 3.5, budgetLevel: '低', swaps: ['西兰花可换应季绿叶菜/菜花，更便宜'],
  },
  '番茄炒蛋': {
    name: '番茄炒蛋', portion: '蛋约 1 个 + 番茄 150 g',
    ingredients: [
      { name: '番茄', amount: '2 个（约 250 g）', price: 2 },
      { name: '鸡蛋', amount: '1–2 个', price: 1.5 },
      { name: '食用油', amount: '5 g', price: 0.3 },
      { name: '盐', amount: '≤ 1 g', price: 0.05 },
    ],
    steps: [
      { index: 1, title: '备料', detail: '番茄切块，鸡蛋打散（不加盐）。', minutes: 4, safety: safety('none', 'cut') },
      { index: 2, title: '炒蛋', detail: '少油炒散鸡蛋盛出，避免过老。', minutes: 2, safety: safety('none', 'oil') },
      { index: 3, title: '炒番茄', detail: '下番茄炒出汁，可加 2 勺清水焖软。', minutes: 3, safety: safety('diabetes', 'season') },
      { index: 4, title: '合炒调味', detail: '回锅鸡蛋，加少量盐翻匀出锅。', minutes: 1, safety: safety('hypertension', 'season') },
    ],
    totalPrice: 3.8, budgetLevel: '低', swaps: ['鸡蛋是低成本优质蛋白，可多放 1 个蛋少放油'],
  },
  '西红柿炒鸡蛋': {
    name: '西红柿炒鸡蛋', portion: '蛋约 1 个 + 番茄 150 g',
    ingredients: [
      { name: '西红柿', amount: '250 g', price: 2 }, { name: '鸡蛋', amount: '2 个', price: 1.5 },
      { name: '食用油', amount: '5 g', price: 0.3 }, { name: '盐', amount: '≤ 1 g', price: 0.05 },
    ],
    steps: [
      { index: 1, title: '备料', detail: '西红柿切块，鸡蛋打散。', minutes: 4, safety: safety('none', 'cut') },
      { index: 2, title: '炒蛋', detail: '少油炒散鸡蛋盛出。', minutes: 2, safety: safety('none', 'oil') },
      { index: 3, title: '炒番茄', detail: '下番茄炒出汁，加清水焖软。', minutes: 3, safety: safety('diabetes', 'season') },
      { index: 4, title: '合炒调味', detail: '回锅鸡蛋，少量盐翻匀。', minutes: 1, safety: safety('hypertension', 'season') },
    ],
    totalPrice: 3.8, budgetLevel: '低', swaps: ['鸡蛋是最实惠的优质蛋白'],
  },
  '冬瓜汤': {
    name: '冬瓜汤', portion: '约 250 ml',
    ingredients: [
      { name: '冬瓜', amount: '300 g', price: 2 },
      { name: '虾皮/姜', amount: '少许', price: 0.3 },
      { name: '盐', amount: '≤ 1 g', price: 0.05 },
    ],
    steps: [
      { index: 1, title: '备料', detail: '冬瓜去皮切片，虾皮温水泡软（去部分盐分）。', minutes: 5, safety: safety('hypertension', 'salt') },
      { index: 2, title: '煮汤', detail: '水沸下冬瓜和姜片，煮 8–10 分钟至透明。', minutes: 10, safety: safety('none', 'cook') },
      { index: 3, title: '调味', detail: '关火前少量盐，虾皮已咸则不再加盐。', minutes: 1, safety: safety('hypertension', 'season') },
    ],
    totalPrice: 2.3, budgetLevel: '低', swaps: ['冬瓜是廉价高钾低钠蔬菜，虾皮可省以再降盐'],
  },
  '杂粮粥': {
    name: '杂粮粥', portion: '熟粥约 250 g（杂粮干重约 50 g）',
    ingredients: [
      { name: '燕麦/小米/糙米', amount: '共 50 g', price: 1, swap: { name: '玉米碴/荞麦', amount: '50 g', price: 0.8, note: '粗粮更耐饿、GI 更低' } },
      { name: '水', amount: '约 600 ml', price: 0 },
    ],
    steps: [
      { index: 1, title: '备料', detail: '杂粮淘洗（不浸泡过久）。', minutes: 2, safety: safety('none', 'prep') },
      { index: 2, title: '熬煮', detail: '大火煮开转小火熬 30–40 分钟，或电饭煲预约。', minutes: 35, safety: safety('diabetes', 'starch') },
      { index: 3, title: '盛取', detail: '不加糖，按份量盛取，可配 1 个水煮蛋。', minutes: 1, safety: safety('diabetes', 'plate') },
    ],
    totalPrice: 1, budgetLevel: '低', swaps: ['粗粮比精米更控糖且价格相当'],
  },
  '蒸紫薯': {
    name: '蒸紫薯', portion: '紫薯约 150 g（约 1 小个）',
    ingredients: [{ name: '紫薯', amount: '150 g', price: 1.5, swap: { name: '红薯/山药', amount: '150 g', price: 1.2, note: '同为优质粗粮主食' } }],
    steps: [
      { index: 1, title: '清洗', detail: '紫薯刷洗干净（带皮蒸更锁营养）。', minutes: 2, safety: safety('none', 'prep') },
      { index: 2, title: '蒸制', detail: '水开上锅蒸 20–25 分钟至筷子可穿透。', minutes: 22, safety: safety('none', 'cook') },
      { index: 3, title: '控量食用', detail: '作为主食按份量食用，替换白米饭。', minutes: 1, safety: safety('diabetes', 'starch') },
    ],
    totalPrice: 1.5, budgetLevel: '低', swaps: ['红薯/山药/土豆同价或更低，都是控糖主食'],
  },
  '凉拌黄瓜': {
    name: '凉拌黄瓜', portion: '约 150 g',
    ingredients: [
      { name: '黄瓜', amount: '200 g', price: 1.5 },
      { name: '蒜、醋', amount: '适量', price: 0.2 },
      { name: '盐', amount: '≤ 0.5 g', price: 0.03 },
      { name: '香油', amount: '几滴', price: 0.1 },
    ],
    steps: [
      { index: 1, title: '处理', detail: '黄瓜洗净拍碎（或切段），不用盐杀水。', minutes: 3, safety: safety('none', 'cut') },
      { index: 2, title: '调味', detail: '加蒜末、醋、几滴香油，少量盐拌匀。', minutes: 1, safety: safety('hypertension', 'season') },
      { index: 3, title: '即拌即食', detail: '现拌现吃，避免久置出水。', minutes: 0, safety: safety('none', 'done') },
    ],
    totalPrice: 1.8, budgetLevel: '低', swaps: ['黄瓜/番茄/生菜等时令蔬菜价低且低钠'],
  },
  '上汤娃娃菜': {
    name: '上汤娃娃菜', portion: '约 200 g',
    ingredients: [
      { name: '娃娃菜', amount: '250 g', price: 2.5, swap: { name: '白菜/生菜', amount: '250 g', price: 1.5, note: '更便宜' } },
      { name: '皮蛋/咸蛋', amount: '半个（可选）', price: 0.8 },
      { name: '盐', amount: '≤ 1 g', price: 0.05 },
    ],
    steps: [
      { index: 1, title: '处理', detail: '娃娃菜纵向切条洗净，皮蛋切丁（咸蛋减量）。', minutes: 4, safety: safety('hypertension', 'salt') },
      { index: 2, title: '煮制', detail: '少油炒香蒜末，加水烧开下娃娃菜煮软。', minutes: 5, safety: safety('none', 'cook') },
      { index: 3, title: '调味', detail: '加皮蛋丁提鲜，咸味食材已含盐则少放盐。', minutes: 1, safety: safety('hypertension', 'season') },
    ],
    totalPrice: 3.3, budgetLevel: '低', swaps: ['可去掉皮蛋咸蛋，改用香菇提鲜，进一步降钠'],
  },
  '丝瓜蛋汤': {
    name: '丝瓜蛋汤', portion: '约 250 ml',
    ingredients: [
      { name: '丝瓜', amount: '250 g', price: 2 }, { name: '鸡蛋', amount: '1 个', price: 0.8 },
      { name: '盐', amount: '≤ 1 g', price: 0.05 },
    ],
    steps: [
      { index: 1, title: '备料', detail: '丝瓜去皮切滚刀块，鸡蛋打散。', minutes: 4, safety: safety('none', 'cut') },
      { index: 2, title: '煮汤', detail: '水沸下丝瓜煮 3 分钟至软。', minutes: 3, safety: safety('none', 'cook') },
      { index: 3, title: '淋蛋调味', detail: '淋入蛋液成蛋花，少量盐调味。', minutes: 1, safety: safety('hypertension', 'season') },
    ],
    totalPrice: 2.8, budgetLevel: '低', swaps: ['丝瓜可换冬瓜/黄瓜，同为低钠高钾蔬菜'],
  },
  '白灼秋葵': {
    name: '白灼秋葵', portion: '约 150 g',
    ingredients: [
      { name: '秋葵', amount: '200 g', price: 3, swap: { name: '荷兰豆/芦笋', amount: '200 g', price: 2.5, note: '应季替换更便宜' } },
      { name: '低钠酱油', amount: '半勺', price: 0.2 },
    ],
    steps: [
      { index: 1, title: '处理', detail: '秋葵洗净，不去蒂（防粘液流失）。', minutes: 3, safety: safety('none', 'prep') },
      { index: 2, title: '白灼', detail: '水沸下秋葵煮 2 分钟，捞出过凉水。', minutes: 3, safety: safety('none', 'blanch') },
      { index: 3, title: '蘸食', detail: '低钠酱油做蘸汁，控制蘸取量。', minutes: 1, safety: safety('hypertension', 'season') },
    ],
    totalPrice: 3.2, budgetLevel: '低', swaps: ['秋葵可换应季绿叶菜白灼'],
  },
  '香菇青菜': {
    name: '香菇青菜', portion: '约 200 g',
    ingredients: [
      { name: '青菜/油菜', amount: '250 g', price: 2 }, { name: '香菇', amount: '3 朵', price: 1.5 },
      { name: '食用油', amount: '5 g', price: 0.3 }, { name: '盐', amount: '≤ 1 g', price: 0.05 },
    ],
    steps: [
      { index: 1, title: '处理', detail: '青菜洗净，香菇切片。', minutes: 4, safety: safety('none', 'cut') },
      { index: 2, title: '焯水', detail: '青菜沸水快焯 30 秒捞出。', minutes: 1, safety: safety('none', 'blanch') },
      { index: 3, title: '炒制', detail: '少油炒香香菇，再下青菜快炒。', minutes: 3, safety: safety('none', 'oil') },
      { index: 4, title: '调味', detail: '少量盐，借香菇自然鲜味。', minutes: 1, safety: safety('hypertension', 'season') },
    ],
    totalPrice: 3.8, budgetLevel: '低', swaps: ['香菇是天然“增鲜剂”，可减少用盐'],
  },
  '芹菜炒肉': {
    name: '芹菜炒肉', portion: '瘦肉约 75 g + 芹菜 150 g',
    ingredients: [
      { name: '瘦猪肉/鸡胸', amount: '100 g', price: 4, swap: { name: '鸡胸肉/豆腐', amount: '100 g', price: 3, note: '鸡胸更便宜低脂' } },
      { name: '芹菜', amount: '200 g', price: 2 }, { name: '食用油', amount: '5 g', price: 0.3 },
      { name: '盐', amount: '≤ 1 g', price: 0.05 },
    ],
    steps: [
      { index: 1, title: '处理', detail: '瘦肉切丝，用少许料酒、姜腌 10 分钟（不额外加盐）。', minutes: 10, safety: safety('hypertension', 'prep') },
      { index: 2, title: '焯水', detail: '芹菜切段焯水 30 秒捞出。', minutes: 1, safety: safety('none', 'blanch') },
      { index: 3, title: '炒肉', detail: '少油滑炒肉丝至变色。', minutes: 2, safety: safety('none', 'oil') },
      { index: 4, title: '合炒调味', detail: '下芹菜快炒，少量盐出锅。', minutes: 2, safety: safety('hypertension', 'season') },
    ],
    totalPrice: 6.3, budgetLevel: '中', swaps: ['猪肉换鸡胸或豆腐，更便宜更低脂'],
  },
  '虾仁蒸蛋': {
    name: '虾仁蒸蛋', portion: '蛋 1–2 个 + 虾仁 50 g',
    ingredients: [
      { name: '鸡蛋', amount: '2 个', price: 1.5 }, { name: '虾仁', amount: '60 g', price: 3, swap: { name: '豆腐', amount: '100 g', price: 1, note: '更低成本蛋白' } },
      { name: '低钠酱油', amount: '几滴', price: 0.1 },
    ],
    steps: [
      { index: 1, title: '备料', detail: '鸡蛋打散加温水（约 1:1.2），过筛去泡；虾仁洗净。', minutes: 5, safety: safety('none', 'cut') },
      { index: 2, title: '蒸制', detail: '盖上保鲜膜（扎孔）水开小火蒸 8 分钟，中途摆虾仁。', minutes: 8, safety: safety('none', 'cook') },
      { index: 3, title: '调味', detail: '出锅淋几滴低钠酱油，不另加盐。', minutes: 1, safety: safety('hypertension', 'season') },
    ],
    totalPrice: 4.6, budgetLevel: '中', swaps: ['虾仁可换豆腐/香菇，成本减半'],
  },
  '蛋炒饭': {
    name: '蛋炒饭', portion: '米饭约 150 g（减半精米、加蔬菜）',
    ingredients: [
      { name: '剩米饭（杂粮更佳）', amount: '150 g', price: 0.5 },
      { name: '鸡蛋', amount: '1 个', price: 0.8 },
      { name: '胡萝卜/豌豆/葱花', amount: '共 80 g', price: 1 },
      { name: '食用油', amount: '5 g', price: 0.3 },
      { name: '盐', amount: '≤ 0.5 g', price: 0.03 },
    ],
    steps: [
      { index: 1, title: '备料', detail: '蔬菜切丁，鸡蛋打散。', minutes: 4, safety: safety('none', 'cut') },
      { index: 2, title: '炒蛋', detail: '少油炒散鸡蛋盛出。', minutes: 1, safety: safety('none', 'oil') },
      { index: 3, title: '炒饭', detail: '下蔬菜丁和米饭翻炒，加回鸡蛋。', minutes: 3, safety: safety('diabetes', 'starch') },
      { index: 4, title: '调味', detail: '少量盐，靠葱香提味。', minutes: 1, safety: safety('hypertension', 'season') },
    ],
    totalPrice: 2.6, budgetLevel: '低', swaps: ['用剩饭+鸡蛋+冻蔬菜丁，是最省钱的饱腹餐'],
  },
  '麻婆豆腐': {
    name: '麻婆豆腐（低钠改造）', portion: '豆腐约 150 g',
    ingredients: [
      { name: '豆腐', amount: '200 g', price: 1.5 },
      { name: '瘦牛肉末', amount: '30 g', price: 2, swap: { name: '香菇末', amount: '30 g', price: 1, note: '更便宜且低脂' } },
      { name: '豆瓣酱（减半）', amount: '半勺', price: 0.3 },
      { name: '食用油', amount: '5 g', price: 0.3 },
    ],
    steps: [
      { index: 1, title: '处理', detail: '豆腐切块，沸水加少许盐焯 1 分钟定型去豆腥。', minutes: 3, safety: safety('none', 'blanch') },
      { index: 2, title: '炒料', detail: '少油炒香肉末和少量豆瓣酱（减半），不加额外盐。', minutes: 3, safety: safety('hypertension', 'season') },
      { index: 3, title: '烧制', detail: '加半碗水，下豆腐小火烧 3–5 分钟入味。', minutes: 5, safety: safety('none', 'cook') },
      { index: 4, title: '收汁', detail: '薄芡收汁，出锅撒葱花。', minutes: 2, safety: safety('diabetes', 'starch') },
    ],
    totalPrice: 4.1, budgetLevel: '低', swaps: ['豆腐是高性价比优质蛋白；豆瓣酱减半+不加盐，钠大幅下降'],
  },
  '红烧肉': {
    name: '红烧肉（少油少糖改造）', portion: '五花肉约 75 g，配大量蔬菜',
    ingredients: [
      { name: '五花肉', amount: '120 g', price: 5, swap: { name: '瘦五花/后腿肉', amount: '120 g', price: 4.5, note: '减少饱和脂肪' } },
      { name: '生抽（低钠）', amount: '1 勺', price: 0.3 },
      { name: '冰糖（减半）', amount: '3–4 粒', price: 0.2 },
      { name: '姜、八角', amount: '少许', price: 0.3 },
      { name: '配菜（萝卜/笋）', amount: '150 g', price: 1.5 },
    ],
    steps: [
      { index: 1, title: '处理焯水', detail: '五花肉切块冷水下锅焯水，撇浮沫捞出。', minutes: 5, safety: safety('none', 'blanch') },
      { index: 2, title: '煸炒去油', detail: '少油煸炒肉块至出油，倒掉多余油脂。', minutes: 5, safety: safety('none', 'oil') },
      { index: 3, title: '红烧', detail: '加低钠生抽、少量冰糖和香料，加热水没过，小火炖 40 分钟。', minutes: 40, safety: safety('hypertension', 'season') },
      { index: 4, title: '加配菜', detail: '下萝卜/笋再炖 15 分钟收汁，配菜量加倍以稀释肉量。', minutes: 15, safety: safety('diabetes', 'starch') },
    ],
    totalPrice: 7.3, budgetLevel: '中', swaps: ['用萝卜/笋等配菜“扩容”，肉量减半、成本下降、更饱腹'],
  },
  '宫保鸡丁': {
    name: '宫保鸡丁（低钠低糖改造）', portion: '鸡丁约 100 g + 配菜 100 g',
    ingredients: [
      { name: '鸡胸肉', amount: '150 g', price: 4, swap: { name: '鸡腿肉/豆腐丁', amount: '150 g', price: 3.5, note: '豆腐更便宜' } },
      { name: '黄瓜、胡萝卜', amount: '各 50 g', price: 1.5 },
      { name: '花生米（减量）', amount: '15 g', price: 0.4 },
      { name: '低钠酱油+醋', amount: '各半勺', price: 0.3 },
      { name: '糖（不加或少加）', amount: '极少', price: 0.05 },
    ],
    steps: [
      { index: 1, title: '处理', detail: '鸡胸切丁，用姜、少量料酒腌 10 分钟。', minutes: 10, safety: safety('none', 'prep') },
      { index: 2, title: '炒鸡丁', detail: '少油滑炒鸡丁至变色盛出。', minutes: 3, safety: safety('none', 'oil') },
      { index: 3, title: '炒配菜', detail: '下黄瓜胡萝卜丁快炒。', minutes: 2, safety: safety('none', 'cook') },
      { index: 4, title: '调味', detail: '低钠酱油+醋调汁，不加糖，回锅鸡丁翻匀，撒少量花生。', minutes: 2, safety: safety('diabetes', 'season') },
    ],
    totalPrice: 6.2, budgetLevel: '中', swaps: ['经典甜口改为咸鲜微酸，去糖后更控糖'],
  },
  '水煮牛肉': {
    name: '水煮牛肉（低油低钠改造）', portion: '牛肉约 100 g + 蔬菜 200 g',
    ingredients: [
      { name: '瘦牛肉', amount: '150 g', price: 6, swap: { name: '鸡胸/豆制品', amount: '150 g', price: 3.5, note: '更便宜低脂' } },
      { name: '生菜/豆芽', amount: '250 g', price: 2 },
      { name: '豆瓣酱（减半）', amount: '半勺', price: 0.3 },
      { name: '食用油', amount: '3 g', price: 0.2 },
    ],
    steps: [
      { index: 1, title: '处理', detail: '牛肉切薄片，用少量淀粉和蛋清抓匀（不加盐）。', minutes: 8, safety: safety('hypertension', 'prep') },
      { index: 2, title: '焯菜', detail: '生菜/豆芽焯水垫底。', minutes: 2, safety: safety('none', 'blanch') },
      { index: 3, title: '煮肉', detail: '清水加少量豆瓣酱煮开，下牛肉片滑熟。', minutes: 3, safety: safety('hypertension', 'season') },
      { index: 4, title: '出锅', detail: '肉连汤倒入菜上，不再淋热油（省掉大量油脂）。', minutes: 1, safety: safety('none', 'oil') },
    ],
    totalPrice: 8.5, budgetLevel: '中', swaps: ['去掉最后淋油，减半豆瓣酱，钠和脂肪大幅下降'],
  },
  '糖醋排骨': {
    name: '糖醋排骨（减糖减盐改造）', portion: '排骨约 100 g',
    ingredients: [
      { name: '排骨', amount: '200 g', price: 7, swap: { name: '鸡肉块', amount: '200 g', price: 5, note: '更便宜' } },
      { name: '番茄酱/醋', amount: '各 1 勺', price: 0.4 },
      { name: '糖（减半或不加）', amount: '极少', price: 0.05 },
      { name: '姜、料酒', amount: '少许', price: 0.2 },
    ],
    steps: [
      { index: 1, title: '处理焯水', detail: '排骨冷水下锅焯水去浮沫。', minutes: 5, safety: safety('none', 'blanch') },
      { index: 2, title: '炖熟', detail: '加热水、姜、料酒小火炖 30 分钟至软烂。', minutes: 30, safety: safety('none', 'cook') },
      { index: 3, title: '收汁', detail: '用番茄酱+醋调酸甜，几乎不加糖，大火收汁。', minutes: 5, safety: safety('diabetes', 'season') },
      { index: 4, title: '装盘', detail: '按份量盛取，配 200 g 焯水青菜。', minutes: 2, safety: safety('hypertension', 'plate') },
    ],
    totalPrice: 7.6, budgetLevel: '中', swaps: ['用番茄酱+醋代替糖，酸甜不减、糖分大降'],
  },
};

const CURATED_KEYS = Object.keys(CURATED);

// 关键词匹配：把任意菜名映射到最接近的 curated 菜谱。
function findCurated(name: string): string | undefined {
  const n = name.replace(/\[AI推荐\]\s*/, '').trim();
  if (CURATED[n]) return n;
  const aliases: Record<string, string> = {
    '西红柿炒鸡蛋': '番茄炒蛋', '番茄炒鸡蛋': '番茄炒蛋', '番茄鸡蛋': '番茄炒蛋',
    '清蒸鲈鱼': '清蒸鲈鱼', '蒸鱼': '清蒸鱼', '清蒸': '清蒸鱼',
  };
  if (aliases[n]) return aliases[n];
  for (const key of CURATED_KEYS) {
    if (n.includes(key.replace(/（.*?）/, '')) || key.replace(/（.*?）/, '').includes(n)) return key;
  }
  return undefined;
}

// 依据菜品分类/做法/荤素，生成“治疗性改造”通用步骤（覆盖库里未收录的菜）。
function templateGuide(name: string, disease: Disease, food?: Record<string, unknown>): DishGuide {
  const category = String(food?.dish_category ?? '热菜');
  const methods = strings(food?.cooking_methods);
  const dietType = String(food?.diet_type ?? '半荤半素');
  const isFry = methods.some(m => ['炸', '煎'].includes(m));
  const isStew = methods.some(m => ['炖', '焖', '烧', '卤'].includes(m));
  const isSteamBoil = methods.some(m => ['蒸', '煮', '灼'].includes(m));

  const staplePortion = '主食约 150 g（优先杂粮）';
  const portionMap: Record<string, string> = {
    '主食': staplePortion, '热菜': '约 200 g（蛋白质与蔬菜按 1:2 搭配）',
    '汤羹': '约 250 ml', '凉菜': '约 150 g', '小吃': '作加餐，约 100 g',
  };

  // 治疗性改造：油炸/煎 → 蒸煮少油煎
  const mainMethod = isFry ? '少油快炒/改蒸煮（避免油炸，用不粘锅，油 ≤ 5 g）' : isStew ? '小火炖煮（撇去浮油，减盐调味）' : isSteamBoil ? '蒸/煮/白灼（保留营养，少油）' : '少油快炒';

  // 主食单独处理，避免给米饭/馒头生硬套“焯水、炒菜”模板。
  if (category === '主食') {
    const isPorridge = /粥|羹|糊/.test(name);
    const cookDetail = isPorridge ? '米/杂粮淘洗后加水煮至软烂成粥' : '米淘洗后加水蒸/煮至熟（建议用杂粮或糙米）';
    return {
      name, disease, diseaseLabel: diseaseLabel(disease),
      adjust: `「${name}」作为主食，按${diseaseLabel(disease)}目标控量：优先杂粮、不加糖，配足量蔬菜和蛋白。`,
      portion: '熟主食约 150 g（生重约 50–75 g，杂粮更佳）',
      ingredients: [
        { name: '主食（米/面/杂粮）', amount: '生重 50–75 g', price: 1, swap: { name: '杂粮/糙米/荞麦', amount: '同量', price: 1, note: '更控糖、更耐饿' } },
      ],
      steps: [
        { index: 1, title: '淘洗称量', detail: '按份量称取主食（生重 50–75 g），杂粮提前淘洗。', minutes: 2, safety: safety(disease, 'starch') },
        { index: 2, title: '蒸 / 煮', detail: cookDetail, minutes: isPorridge ? 30 : 20, safety: safety(disease, 'cook') },
        { index: 3, title: '控量装盘', detail: '主食最后装，先盛蔬菜和蛋白；不加糖。', minutes: 1, safety: safety(disease, 'plate') },
      ],
      totalPrice: 1, budgetLevel: '低', swaps: ['杂粮/糙米替代精米精面，控糖更佳', '配 1 个水煮蛋或豆制品补充蛋白'],
      source: 'template',
    };
  }

  const ingredients: Ingredient[] = [];
  if (dietType !== '纯素') ingredients.push({ name: '优质蛋白（瘦肉/鱼/虾/蛋/豆制品）', amount: '100–120 g', price: 4, swap: { name: '豆制品/鸡蛋', amount: '同量', price: 2, note: '更便宜且低脂' } });
  ingredients.push({ name: '蔬菜（绿叶菜/瓜茄/菌菇）', amount: '200 g', price: 2.5, swap: { name: '应季低价蔬菜', amount: '同量', price: 1.5, note: '应季更便宜' } });
  if (category === '主食') ingredients.push({ name: '主食（米/面/杂粮）', amount: '生重 50–75 g', price: 0.8 });
  ingredients.push({ name: '食用油', amount: '≤ 5 g', price: 0.3 });
  ingredients.push({ name: '盐/低钠酱油', amount: '盐 ≤ 1–2 g', price: 0.1 });

  const steps: CookingStep[] = [
    { index: 1, title: '处理与清洗', detail: '食材洗净；肉类改刀后用姜、少量料酒腌制去腥（不额外加盐）。', minutes: 8, safety: safety(disease, 'prep') },
    { index: 2, title: '焯水/预处理', detail: '蔬菜快焯去草酸；肉类焯水去浮沫，减少油脂与嘌呤。', minutes: 3, safety: safety(disease, 'blanch') },
    { index: 3, title: '主烹饪', detail: mainMethod + '，尽量一锅成菜，避免复炸。', minutes: isStew ? 30 : 6, safety: safety(disease, isFry ? 'oil' : 'cook') },
    { index: 4, title: '治疗性调味', detail: '出锅前调味：控盐控糖，用葱姜蒜、醋、菌菇、香辛料补味。', minutes: 2, safety: safety(disease, 'season') },
    { index: 5, title: '装盘控量', detail: '按份量指南盛取，先盛蔬菜和蛋白，主食最后装。', minutes: 1, safety: safety(disease, 'plate') },
  ];
  const totalPrice = Math.round(ingredients.reduce((n, i) => n + i.price, 0) * 10) / 10;
  return {
    name, disease, diseaseLabel: diseaseLabel(disease),
    adjust: `这道「${name}」已按${diseaseLabel(disease)}目标做治疗性改造：${isFry ? '避免油炸改少油做法' : '保持蒸煮炖等温和做法'}，控盐、控糖、增加蔬菜比例。`,
    portion: portionMap[category] ?? '约 200 g',
    ingredients, steps, totalPrice,
    budgetLevel: totalPrice <= 4 ? '低' : totalPrice <= 8 ? '中' : '高',
    swaps: ['优先用豆制品/鸡蛋替代部分肉类以降低成本', '蔬菜选应季低价品种', '用葱姜蒜/菌菇代替高盐调料'],
    source: 'template',
  };
}

// AI 兜底：库里和模板都覆盖不了的菜，用智谱生成治疗性步骤（仅返回结构化 JSON）。
export async function aiGuide(name: string, disease: Disease): Promise<DishGuide | null> {
  const key = process.env.ZHIPU_API_KEY;
  if (!key) return null;
  try {
    const res = await fetch('https://open.bigmodel.cn/api/paas/v4/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify({
        model: 'glm-4-flash',
        messages: [{
          role: 'user',
          content: `你是慢病营养师。请把中餐「${name}」改造成适合「${diseaseLabel(disease)}」的烹饪步骤序列。只返回 JSON（不要 markdown 代码块），结构：{"adjust":"一句话改造说明","portion":"份量指南","ingredients":[{"name":"食材","amount":"用量","price":数字元,"swap":{"name":"平价替代","amount":"用量","price":数字,"note":"说明"}}],"steps":[{"title":"步骤名","detail":"做法","minutes":数字,"safety":"该步的safety动作（控盐/控糖/少油/卫生等）"}],"totalPrice":数字,"budgetLevel":"低|中|高","swaps":["可负担替换建议"]}。要点：控盐（每人份盐≤2g）、控糖（不加糖）、少油（≤5g/人）、优先蒸煮炖、增加蔬菜比例。`,
        }],
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const raw = data?.choices?.[0]?.message?.content;
    if (typeof raw !== 'string') return null;
    const parsed = JSON.parse(raw.replace(/```(?:json)?/g, '').trim());
    const steps = Array.isArray(parsed.steps) ? parsed.steps.map((s: Record<string,unknown>, i: number) => ({
      index: i + 1, title: String(s.title ?? '步骤'), detail: String(s.detail ?? ''),
      minutes: Number(s.minutes) || 5, safety: { title: '安全', detail: String(s.safety ?? '按份量盛取，控盐控糖。') },
    })) : [];
    const ingredients = Array.isArray(parsed.ingredients) ? parsed.ingredients.map((g: Ingredient) => ({
      name: String(g.name ?? ''), amount: String(g.amount ?? ''), price: Number(g.price) || 0,
      ...(g.swap ? { swap: { name: String(g.swap.name ?? ''), amount: String(g.swap.amount ?? ''), price: Number(g.swap.price) || 0, note: String(g.swap.note ?? '') } } : {}),
    })) : [];
    const totalPrice = Number(parsed.totalPrice) || Math.round(ingredients.reduce((n: number, i: { price: number }) => n + i.price, 0) * 10) / 10;
    return {
      name, disease, diseaseLabel: diseaseLabel(disease),
      adjust: String(parsed.adjust ?? ''), portion: String(parsed.portion ?? '约 200 g'),
      ingredients, steps, totalPrice, budgetLevel: parsed.budgetLevel === '高' ? '高' : parsed.budgetLevel === '中' ? '中' : '低',
      swaps: Array.isArray(parsed.swaps) ? parsed.swaps.map(String) : [], source: 'ai',
    };
  } catch {
    return null;
  }
}

export function buildDishGuide(name: string, disease: Disease, food?: Record<string, unknown>): DishGuide {
  const clean = name.replace(/^\[AI推荐\]\s*/, '').trim();
  const key = findCurated(clean);
  if (key) {
    const base = CURATED[key];
    const clauses: string[] = [];
    if (disease === 'hypertension' || disease === 'both') clauses.push('全程控盐（每人份 ≤ 2 g）');
    if (disease === 'diabetes' || disease === 'both') clauses.push('不加糖、控制主食与淀粉');
    clauses.push('优先蒸煮白灼、少油、增加蔬菜');
    return {
      ...base, name: clean, disease, diseaseLabel: diseaseLabel(disease),
      adjust: `「${clean}」已按${diseaseLabel(disease)}目标做治疗性改造：${clauses.join('；')}。`,
      source: 'curated',
    };
  }
  // 未收录的菜走本地模板（按分类/做法/荤素改造），秒回、稳定，避免 AI 兜底过慢/超时。
  return templateGuide(clean, disease, food);
}

export function priceLevel(total: number): '低' | '中' | '高' { return total <= 4 ? '低' : total <= 8 ? '中' : '高'; }
