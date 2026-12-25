-- 膳待推荐反馈闭环：记录展示、点击、接受、换菜、拒绝和实际记录。
begin;

create table if not exists public.recommendation_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  recommendation_id text not null,
  food_name text not null,
  meal_time text not null check (meal_time in ('早上','中午','下午','晚上')),
  event_type text not null check (event_type in ('shown','clicked','accepted','swapped','rejected','recorded','liked','disliked')),
  position integer check (position is null or position >= 0),
  score numeric,
  model_version text not null default 'hybrid-ranker-v1',
  context jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists recommendation_events_user_time_idx
  on public.recommendation_events(user_id, created_at desc);
create index if not exists recommendation_events_user_food_idx
  on public.recommendation_events(user_id, food_name, created_at desc);

alter table public.recommendation_events enable row level security;
drop policy if exists own_recommendation_events on public.recommendation_events;
create policy own_recommendation_events on public.recommendation_events
  for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert on public.recommendation_events to authenticated;

commit;
