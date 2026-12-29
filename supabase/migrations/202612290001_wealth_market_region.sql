-- Regional market-aware valuation settings.
-- Run once in Supabase SQL Editor after the wealth core migration.
alter table public.wealth_assets
  add column if not exists market_region text;

alter table public.wealth_assets
  drop constraint if exists wealth_assets_market_region_check;
alter table public.wealth_assets
  add constraint wealth_assets_market_region_check
  check (market_region in ('CN','HK','US','JP','UK','EU','SG'));

-- Set a conservative initial market based on the asset currency.
-- CNY funds remain CN because their NAV is usually published by the domestic fund provider,
-- even when their underlying exposure is overseas. Users can override every asset in the UI.
update public.wealth_assets
set market_region = case
  when asset_type = 'fund' and currency = 'CNY' then 'CN'
  when currency = 'HKD' then 'HK'
  when currency = 'USD' then 'US'
  when currency = 'JPY' then 'JP'
  when currency = 'GBP' then 'UK'
  when currency = 'EUR' then 'EU'
  when currency = 'SGD' then 'SG'
  else 'CN'
end
where market_region is null;

alter table public.wealth_assets
  alter column market_region set default 'CN';
alter table public.wealth_assets
  alter column market_region set not null;

create index if not exists wealth_assets_market_region_idx
  on public.wealth_assets(market_region, asset_type)
  where archived = false;
