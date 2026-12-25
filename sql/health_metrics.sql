-- 健康指标记录表（供“复诊报告”与“低血糖安全提示”使用）
-- 在 Supabase → SQL Editor 里粘贴并运行一次即可。
create table if not exists public.health_metrics (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  metric_type text not null,          -- fasting_glucose / postprandial_glucose / blood_pressure / weight
  value numeric not null,             -- 血糖(mmol/L) / 收缩压(mmHg) / 体重(kg)
  value2 numeric,                     -- 血压时=舒张压(mmHg)，其余为空
  measured_at date not null default current_date,
  created_at timestamptz not null default now()
);

alter table public.health_metrics enable row level security;

drop policy if exists "own health_metrics" on public.health_metrics;
create policy "own health_metrics" on public.health_metrics
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create index if not exists health_metrics_user_date_idx on public.health_metrics (user_id, measured_at desc);
