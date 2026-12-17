-- Wealth OS: strategic profile, goals, allocation policy and saved rebalance plans.
-- Idempotent migration. Run once in Supabase SQL Editor after the wealth core migrations.
alter table public.wealth_assets
  add column if not exists allocation_class text not null default 'domestic_equity';
alter table public.wealth_assets
  drop constraint if exists wealth_assets_allocation_class_check;
alter table public.wealth_assets
  add constraint wealth_assets_allocation_class_check
  check (allocation_class in ('cash','fixed_income','domestic_equity','overseas_equity','gold','alternative'));
update public.wealth_assets
set allocation_class = case
  when asset_type = 'cash' then 'cash'
  when asset_type in ('deposit','bond') then 'fixed_income'
  when asset_type = 'overseas' then 'overseas_equity'
  when asset_type = 'gold' then 'gold'
  when asset_type in ('crypto','other') then 'alternative'
  else 'domestic_equity'
end
where allocation_class is null or allocation_class = 'domestic_equity';

create table if not exists public.wealth_strategy_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  risk_level text not null default 'balanced' check (risk_level in ('cautious','balanced','growth','aggressive')),
  investment_horizon_years integer not null default 10 check (investment_horizon_years between 1 and 60),
  monthly_income numeric(20,2) not null default 0 check (monthly_income >= 0),
  monthly_expenses numeric(20,2) not null default 0 check (monthly_expenses >= 0),
  monthly_contribution numeric(20,2) not null default 0 check (monthly_contribution >= 0),
  emergency_months numeric(8,2) not null default 6 check (emergency_months between 0 and 36),
  expected_annual_return numeric(8,6) not null default 0.06 check (expected_annual_return between -0.5 and 1),
  inflation_rate numeric(8,6) not null default 0.02 check (inflation_rate between 0 and 0.5),
  target_allocation jsonb not null default '{"cash":10,"fixed_income":30,"domestic_equity":35,"overseas_equity":15,"gold":10,"alternative":0}'::jsonb,
  updated_at timestamptz not null default now()
);
create table if not exists public.wealth_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 100),
  category text not null default 'general' check (category in ('emergency','housing','education','retirement','travel','general')),
  target_amount numeric(20,2) not null check (target_amount > 0),
  current_amount numeric(20,2) not null default 0 check (current_amount >= 0),
  monthly_contribution numeric(20,2) not null default 0 check (monthly_contribution >= 0),
  target_date date not null,
  priority smallint not null default 2 check (priority between 1 and 3),
  status text not null default 'active' check (status in ('active','completed','archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists wealth_goals_user_status_idx on public.wealth_goals(user_id,status,target_date);
create table if not exists public.wealth_rebalance_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default '组合再平衡方案',
  status text not null default 'draft' check (status in ('draft','recorded','archived')),
  portfolio_value numeric(20,2) not null default 0,
  allocation_snapshot jsonb not null default '[]'::jsonb,
  recommendations jsonb not null default '[]'::jsonb,
  assumptions jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  recorded_at timestamptz
);
create index if not exists wealth_rebalance_plans_user_created_idx on public.wealth_rebalance_plans(user_id,created_at desc);
revoke all on public.wealth_strategy_profiles from anon;
revoke all on public.wealth_goals from anon;
revoke all on public.wealth_rebalance_plans from anon;
alter table public.wealth_strategy_profiles enable row level security;
alter table public.wealth_goals enable row level security;
alter table public.wealth_rebalance_plans enable row level security;
do $$ begin
  create policy wealth_strategy_profiles_owner_all on public.wealth_strategy_profiles for all to authenticated
    using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy wealth_goals_owner_all on public.wealth_goals for all to authenticated
    using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy wealth_rebalance_plans_owner_all on public.wealth_rebalance_plans for all to authenticated
    using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
exception when duplicate_object then null; end $$;
grant select,insert,update,delete on public.wealth_strategy_profiles to authenticated;
grant select,insert,update,delete on public.wealth_goals to authenticated;
grant select,insert,update,delete on public.wealth_rebalance_plans to authenticated;
