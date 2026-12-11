-- Server-only audit log for scheduled wealth valuation runs.
-- No authenticated-user policies or grants: only the Supabase service role can write/read this table.
create table if not exists public.wealth_job_runs (
  id bigint generated always as identity primary key,
  run_date date not null,
  started_at timestamptz not null,
  completed_at timestamptz,
  status text not null check (status in ('success','partial','failed')),
  summary jsonb not null default '{}'::jsonb,
  errors jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists wealth_job_runs_date_idx on public.wealth_job_runs(run_date desc, created_at desc);
alter table public.wealth_job_runs enable row level security;
revoke all on public.wealth_job_runs from anon, authenticated;
grant all on public.wealth_job_runs to service_role;
grant usage, select on sequence public.wealth_job_runs_id_seq to service_role;
