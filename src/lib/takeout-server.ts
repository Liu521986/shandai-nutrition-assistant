import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import { mapDishTags } from './takeout-search';
import { numeric } from './recommendation';
import { normalizeDish, object, safeLink, text, type Restaurant } from './takeout';

export class TakeoutError extends Error { constructor(message: string, public status = 400) { super(message); } }
export const privateJson = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });
export function fail(error: unknown) {
  return privateJson({ error: error instanceof TakeoutError ? error.message : '选餐服务暂不可用，请稍后重试。' }, error instanceof TakeoutError ? error.status : 500);
}
export async function authorizeTakeout(req: Request) {
  const token = req.headers.get('authorization');
  if (!token?.startsWith('Bearer ')) throw new TakeoutError('请先登录。', 401);
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    global: { headers: { Authorization: token } }, auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: { user }, error } = await db.auth.getUser(token.slice(7));
  if (error && (error.name === 'AuthRetryableFetchError' || (error.status ?? 0) >= 500)) throw new TakeoutError('暂时无法连接登录服务，请稍后重试。', 503);
  if (error || !user) throw new TakeoutError('登录已失效，请重新登录。', 401);
  return { db, user };
}
export function databaseError(error: { code?: string } | null, message: string) {
  if (!error) return;
  if (['42703', 'PGRST204'].includes(error.code ?? '')) throw new TakeoutError(`${message} 数据库缺少所需字段，请核对相应迁移；评价字段请执行 sql/recommendation_feedback.sql。`, 503);
  if (['42P01', 'PGRST205'].includes(error.code ?? '')) throw new TakeoutError(`${message} 数据表不存在或尚未被接口识别；外卖基础表请执行 sql/takeout.sql。`, 503);
  throw new TakeoutError(message, 503);
}
export async function readBody(req: Request, max = 150000) {
  if (Number(req.headers.get('content-length')) > max) throw new TakeoutError('提交内容过大。', 413);
  const raw = await req.text();
  if (raw.length > max) throw new TakeoutError('提交内容过大。', 413);
  try { return object(JSON.parse(raw)); } catch { throw new TakeoutError('请求格式不正确。'); }
}
export function normalizeRestaurant(value: unknown, trusted = false): Restaurant | null {
  const r = object(value), id = text(r.id, 150), name = text(r.name, 120);
  if (!id || !name) return null;
  const dishes = Array.isArray(r.dishes) ? r.dishes.slice(0, 100).map((d, i) => {
    const raw = object(d), dish = normalizeDish(raw, text(raw.id, 120) || 'item-' + i, text(r.source), trusted);
    const stamp = text(raw.fetchedAt);
    if (dish && Number.isFinite(Date.parse(stamp))) dish.fetchedAt = stamp;
    return dish;
  }).filter((d): d is NonNullable<typeof d> => d !== null) : [];
  return { id, name, address: text(r.address, 300), latitude: coordinate(r.latitude, 90), longitude: coordinate(r.longitude, 180), distanceM: null,
    source: text(r.source, 120) || '用户菜单', fetchedAt: text(r.fetchedAt) || new Date().toISOString(), dishes,
    mapUrl: safeLink(r.mapUrl), meituanUrl: trusted ? safeLink(r.meituanUrl, 'meituan') : null, deliveryKnown: trusted && typeof r.deliveryKnown === 'boolean' ? r.deliveryKnown : null };
}
function coordinate(v: unknown, max: number) { return typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= max ? v : null; }
export function distanceM(a: number, b: number, c: number, d: number) {
  const rad = Math.PI / 180, x = Math.sin((c - a) * rad / 2) ** 2 + Math.cos(a * rad) * Math.cos(c * rad) * Math.sin((d - b) * rad / 2) ** 2;
  return Math.round(6371000 * 2 * Math.asin(Math.sqrt(Math.min(1, x))));
}
export async function savedRestaurants(db: Awaited<ReturnType<typeof authorizeTakeout>>['db'], userId: string) {
  const { data, error } = await db.from('takeout_menus').select('id,restaurant').eq('user_id', userId).order('created_at', { ascending: false }).limit(50);
  databaseError(error, '读取已保存菜单失败。');
  return (data ?? []).map(row => {
    const r = normalizeRestaurant(row.restaurant, false);
    if (r) r.id = row.id;
    return r;
  }).filter((r): r is Restaurant => r !== null);
}
export type SearchLocation = { latitude: number; longitude: number; system: 'wgs84' | 'gcj02' };
async function amapJson(path: string, params: Record<string, string>) {
  const key = process.env.AMAP_WEB_SERVICE_KEY;
  if (!key) throw new TakeoutError('尚未配置地图服务密钥，可先使用“我的菜单”选餐。', 503);
  const url = new URL('https://restapi.amap.com' + path);
  url.search = new URLSearchParams({ key, ...params }).toString();
  const response = await fetch(url, { signal: AbortSignal.timeout(10000), cache: 'no-store', redirect: 'error' });
  if (!response.ok) throw new TakeoutError('地图服务暂不可用。', 502);
  const data = await response.json();
  if (data.status !== '1') {
    const code = String(data.infocode ?? '');
    const details: Record<string, string> = {
      '10001': '高德 Key 无效或已过期。请确认 Netlify 中填的是当前 Web 服务 Key。',
      '10002': '高德账号没有该 Web 服务接口权限，或接口地址无权限。请检查应用权限。',
      '10003': '高德 Web 服务日调用量已用完，请检查配额或等次日恢复。',
      '10004': '高德请求过于频繁，请稍后再试。',
      '10005': '高德 Key 设置了 IP 白名单，但 Netlify 请求出口 IP 不在白名单中。请移除该限制或配置允许的服务端出口。',
      '10006': '高德 Key 绑定域名限制不匹配。此 Key 由 Netlify 服务器调用，请检查 Key 的安全设置。',
      '10007': '高德 Key 开启了数字签名，但当前请求未提供签名。请关闭签名要求或配置签名。',
      '10009': '高德 Key 平台类型不匹配。请在高德控制台创建“Web服务”Key，而不是 JS API、Android 或 iOS Key。',
      '10010': '高德 Key 的单 IP 调用量超限，请检查配额并联系高德开放平台。',
      '10012': '高德账号缺少该接口权限，请检查 Web 服务 API 权限。',
      '10020': '高德该接口的 Key 级 QPS 超限，请降低请求频率或提升配额。',
      '10026': '高德账号当前被限制使用，请在开放平台控制台提交工单。',
      '10041': '高德对应接口权限已过期，请在控制台检查服务状态或联系高德。',
      '10044': '高德账号日调用量超限，请检查配额。',
      '20000': '高德拒绝了搜索参数，请重试；若持续发生请联系支持。',
      '20011': '当前位置不在高德当前支持的中国大陆范围内。',
    };
    throw new TakeoutError(`高德地图错误 ${code || '未知'}：${details[code] ?? (text(data.info, 160) || '请检查高德服务配置。')}`, 502);
  }
  return data;
}
export async function resolveLocation(address: string): Promise<SearchLocation> {
  const data = await amapJson('/v3/geocode/geo', { address });
  if (!Array.isArray(data.geocodes) || data.geocodes.length !== 1) throw new TakeoutError('地址未找到或不唯一，请填写城市、区和更详细地址。');
  const [longitude, latitude] = String(data.geocodes[0].location).split(',').map(Number);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) throw new TakeoutError('地图未返回有效位置。', 502);
  return { latitude, longitude, system: 'gcj02' };
}
export async function gcjLocation(location: SearchLocation): Promise<SearchLocation> {
  if (location.system === 'gcj02') return location;
  const locations = `${location.longitude.toFixed(6)},${location.latitude.toFixed(6)}`;
  const data = await amapJson('/v3/assistant/coordinate/convert', { locations, coordsys: 'gps' });
  const [longitude, latitude] = String(data.locations).split(',').map(Number);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) throw new TakeoutError('坐标转换失败。', 502);
  return { latitude, longitude, system: 'gcj02' };
}
export async function nearbyRestaurants(location: SearchLocation, radius: number, query: string): Promise<Restaurant[]> {
  const coordinate = `${location.longitude.toFixed(6)},${location.latitude.toFixed(6)}`;
  const data = await amapJson('/v3/place/around', { location: coordinate, types: '050000', radius: String(radius), ...(query ? { keywords: query } : {}), offset: '25', page: '1', extensions: 'all', sortrule: 'distance' });
  return (Array.isArray(data.pois) ? data.pois : []).map((p: Record<string, unknown>) => {
    const [longitude, latitude] = String(p.location).split(',').map(Number);
    const id = text(p.id), name = text(p.name);
    if (!id || !name || !Number.isFinite(longitude) || !Number.isFinite(latitude)) return null;
    const map = new URL('https://uri.amap.com/marker');
    map.search = new URLSearchParams({ position: `${longitude},${latitude}`, name, coordinate: 'gaode', callnative: '0' }).toString();
    const tags = mapDishTags(p.tag, name);
    const dishes = tags.map(name => normalizeDish({
      name,
      description: '高德地点资料中的特色菜线索，不代表该门店当前菜单、在售状态或外卖供应。请向门店核实。',
      nutritionSource: 'unknown',
      nutritionNote: '高德地点标签；不是商家菜单或营养标注。',
      sourceUrl: map.toString(),
    }, stableMenuId(`${id}:${name}`), '高德餐饮地点特色菜线索（非实时菜单）')!);
    return { id: 'amap-' + id, name, address: text(p.address, 300), latitude, longitude, distanceM: numeric(p.distance), source: '高德餐饮地点', fetchedAt: new Date().toISOString(), dishes, mapUrl: map.toString(), meituanUrl: null, deliveryKnown: null } satisfies Restaurant;
  }).filter((r: Restaurant | null): r is Restaurant => r !== null);
}
/** Authorized provider contract is documented in TAKEOUT_SETUP.md. No arbitrary user URLs are fetched. */
export async function providerRestaurants(location: SearchLocation | null, radiusM: number, query: string): Promise<Restaurant[]> {
  const endpoint = process.env.TAKEOUT_PROVIDER_URL;
  if (!endpoint || !location) return [];
  const url = new URL(endpoint);
  if (url.protocol !== 'https:') throw new TakeoutError('菜单供应商必须配置 HTTPS 服务地址。', 503);
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(process.env.TAKEOUT_PROVIDER_TOKEN ? { Authorization: `Bearer ${process.env.TAKEOUT_PROVIDER_TOKEN}` } : {}) },
    body: JSON.stringify({ latitude: location.latitude, longitude: location.longitude, coordinateSystem: location.system, radiusM, query }), signal: AbortSignal.timeout(12000), cache: 'no-store', redirect: 'error' });
  if (!response.ok) throw new TakeoutError('菜单数据源暂时未能返回，请稍后重试。', 502);
  const raw = await response.text();
  if (raw.length > 1500000) throw new TakeoutError('菜单数据源返回内容过大。', 502);
  const body = object(JSON.parse(raw));
  if (!Array.isArray(body.restaurants)) throw new TakeoutError('菜单数据源格式不符合接口约定。', 502);
  return body.restaurants.slice(0, 50).map(r => normalizeRestaurant(r, true)).filter((r): r is Restaurant => r !== null);
}
export function stableMenuId(value: string) { return createHash('sha256').update(value).digest('hex').slice(0, 20); }
