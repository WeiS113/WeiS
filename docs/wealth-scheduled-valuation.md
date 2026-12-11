# WeiS Wealth scheduled valuation setup

The scheduled job runs daily at 01:30 UTC (09:30 China Standard Time).

## Required Vercel environment variables

Configure these for Production (and Preview if you want preview runs):

- `NEXT_PUBLIC_SUPABASE_URL`: existing Supabase project URL.
- `SUPABASE_SERVICE_ROLE_KEY`: Supabase service-role key. Server-side only; never prefix it with `NEXT_PUBLIC_` and never expose it in client code.
- `CRON_SECRET`: a long random secret used by Vercel Cron to authenticate the endpoint.

Generate a secret locally, for example with `openssl rand -hex 32`, then add the exact same value as the Vercel `CRON_SECRET` environment variable. Vercel Cron sends it as `Authorization: Bearer <CRON_SECRET>`.

## Database migration

Run `supabase/migrations/202612110003_wealth_job_runs.sql` once in the Supabase SQL Editor. It creates a server-only execution log table. It does not alter or delete existing assets, transactions, prices, or snapshots.

## What the job does

1. Reads all non-archived assets using the service role.
2. Refreshes supported six-digit Eastmoney fund, stock and ETF codes. Fund values are the latest published NAV, not an intraday estimate. Stock/ETF quotes may be delayed.
3. Writes current price/source/time and one daily price-history record per asset/source.
4. Recalculates each user's ledger positions and upserts that day's daily net-worth snapshot.
5. Writes a success/partial/failed execution log with per-asset errors.

Currencies and FX rates remain user-maintained. Deposits, cash, bonds, gold, overseas assets, crypto and other assets are not automatically repriced by this provider; maintain those valuations manually. Assets without a supported six-digit ticker are skipped rather than assigned a fabricated price.

## Manual smoke test

After deployment and environment setup, trigger the Vercel Cron endpoint from the Vercel dashboard's Cron Jobs page, or run an authenticated request from a trusted terminal:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" https://YOUR_DEPLOYMENT_HOST/api/cron/wealth
```

Expected JSON includes `status`, `updated`, `snapshots`, and `details`. Confirm the latest row in `wealth_job_runs` and today's rows in `wealth_price_history` and `wealth_daily_snapshots`.

The scheduled job cannot work until both server-side secrets are configured in Vercel and the migration is applied. The endpoint intentionally returns 401 without the cron secret and 503 if server-side Supabase configuration is missing.
