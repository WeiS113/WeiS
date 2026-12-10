-- WeiS Wealth Manager v1: user-owned JSONB plan snapshot.
-- Existing finance_portfolios and legacy fund tables remain untouched.
create table if not exists public.finance_wealth_plans (
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.finance_wealth_plans enable row level security;
revoke all on public.finance_wealth_plans from anon;
grant select, insert, update, delete on public.finance_wealth_plans to authenticated;

drop policy if exists "finance_wealth_plans_select_own" on public.finance_wealth_plans;
drop policy if exists "finance_wealth_plans_insert_own" on public.finance_wealth_plans;
drop policy if exists "finance_wealth_plans_update_own" on public.finance_wealth_plans;
drop policy if exists "finance_wealth_plans_delete_own" on public.finance_wealth_plans;

create policy "finance_wealth_plans_select_own"
  on public.finance_wealth_plans for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "finance_wealth_plans_insert_own"
  on public.finance_wealth_plans for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "finance_wealth_plans_update_own"
  on public.finance_wealth_plans for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "finance_wealth_plans_delete_own"
  on public.finance_wealth_plans for delete to authenticated
  using ((select auth.uid()) = user_id);
