-- WeiS Tasks: Microsoft To Do integration, paired devices, and sync metadata.
-- Additive migration; existing Planner task records are preserved.
alter table public.tasks
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists notes text not null default '',
  add column if not exists reminder_at timestamptz;

create or replace function public.weis_tasks_touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists tasks_touch_updated_at on public.tasks;
create trigger tasks_touch_updated_at
before update on public.tasks
for each row execute function public.weis_tasks_touch_updated_at();

create table if not exists public.task_integrations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('microsoft')),
  account_email text,
  access_token_ciphertext text not null,
  refresh_token_ciphertext text not null,
  token_expires_at timestamptz not null,
  connected_at timestamptz not null default now(),
  last_sync_at timestamptz,
  last_error text,
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(user_id, provider)
);

alter table public.task_integrations
  add column if not exists sync_lock_token uuid,
  add column if not exists sync_lock_until timestamptz;

create table if not exists public.task_external_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('microsoft')),
  local_task_id bigint not null,
  external_list_id text not null,
  external_task_id text not null,
  last_synced_local_updated_at timestamptz,
  last_synced_remote_updated_at timestamptz,
  sync_status text not null default 'synced',
  updated_at timestamptz not null default now(),
  unique(user_id, provider, local_task_id),
  unique(user_id, provider, external_task_id)
);

create table if not exists public.task_sync_cursors (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('microsoft')),
  external_list_id text not null,
  delta_link text not null,
  updated_at timestamptz not null default now(),
  unique(user_id, provider, external_list_id)
);

create table if not exists public.task_device_pairings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  code_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.task_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null default 'WeiS device',
  token_hash text not null unique,
  last_seen_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists task_external_links_user_idx
  on public.task_external_links(user_id, provider);
create index if not exists task_sync_cursors_user_idx
  on public.task_sync_cursors(user_id, provider);
create index if not exists task_device_pairings_expiry_idx
  on public.task_device_pairings(expires_at);
create index if not exists task_devices_user_idx
  on public.task_devices(user_id, created_at desc);

alter table public.task_integrations enable row level security;
alter table public.task_external_links enable row level security;
alter table public.task_sync_cursors enable row level security;
alter table public.task_device_pairings enable row level security;
alter table public.task_devices enable row level security;

-- Users may inspect connection metadata, but OAuth tokens are only accessed by
-- server routes using the service-role key. No client-side table grants are made.
revoke all on public.task_integrations from anon, authenticated;
revoke all on public.task_external_links from anon, authenticated;
revoke all on public.task_sync_cursors from anon, authenticated;
revoke all on public.task_device_pairings from anon, authenticated;
revoke all on public.task_devices from anon, authenticated;

grant all on public.task_integrations, public.task_external_links, public.task_sync_cursors, public.task_device_pairings, public.task_devices to service_role;
