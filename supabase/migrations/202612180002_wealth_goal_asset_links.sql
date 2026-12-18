-- Link financial goals to real asset accounts using virtual earmarking percentages.
-- No asset balance or transaction is created/changed by this relationship.
alter table public.wealth_goals add column if not exists funding_mode text not null default 'manual';
alter table public.wealth_goals drop constraint if exists wealth_goals_funding_mode_check;
alter table public.wealth_goals add constraint wealth_goals_funding_mode_check check (funding_mode in ('manual','linked_assets'));

create table if not exists public.wealth_goal_asset_links (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 goal_id uuid not null references public.wealth_goals(id) on delete cascade,
 asset_id uuid not null references public.wealth_assets(id) on delete cascade,
 allocation_pct numeric(5,2) not null check (allocation_pct > 0 and allocation_pct <= 100),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(goal_id,asset_id)
);
create index if not exists wealth_goal_asset_links_user_goal_idx on public.wealth_goal_asset_links(user_id,goal_id);
create index if not exists wealth_goal_asset_links_user_asset_idx on public.wealth_goal_asset_links(user_id,asset_id);
alter table public.wealth_goal_asset_links enable row level security;
do $$ begin
 create policy wealth_goal_asset_links_owner_all on public.wealth_goal_asset_links for all to authenticated
 using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
exception when duplicate_object then null; end $$;
grant select,insert,update,delete on public.wealth_goal_asset_links to authenticated;

-- Validate ownership and prevent the same account from being earmarked to >100% across goals.
create or replace function public.validate_wealth_goal_asset_link()
returns trigger language plpgsql security definer set search_path=public,pg_temp
as $$
declare
 goal_owner uuid; asset_owner uuid; asset_kind text; asset_archived boolean;
 other_allocations numeric(8,2); excluded_id uuid;
begin
 select user_id into goal_owner from public.wealth_goals where id=new.goal_id;
 if goal_owner is null or goal_owner<>new.user_id then raise exception 'Goal and link must belong to the same user'; end if;
 select user_id,asset_type,archived into asset_owner,asset_kind,asset_archived from public.wealth_assets where id=new.asset_id for update;
 if asset_owner is null or asset_owner<>new.user_id then raise exception 'Asset and link must belong to the same user'; end if;
 if asset_kind='liability' or asset_archived then raise exception 'Only active non-liability asset accounts can be linked to goals'; end if;
 if new.allocation_pct<=0 or new.allocation_pct>100 then raise exception 'Allocation percentage must be greater than 0 and no more than 100'; end if;
 if tg_op='UPDATE' then excluded_id:=old.id; end if;
 select coalesce(sum(allocation_pct),0) into other_allocations
 from public.wealth_goal_asset_links
 where asset_id=new.asset_id and user_id=new.user_id
   and not (goal_id=new.goal_id and asset_id=new.asset_id)
   and (excluded_id is null or id<>excluded_id);
 if other_allocations+new.allocation_pct>100.00 then raise exception 'Account allocation across goals cannot exceed 100%%'; end if;
 new.updated_at:=now();
 return new;
end;
$$;
revoke all on function public.validate_wealth_goal_asset_link() from public;
drop trigger if exists wealth_goal_asset_links_validate on public.wealth_goal_asset_links;
create trigger wealth_goal_asset_links_validate before insert or update on public.wealth_goal_asset_links
for each row execute function public.validate_wealth_goal_asset_link();
