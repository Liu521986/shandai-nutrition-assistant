-- Optional extension for richer personalized recommendation context.
-- Run after 000_base.sql. Existing users and recommendation APIs remain compatible.
begin;

alter table public.profiles add column if not exists height_cm numeric check (height_cm is null or (height_cm >= 80 and height_cm <= 250));
alter table public.profiles add column if not exists weight_kg numeric check (weight_kg is null or (weight_kg >= 20 and weight_kg <= 400));
alter table public.profiles add column if not exists birth_date date;

create table if not exists public.lifestyle_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  logged_date date not null default current_date,
  activity_level text not null default '中' check (activity_level in ('久坐','低','中','中高','高')),
  sleep_hours numeric check (sleep_hours is null or (sleep_hours >= 0 and sleep_hours <= 24)),
  sleep_quality text check (sleep_quality is null or sleep_quality in ('好','一般','差')),
  mood text check (mood is null or mood in ('平稳','愉快','焦虑','紧张','压力大','低落')),
  stress_level numeric check (stress_level is null or (stress_level >= 0 and stress_level <= 10)),
  created_at timestamptz not null default now()
);

alter table public.lifestyle_logs enable row level security;
drop policy if exists "own lifestyle_logs" on public.lifestyle_logs;
create policy "own lifestyle_logs" on public.lifestyle_logs
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create index if not exists lifestyle_logs_user_date_idx on public.lifestyle_logs (user_id, logged_date desc, created_at desc);
grant select, insert, update, delete on public.lifestyle_logs to authenticated;
commit;
