-- 味觉重塑训练器：独立于饮食记录，不改写 meals/profiles。
begin;

create table if not exists public.taste_training_trials (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  dish_name text not null check (char_length(dish_name) between 1 and 120),
  baseline_salt_g numeric not null check (baseline_salt_g > 0 and baseline_salt_g <= 30),
  left_ratio numeric not null check (left_ratio > 0 and left_ratio <= 1),
  right_ratio numeric not null check (right_ratio > 0 and right_ratio <= 1),
  chosen_side text not null check (chosen_side in ('left','right','same','none')),
  confidence text not null default 'medium' check (confidence in ('low','medium','high')),
  difference_detected boolean,
  flavor_strategy text check (flavor_strategy in ('aromatics','acid','mushroom','spice','herbs')),
  created_at timestamptz not null default now()
);

alter table public.taste_training_trials add column if not exists difference_detected boolean;
alter table public.taste_training_trials add column if not exists flavor_strategy text check (flavor_strategy in ('aromatics','acid','mushroom','spice','herbs'));

create index if not exists taste_training_trials_user_idx
  on public.taste_training_trials(user_id, dish_name, created_at desc);

alter table public.taste_training_trials enable row level security;
drop policy if exists own_taste_training_trials on public.taste_training_trials;
create policy own_taste_training_trials on public.taste_training_trials
  for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update, delete on public.taste_training_trials to authenticated;
commit;
