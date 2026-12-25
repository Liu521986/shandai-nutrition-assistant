import type { Restaurant } from './takeout';

function searchText(value: string) {
  return value.normalize('NFKC').toLowerCase().replace(/\s+/g, '');
}

/** Match each dish independently; a store match must not admit unrelated dishes. */
export function filterTakeoutSearch(restaurants: Restaurant[], query: string): Restaurant[] {
  const needle = searchText(query);
  if (!needle) return restaurants;
  return restaurants.flatMap(restaurant => {
    const storeMatch = searchText(restaurant.name).includes(needle);
    const dishes = restaurant.dishes.filter(dish => searchText(dish.name).includes(needle));
    // Store-only matches remain visible in the restaurant tab, without unrelated dishes.
    return storeMatch || dishes.length ? [{ ...restaurant, dishes }] : [];
  });
}

/** Preserve source names verbatim. Do not turn ingredient tags into invented products. */
export function mapDishTags(value: unknown, restaurantName: string): string[] {
  const entries = typeof value === 'string' ? [value] : Array.isArray(value) ? value : [];
  const names = entries.flatMap(entry => typeof entry === 'string' ? entry.split(/[，,、；;\n]/) : [])
    .map(name => name.trim()).filter(name => name.length >= 2 && name.length <= 80);
  const generic = /^(?:美食|餐饮|中餐|西餐|快餐|小吃|饮品|特色菜|招牌菜|推荐菜|煎饼|轻食|汉堡|汉堡包|披萨|比萨|炸鸡|鸡排|薯条|鸡块|寿司|刺身|拉面|面条|盖饭|炒饭|粥|奶茶|咖啡|蛋糕|甜品|沙拉)$/;
  const filling = /^(?:烤鸭|培根|鸡肉|鸡胸肉|鸡腿肉|牛肉|猪肉|火腿|香肠|鸡蛋|肉松|里脊|里脊肉|金枪鱼|芝士|生菜|土豆丝)$/;
  const wrappedFoodStore = /煎饼|三明治|汉堡|饭团/.test(restaurantName);
  const seen = new Set<string>();
  return names.filter(name => {
    const key = searchText(name);
    if (generic.test(name) || wrappedFoodStore && filling.test(name) || seen.has(key)) return false;
    // If the same source includes the full compound name, omit its abbreviated prefix.
    if (names.some(other => other !== name && other.startsWith(name) && /煎饼|三明治|汉堡|饭团/.test(other.slice(name.length)))) return false;
    seen.add(key);
    return true;
  }).slice(0, 12);
}
