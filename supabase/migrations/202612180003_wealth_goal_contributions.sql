-- Goal contribution/withdrawal audit ledger and atomic goal settlement.
-- Contributions are accounting records, not transfers. They never mutate asset balances.
alter table public.wealth_goals add column if not exists settled_amount numeric(20,2), add column if not exists completed_at timestamptz;
alter table public.wealth_goals drop constraint if exists wealth_goals_settled_amount_check;
alter table public.wealth_goals add constraint wealth_goals_settled_amount_check check (settled_amount is null or settled_amount >= 0);

create table if not exists public.wealth_goal_contributions (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 goal_id uuid not null references public.wealth_goals(id) on delete cascade,
 flow_type text not null check (flow_type in ('contribution','withdrawal')),
 contribution_date date not null check (contribution_date <= current_date),
 amount_cny numeric(20,2) not null check (amount_cny > 0),
 asset_id uuid references public.wealth_assets(id) on delete set null,
 transaction_id uuid references public.wealth_transactions(id) on delete restrict,
 note text,
 created_at timestamptz not null default now()
);
create index if not exists wealth_goal_contributions_user_goal_date_idx on public.wealth_goal_contributions(user_id,goal_id,contribution_date desc,created_at desc);
create index if not exists wealth_goal_contributions_user_date_idx on public.wealth_goal_contributions(user_id,contribution_date desc);
create unique index if not exists wealth_goal_contributions_goal_transaction_uidx on public.wealth_goal_contributions(goal_id,transaction_id) where transaction_id is not null;

alter table public.wealth_goal_contributions enable row level security;
do $$ begin
 create policy wealth_goal_contributions_owner_all on public.wealth_goal_contributions for all to authenticated
 using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
exception when duplicate_object then null; end $$;
grant select,insert,update,delete on public.wealth_goal_contributions to authenticated;

create or replace function public.validate_wealth_goal_contribution()
returns trigger language plpgsql security definer set search_path=public,pg_temp
as $$
declare
 goal_owner uuid; asset_owner uuid; asset_kind text; asset_archived boolean;
 tx_owner uuid; tx_asset uuid; tx_type text; tx_date date; tx_amount numeric(24,2); tx_fx numeric(18,8);
 already_attributed numeric(20,2);
begin
 select user_id into goal_owner from public.wealth_goals where id=new.goal_id;
 if goal_owner is null or goal_owner<>new.user_id then raise exception 'Goal and contribution must belong to the same user'; end if;
 if new.contribution_date>current_date then raise exception 'Contribution date cannot be in the future'; end if;
 if new.amount_cny<=0 then raise exception 'Contribution amount must be greater than zero'; end if;
 if new.transaction_id is not null then
  select user_id,asset_id,transaction_type,trade_date,amount,fx_rate into tx_owner,tx_asset,tx_type,tx_date,tx_amount,tx_fx
   from public.wealth_transactions where id=new.transaction_id for update;
  if tx_owner is null or tx_owner<>new.user_id then raise exception 'Linked transaction must belong to the same user'; end if;
  if new.asset_id is not null and new.asset_id<>tx_asset then raise exception 'Linked asset must match the transaction asset'; end if;
  new.asset_id:=tx_asset;
  if new.contribution_date<>tx_date then raise exception 'Contribution date must match linked transaction date'; end if;
  if new.flow_type='contribution' and tx_type not in ('BUY','CASH_IN','INCOME','ADJUSTMENT') then raise exception 'A contribution can only link to a buy, cash-in, income or adjustment transaction'; end if;
  if new.flow_type='withdrawal' and tx_type not in ('SELL','CASH_OUT','FEE') then raise exception 'A withdrawal can only link to a sell, cash-out or fee transaction'; end if;
  select coalesce(sum(amount_cny),0) into already_attributed from public.wealth_goal_contributions where transaction_id=new.transaction_id and id<>new.id;
  if already_attributed+new.amount_cny>tx_amount*tx_fx+0.01 then raise exception 'Goal attribution cannot exceed the linked transaction amount'; end if;
 elsif new.asset_id is not null then
  select user_id,asset_type,archived into asset_owner,asset_kind,asset_archived from public.wealth_assets where id=new.asset_id;
  if asset_owner is null or asset_owner<>new.user_id then raise exception 'Linked asset must belong to the same user'; end if;
  if asset_kind='liability' or asset_archived then raise exception 'Only active non-liability assets can be referenced'; end if;
 end if;
 return new;
end;
$$;
revoke all on function public.validate_wealth_goal_contribution() from public;
drop trigger if exists wealth_goal_contributions_validate on public.wealth_goal_contributions;
create trigger wealth_goal_contributions_validate before insert or update on public.wealth_goal_contributions for each row execute function public.validate_wealth_goal_contribution();

-- Close a goal atomically: snapshot its final tracked amount and release virtual asset earmarks.
create or replace function public.settle_wealth_goal(p_goal_id uuid,p_settled_amount numeric)
returns void language plpgsql security definer set search_path=public,pg_temp
as $$
declare goal_owner uuid; goal_status text;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 if p_settled_amount is null or p_settled_amount<0 then raise exception 'Settlement amount must be zero or greater'; end if;
 select user_id,status into goal_owner,goal_status from public.wealth_goals where id=p_goal_id for update;
 if goal_owner is null or goal_owner<>auth.uid() then raise exception 'Goal not found or access denied'; end if;
 if goal_status<>'active' then raise exception 'Only active goals can be settled'; end if;
 update public.wealth_goals set status='completed',settled_amount=round(p_settled_amount,2),completed_at=now(),updated_at=now() where id=p_goal_id and user_id=auth.uid();
 delete from public.wealth_goal_asset_links where goal_id=p_goal_id and user_id=auth.uid();
end;
$$;
revoke all on function public.settle_wealth_goal(uuid,numeric) from public;
grant execute on function public.settle_wealth_goal(uuid,numeric) to authenticated;
