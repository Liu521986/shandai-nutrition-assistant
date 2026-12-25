import { authorizeTakeout, databaseError, fail, privateJson, TakeoutError } from '@/lib/takeout-server';
import { numeric } from '@/lib/recommendation';

export async function GET(req: Request) {
  try {
    const auth = await authorizeTakeout(req), url = new URL(req.url), q = url.searchParams.get('q')?.trim() ?? '';
    if (!q || q.length > 120) throw new TakeoutError('请输入完整参考菜名。');
    const { data, error } = await auth.db.from('foods').select('name,base_weight,carbs,sodium,protein,calories').eq('name', q).limit(2);
    databaseError(error, '读取膳待菜品库失败。');
    if (!data?.length) return privateJson({ options: [] });
    if (data.length > 1) throw new TakeoutError('同名参考菜不唯一，不提供自动换算。', 422);
    return privateJson({ options: [{ name: data[0].name, baseWeight: numeric(data[0].base_weight), nutrients: { carbs_g: numeric(data[0].carbs), sodium_mg: numeric(data[0].sodium), protein_g: numeric(data[0].protein), calories: numeric(data[0].calories) } }] });
  } catch (error) { return fail(error); }
}
