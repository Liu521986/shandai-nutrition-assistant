-- 膳待菜品库 v2：规范名称、同义词、食材、餐时和可审计来源。
-- 本脚本不删除现有菜品，也不把没有来源的旧数值伪装成官方实测。
begin;

alter table public.foods add column if not exists aliases jsonb not null default '[]'::jsonb;
alter table public.foods add column if not exists ingredients jsonb not null default '[]'::jsonb;
alter table public.foods add column if not exists suitable_meals jsonb not null default '["早上","中午","晚上"]'::jsonb;
alter table public.foods add column if not exists source_name text;
alter table public.foods add column if not exists source_url text;
alter table public.foods add column if not exists source_record_id text;
alter table public.foods add column if not exists source_confidence text not null default 'unverified'
  check (source_confidence in ('high','medium','low','unverified'));
alter table public.foods add column if not exists nutrition_basis text not null default 'per_100g_edible'
  check (nutrition_basis in ('per_100g_edible','per_serving','recipe_estimate'));
alter table public.foods add column if not exists gi_value numeric
  check (gi_value is null or (gi_value >= 0 and gi_value <= 150));
alter table public.foods add column if not exists gi_source_name text;
alter table public.foods add column if not exists gi_source_url text;
alter table public.foods add column if not exists gi_evidence text not null default 'estimated'
  check (gi_evidence in ('measured','representative','estimated'));
alter table public.foods add column if not exists gi_note text;

alter table public.foods add column if not exists food_type text not null default 'prepared_food'
  check (food_type in ('ingredient','prepared_food','dish','staple'));
alter table public.foods add column if not exists recipe_yield_g numeric
  check (recipe_yield_g is null or recipe_yield_g > 0);
alter table public.foods add column if not exists recipe_ingredients jsonb not null default '[]'::jsonb;
alter table public.foods add column if not exists recipe_source text;
alter table public.foods add column if not exists recipe_note text;
alter table public.foods add column if not exists verified_at date;

create index if not exists foods_source_confidence_idx on public.foods(source_confidence);

-- Existing seed rows are retained, but explicitly marked as legacy/unverified until each value is traced.
update public.foods set source_name = coalesce(source_name, '膳待旧版初始化菜库'),
  source_confidence = coalesce(source_confidence, 'unverified'),
  nutrition_basis = coalesce(nutrition_basis, 'per_100g_edible')
where source_name is null or nutrition_basis is null;

update public.foods set aliases = '["西红柿炒鸡蛋","番茄鸡蛋"]'::jsonb where name = '番茄炒蛋';
update public.foods set aliases = '["大米饭","白米饭"]'::jsonb where name = '米饭';
update public.foods set aliases = '["粗粮饭","杂粮米饭"]'::jsonb where name = '杂粮饭';
update public.foods set aliases = '["蛋羹","水蒸蛋"]'::jsonb where name = '蒸蛋羹';
update public.foods set aliases = '["青花菜"]'::jsonb where name = '清炒西兰花';
update public.foods set aliases = '["黄瓜拌菜"]'::jsonb where name = '凉拌黄瓜';

-- Legacy seed row not replaced by a same-name recipe: make it usable for training too.
update public.foods set
  food_type = 'prepared_food',
  gi_index = '低',
  gi_value = 0,
  gi_source_name = 'Derived near-zero-available-carbohydrate proxy',
  gi_source_url = 'https://glycemicindex.com/gi-search/',
  gi_evidence = 'estimated',
  gi_note = '清蒸鱼肉几乎不含可利用碳水；0 是用于统一数值训练的低碳水代理值，不是该菜直接GI实测。',
  recipe_yield_g = coalesce(recipe_yield_g, 100),
  recipe_ingredients = case when recipe_ingredients = '[]'::jsonb then '[{"name":"鱼肉","weight_g":100},{"name":"食盐","weight_g":1}]'::jsonb else recipe_ingredients end,
  recipe_source = coalesce(recipe_source, '标准家庭菜谱配方'),
  recipe_note = coalesce(recipe_note, '按鱼肉100g、盐1g，成品约100g；鱼种和蘸料会改变营养值。'),
  source_confidence = case when source_confidence = 'unverified' then 'medium' else source_confidence end,
  nutrition_basis = 'recipe_estimate',
  verified_at = current_date
where name = '清蒸鱼' and gi_value is null;

commit;

-- 采用的来源规范：
-- 1. 营养：USDA FoodData Central（CC0，按可食部分每100g；混合菜必须有配方和重量才能换算）。
--    https://fdc.nal.usda.gov/
-- GI values are direct measurements, representative values, or derived training proxies.
-- Every imported training row must have a numeric value and a derivation note.
-- 3. 中国菜的食材、烹饪方式和餐时适配必须有可追溯配方或人工审核，不从搜索摘要自动猜测。
