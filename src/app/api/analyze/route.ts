import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { numeric, portionFor, type Food } from '@/lib/recommendation';
import { normalizeNutrition } from '@/lib/nutrition-input';

// 从大模型返回中提取 JSON 对象（容忍 markdown 代码块和前后多余文字）。
function extractJson(raw: string): unknown {
  let s = raw.replace(/```(?:json)?/g, '').trim();
  const m = s.match(/\{[\s\S]*\}/);
  if (m) s = m[0];
  return JSON.parse(s);
}

// 图片识别用 glm-4v-flash，耗时较长；放宽 Vercel 免费版函数超时上限（免费版最大 60s）
export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    const imageBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64 : '';
    const weight = numeric(body.weightG);
    
    if (!imageBase64 && (!text || !weight)) {
      return NextResponse.json({ error: '请填写菜品名称和大于 0 的重量，或提供食物图片。' }, { status: 400 });
    }

    const authorization = req.headers.get('Authorization');
    const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false },
      ...(authorization?.startsWith('Bearer ') ? { global: { headers: { Authorization: authorization } } } : {}),
    });

    // 辅助函数：把数值保留两位小数
    const formatNum = (val: number | null) => {
      if (val === null || val === undefined) return null;
      return Number(Number(val).toFixed(2));
    };

    async function fromLibrary(name: string, grams: number) {
      let { data, error } = await db.from('foods')
        .select('name,base_weight,carbs,sodium,protein,calories,fat,fiber,potassium')
        .eq('name', name).limit(2);
      
      if (error) throw new Error('FOOD_LIBRARY_UNAVAILABLE');
      if (!data || data.length === 0) {
        const fuzzy = await db.from('foods')
          .select('name,base_weight,carbs,sodium,protein,calories,fat,fiber,potassium')
          .ilike('name', `%${name}%`).limit(2);
        data = fuzzy.data;
        error = fuzzy.error;
      }

      if (error) throw new Error('FOOD_LIBRARY_UNAVAILABLE');
      if (!data || data.length !== 1) return null;

      const result = portionFor(data[0] as Food, grams);
      if (!result) return null;

      return result;
    }

    if (!imageBase64) {
      const found = await fromLibrary(text, weight!);
      if (found) return NextResponse.json({ ...found, source: 'foods' });
    }

    const apiKey = process.env.ZHIPU_API_KEY;
    if (!apiKey) return NextResponse.json({ error: '菜库未能提供完整匹配数据，且尚未配置 AI 估算服务。' }, { status: 503 });

    // 文字输入用文本模型，图片才用视觉模型（与其它 AI 接口保持一致）。
    const model = imageBase64 ? 'glm-4v-flash' : 'glm-4-flash';
    const instruction = '请估算这份食物的总营养（整份总量，不是每100克含量）。有指定克数时只估算该份量的总营养；未指定克数时根据照片估计实际份量。你必须只返回一个JSON对象，字段：food_name(字符串)、weight_g(数字,克)、carbs_g(数字,克)、sodium_mg(数字,毫克)、calories(数字,千卡)、protein_g(数字或null,克)。碳水、钠、热量必须给出数字估计值——这是估算，会在记录中标注为估算来源；不确定时给一个保守估计，但不要把未知当成0。不要输出markdown代码块或任何多余文字。';
    const content = imageBase64
      ? [{ type: 'image_url', image_url: { url: imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64 } }, { type: 'text', text: instruction }]
      : '菜品：' + JSON.stringify(text) + '；重量：' + weight + '克。' + instruction;

    const required = ['carbs_g', 'sodium_mg', 'calories'] as const;
    let partial: { estimate: ReturnType<typeof normalizeNutrition>; missing: (typeof required)[number][] } | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      const response = await fetch('https://open.bigmodel.cn/api/paas/v4/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey },
        body: JSON.stringify({ 
          model, temperature: 0,
          messages: [
            { role: 'user', content },
            ...(attempt ? [{ role: 'user', content: '上次返回格式异常或字段缺失，请重新估算并只返回完整JSON；碳水、钠、热量必须为数字。' }] : [])
          ] 
        }),
      });

      if (!response.ok) return NextResponse.json({ error: '营养分析服务暂不可用，请稍后重试。' }, { status: 502 });
      
      let estimate;
      try {
        const data = await response.json();
        const raw = data.choices?.[0]?.message?.content;
        if (typeof raw !== 'string') continue;
        estimate = normalizeNutrition(extractJson(raw));
      } catch { continue; }

      if (!imageBase64) { 
        estimate.food_name = text; 
        estimate.weight_g = weight; 
      }

      if (imageBase64 && estimate.food_name && estimate.weight_g) {
        const found = await fromLibrary(estimate.food_name, estimate.weight_g);
        if (found) return NextResponse.json({ ...found, source: 'foods' });
      }

      if (!estimate.food_name || !estimate.weight_g) continue;
      const missing = required.filter(key => estimate[key] === null);
      if (!missing.length) {
        const formattedEstimate = {
          ...estimate,
          weight_g: formatNum(estimate.weight_g),
          carbs_g: formatNum(estimate.carbs_g),
          sodium_mg: formatNum(estimate.sodium_mg),
          protein_g: formatNum(estimate.protein_g),
          calories: formatNum(estimate.calories),
        };
        return NextResponse.json({ ...formattedEstimate, source: 'ai' });
      }

      // 保留「有菜名和重量、但个别营养字段缺失」的估算，供前端展示并手动补充，而不是直接报错。
      if (missing.length < required.length && (!partial || missing.length < partial.missing.length)) {
        partial = { estimate, missing };
      }
    }

    if (partial) {
      const { estimate, missing } = partial;
      return NextResponse.json({
        food_name: estimate.food_name,
        weight_g: formatNum(estimate.weight_g),
        carbs_g: formatNum(estimate.carbs_g),
        sodium_mg: formatNum(estimate.sodium_mg),
        protein_g: formatNum(estimate.protein_g),
        calories: formatNum(estimate.calories),
        source: 'ai', partial: true, missing,
      });
    }
    
    return NextResponse.json({ error: '暂时无法自动生成完整营养数据，请返回重试，或使用菜库中的准确菜名。此次没有保存记录。' }, { status: 502 });
  } catch (error) {
    if (error instanceof Error && error.message === 'FOOD_LIBRARY_UNAVAILABLE') {
      return NextResponse.json({ error: '菜库暂时读取失败，请检查网络或数据库权限后重试。' }, { status: 503 });
    }
    return NextResponse.json({ error: '营养分析失败，请重试。' }, { status: 500 });
  }
}
