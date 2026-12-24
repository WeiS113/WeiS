-- Rate-limit public device pairing code redemption attempts.
create table if not exists public.task_device_pairing_attempts (
  ip_hash text primary key,
  attempts integer not null default 0,
  window_started_at timestamptz not null default now(),
  blocked_until timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.task_device_pairing_attempts enable row level security;
revoke all on public.task_device_pairing_attempts from anon, authenticated;
grant all on public.task_device_pairing_attempts to service_role;
