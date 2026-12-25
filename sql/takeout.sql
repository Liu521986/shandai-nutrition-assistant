-- 膳待附近选餐 v1。先在 Supabase SQL Editor 执行；不删除已有记录。
begin;
create table if not exists public.takeout_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  preferences jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create table if not exists public.takeout_menus (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  restaurant jsonb not null,
  created_at timestamptz not null default now(),
  constraint takeout_restaurant_object check (jsonb_typeof(restaurant) = 'object')
);
create index if not exists takeout_menus_user_idx on public.takeout_menus(user_id, created_at desc);
create table if not exists public.takeout_feedback (
  user_id uuid not null references auth.users(id) on delete cascade,
  dish_key text not null,
  restaurant_id text not null,
  food_name text not null,
  preference text check (preference in ('like','dislike')),
  favorite boolean not null default false,
  unavailable boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, dish_key)
);
alter table public.takeout_settings enable row level security;
alter table public.takeout_menus enable row level security;
alter table public.takeout_feedback enable row level security;
drop policy if exists own_takeout_settings on public.takeout_settings;
create policy own_takeout_settings on public.takeout_settings for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists own_takeout_menus on public.takeout_menus;
create policy own_takeout_menus on public.takeout_menus for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists own_takeout_feedback on public.takeout_feedback;
create policy own_takeout_feedback on public.takeout_feedback for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update, delete on public.takeout_settings, public.takeout_menus, public.takeout_feedback to authenticated;

-- 菜单未知营养仍能诚实记餐；null 必须保留，严禁用 0 填充。
alter table public.meals add column if not exists nutrition_source text;
alter table public.meals add column if not exists nutrition_note text;
alter table public.meals add column if not exists takeout_item_key text;
alter table public.meals add column if not exists restaurant_name text;
alter table public.meals add column if not exists source_url text;
alter table public.meals add column if not exists source_fetched_at timestamptz;
alter table public.meals add column if not exists record_request_id uuid;
alter table public.meals alter column carbs_g drop not null;
alter table public.meals alter column sodium_mg drop not null;
alter table public.meals alter column calories drop not null;
alter table public.meals alter column weight_g drop not null;
create unique index if not exists meals_takeout_request_idx on public.meals(user_id, record_request_id, takeout_item_key) where record_request_id is not null;
commit;
