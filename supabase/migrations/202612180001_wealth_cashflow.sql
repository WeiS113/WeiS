-- Household cashflow ledger and verified monthly close for WeiS Wealth.
-- Apply after 202612170001_wealth_os.sql. Safe to re-run.
alter table public.wealth_strategy_profiles
  add column if not exists contribution_source text not null default 'manual';
alter table public.wealth_strategy_profiles
  add column if not exists cashflow_buffer_pct numeric(5,2) not null default 20;
alter table public.wealth_strategy_profiles
  drop constraint if exists wealth_strategy_profiles_contribution_source_check;
alter table public.wealth_strategy_profiles
  add constraint wealth_strategy_profiles_contribution_source_check
  check (contribution_source in ('manual','cashflow_3m'));
alter table public.wealth_strategy_profiles
  drop constraint if exists wealth_strategy_profiles_cashflow_buffer_pct_check;
alter table public.wealth_strategy_profiles
  add constraint wealth_strategy_profiles_cashflow_buffer_pct_check
  check (cashflow_buffer_pct between 0 and 50);

create table if not exists public.wealth_cashflows (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  flow_type text not null check (flow_type in ('income','expense')),
  category text not null,
  amount numeric(20,2) not null check (amount > 0),
  currency text not null default 'CNY' check (currency in ('CNY','USD','HKD','JPY','EUR','GBP')),
  fx_to_cny numeric(18,8) not null default 1 check (fx_to_cny > 0),
  flow_date date not null,
  note text,
  created_at timestamptz not null default now(),
  check (
    (flow_type='income' and category in ('salary','bonus','business','investment','rental','other'))
    or
    (flow_type='expense' and category in ('housing','food','transport','health','education','insurance','entertainment','shopping','other'))
  ),
  check (currency <> 'CNY' or fx_to_cny = 1)
);
create index if not exists wealth_cashflows_user_date_idx
  on public.wealth_cashflows(user_id,flow_date desc,created_at desc);

create table if not exists public.wealth_cashflow_monthly_reviews (
  user_id uuid not null references auth.users(id) on delete cascade,
  month_start date not null check (extract(day from month_start)=1),
  reviewed_at timestamptz not null default now(),
  primary key(user_id,month_start)
);
alter table public.wealth_cashflows enable row level security;
alter table public.wealth_cashflow_monthly_reviews enable row level security;
do $$ begin
  create policy wealth_cashflows_owner_all on public.wealth_cashflows for all to authenticated
    using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy wealth_cashflow_reviews_owner_all on public.wealth_cashflow_monthly_reviews for all to authenticated
    using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
exception when duplicate_object then null; end $$;
grant select,insert,update,delete on public.wealth_cashflows to authenticated;
grant select,insert,update,delete on public.wealth_cashflow_monthly_reviews to authenticated;

-- Any change to a month's entries invalidates that month's explicit completeness review.
create or replace function public.invalidate_wealth_cashflow_month_review()
returns trigger
language plpgsql
security definer
set search_path=public
as $$
begin
  if tg_op='DELETE' then
    delete from public.wealth_cashflow_monthly_reviews
    where user_id=old.user_id and month_start=date_trunc('month',old.flow_date)::date;
    return old;
  end if;
  delete from public.wealth_cashflow_monthly_reviews
  where user_id=new.user_id and month_start=date_trunc('month',new.flow_date)::date;
  if tg_op='UPDATE' and (old.user_id<>new.user_id or old.flow_date<>new.flow_date) then
    delete from public.wealth_cashflow_monthly_reviews
    where user_id=old.user_id and month_start=date_trunc('month',old.flow_date)::date;
  end if;
  return new;
end;
$$;
revoke all on function public.invalidate_wealth_cashflow_month_review() from public;
drop trigger if exists wealth_cashflows_invalidate_month_review on public.wealth_cashflows;
create trigger wealth_cashflows_invalidate_month_review
after insert or update or delete on public.wealth_cashflows
for each row execute function public.invalidate_wealth_cashflow_month_review();
