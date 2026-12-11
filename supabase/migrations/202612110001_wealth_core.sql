-- WeiS Wealth Core: a user-owned asset register, auditable transaction ledger,
-- price history and daily portfolio snapshots. Safe to apply more than once.
create extension if not exists pgcrypto;

create table if not exists public.wealth_assets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 120),
  asset_type text not null check (asset_type in ('cash','deposit','fund','stock','etf','bond','gold','overseas','crypto','liability','other')),
  ticker text,
  currency text not null default 'CNY',
  fx_to_cny numeric(18,8) not null default 1 check (fx_to_cny > 0),
  current_price numeric(24,8) not null default 0 check (current_price >= 0),
  price_source text not null default 'manual',
  price_as_of timestamptz,
  institution text,
  notes text,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists wealth_assets_user_idx on public.wealth_assets(user_id, created_at desc);

create table if not exists public.wealth_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  asset_id uuid not null references public.wealth_assets(id) on delete cascade,
  transaction_type text not null check (transaction_type in ('BUY','SELL','INCOME','FEE','ADJUSTMENT')),
  trade_date date not null,
  quantity numeric(24,8) not null default 0,
  unit_price numeric(24,8) not null default 0,
  amount numeric(24,2) not null default 0,
  fee numeric(24,2) not null default 0,
  fx_rate numeric(18,8) not null default 1 check (fx_rate > 0),
  note text,
  created_at timestamptz not null default now(),
  check (quantity >= 0 and unit_price >= 0 and amount >= 0 and fee >= 0)
);
create index if not exists wealth_transactions_user_date_idx on public.wealth_transactions(user_id, trade_date desc, created_at desc);
create index if not exists wealth_transactions_asset_date_idx on public.wealth_transactions(asset_id, trade_date asc, created_at asc);

create table if not exists public.wealth_price_history (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  asset_id uuid not null references public.wealth_assets(id) on delete cascade,
  price_date date not null,
  price numeric(24,8) not null check (price >= 0),
  currency text not null default 'CNY',
  fx_to_cny numeric(18,8) not null default 1 check (fx_to_cny > 0),
  source text not null,
  created_at timestamptz not null default now(),
  unique(asset_id, price_date, source)
);
create index if not exists wealth_price_history_asset_date_idx on public.wealth_price_history(asset_id, price_date desc);

create table if not exists public.wealth_daily_snapshots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  snapshot_date date not null,
  total_assets numeric(24,2) not null default 0,
  liabilities numeric(24,2) not null default 0,
  net_worth numeric(24,2) not null default 0,
  total_cost numeric(24,2) not null default 0,
  unrealized_pnl numeric(24,2) not null default 0,
  realized_pnl numeric(24,2) not null default 0,
  cash_balance numeric(24,2) not null default 0,
  holdings jsonb not null default '[]'::jsonb,
  data_status text not null default 'partial' check (data_status in ('complete','partial','stale')),
  created_at timestamptz not null default now(),
  unique(user_id, snapshot_date)
);
create index if not exists wealth_daily_snapshots_user_date_idx on public.wealth_daily_snapshots(user_id, snapshot_date desc);

-- Idempotent compatibility for a partially applied earlier draft of this migration.
alter table public.wealth_assets add column if not exists fx_to_cny numeric(18,8) not null default 1 check (fx_to_cny > 0);
alter table public.wealth_assets drop constraint if exists wealth_assets_asset_type_check;
alter table public.wealth_assets add constraint wealth_assets_asset_type_check
  check (asset_type in ('cash','deposit','fund','stock','etf','bond','gold','overseas','crypto','liability','other'));
alter table public.wealth_transactions add column if not exists fx_rate numeric(18,8) not null default 1 check (fx_rate > 0);
alter table public.wealth_price_history add column if not exists fx_to_cny numeric(18,8) not null default 1 check (fx_to_cny > 0);
alter table public.wealth_daily_snapshots add column if not exists liabilities numeric(24,2) not null default 0;
alter table public.wealth_daily_snapshots add column if not exists net_worth numeric(24,2) not null default 0;

alter table public.wealth_assets enable row level security;
alter table public.wealth_transactions enable row level security;
alter table public.wealth_price_history enable row level security;
alter table public.wealth_daily_snapshots enable row level security;

do $$ begin
  create policy wealth_assets_owner_all on public.wealth_assets for all to authenticated
    using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy wealth_transactions_owner_all on public.wealth_transactions for all to authenticated
    using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy wealth_prices_owner_all on public.wealth_price_history for all to authenticated
    using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy wealth_snapshots_owner_all on public.wealth_daily_snapshots for all to authenticated
    using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
exception when duplicate_object then null; end $$;

grant select, insert, update, delete on public.wealth_assets to authenticated;
grant select, insert, update, delete on public.wealth_transactions to authenticated;
grant select, insert, update, delete on public.wealth_price_history to authenticated;
grant select, insert, update, delete on public.wealth_daily_snapshots to authenticated;
grant usage, select on sequence public.wealth_price_history_id_seq to authenticated;
