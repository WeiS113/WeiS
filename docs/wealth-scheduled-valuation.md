# WeiS Wealth regional scheduled valuation

## Scheduling model

WeiS no longer uses one fixed daily valuation time for every instrument.

The Vercel Schedules configuration invokes the same authenticated worker with a market region and asset class. Every schedule uses the exchange's IANA timezone, so daylight-saving changes are handled by the timezone database rather than by manually shifting UTC cron expressions.

| Region | Time zone | Stocks / ETFs (local) | Fund NAV polls (local) |
|---|---|---:|---:|
| Mainland China | Asia/Shanghai | 15:20 weekdays | 20:30, 22:30 |
| Hong Kong | Asia/Hong_Kong | 16:20 weekdays | 19:30, 22:00 |
| Japan | Asia/Tokyo | 15:45 weekdays | 18:30, 21:00 |
| Singapore | Asia/Singapore | 17:20 weekdays | 19:30, 21:30 |
| United Kingdom | Europe/London | 16:45 weekdays | 19:00, 21:00 |
| Europe (Xetra reference) | Europe/Berlin | 17:45 weekdays | 19:30, 21:30 |
| United States | America/New_York | 16:20 weekdays | 18:30, 21:30 |

The times are operational polling windows after the reference market close or expected NAV publication, not a claim that every fund publishes at that exact minute. Market holidays can still trigger a check; the worker only writes a quote when the provider supplies a valid timestamp that is newer than the stored valuation. A stale holiday quote cannot overwrite a newer quote.

A separate global daily snapshot runs at 23:45 Asia/Shanghai, after the mainland/Hong Kong/Japan/Singapore fund polling windows and after the mainland trading session. It captures the latest available price for each market at that moment; because global exchanges close at different local dates and times, each holding retains its own `price_as_of` timestamp. The snapshot date is the Shanghai calendar date and is not a claim that every market has traded on that date.

## Asset market settings

Each asset has a `market_region`:

- CN: six-digit mainland fund/stock/ETF codes; Eastmoney provider.
- HK: Yahoo Finance symbols such as `0700.HK`.
- US: Yahoo Finance symbols such as `AAPL` or `MSFT`.
- JP: Yahoo Finance symbols such as `7203.T`.
- UK: Yahoo Finance symbols such as `VOD.L`.
- EU: Yahoo Finance symbols must include the correct exchange suffix, e.g. `SAP.DE` or `AIR.PA`.
- SG: Yahoo Finance symbols such as `D05.SI`.

The asset form suggests a region from the currency, but the user can override it. For funds, choose the NAV publication/provider market, not simply the geography of the fund's underlying holdings. For example, a domestic CNY-denominated QDII fund whose NAV is published by a mainland fund company should remain CN.

The non-mainland adapter uses Yahoo Finance's chart endpoint. Provider symbol coverage and data delay vary by instrument; an unsupported or unavailable symbol is logged and the previous valuation is retained. Currency conversion rates remain user-maintained.

## Required Vercel environment variables

Configure these for Production (and Preview if you want preview runs):

- `NEXT_PUBLIC_SUPABASE_URL`: existing Supabase project URL.
- `SUPABASE_SERVICE_ROLE_KEY`: Supabase service-role key. Server-side only; never prefix it with `NEXT_PUBLIC_` and never expose it in client code.
- `CRON_SECRET`: a long random secret used by the scheduled endpoint to authenticate requests.

Generate a secret locally, for example with `openssl rand -hex 32`, then add the exact same value as the Vercel `CRON_SECRET` environment variable. Vercel sends it as `Authorization: Bearer <CRON_SECRET>`.

## Database migration

Run `supabase/migrations/202612290001_wealth_market_region.sql` once in the Supabase SQL Editor after the Wealth core migration. It adds a per-asset market region and initializes existing assets conservatively from currency (CNY-denominated domestic funds remain CN). The migration is idempotent and only fills rows whose region is still null; it does not overwrite a user's later region selection.

## What each market run does

1. Reads all non-archived assets and filters by the requested region and asset type.
2. Fetches mainland prices/NAV from Eastmoney and supported non-mainland symbols from Yahoo Finance.
3. Requires a valid source timestamp. A quote older than the stored timestamp is ignored; an identical timestamp and price is treated as unchanged.
4. Writes the asset's price, source and actual provider timestamp, then upserts price history using the quote's local market date.
5. Writes a regional success/partial/failed job log. It does not create a partial global snapshot.

The global snapshot run does not fetch market quotes. It reads all current asset valuations, replays each user's transaction ledger and writes one net-worth snapshot per Shanghai calendar date.

## Manual smoke tests

After the regional migration and environment setup, test a market-specific run from a trusted terminal:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" \
  "https://YOUR_DEPLOYMENT_HOST/api/cron/wealth?region=US&assetType=stock,etf"
```

Run a global snapshot separately:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" \
  "https://YOUR_DEPLOYMENT_HOST/api/cron/wealth"
```

Expected JSON includes the market region (for regional runs), `updated`, `unchanged`, `snapshots`, and per-asset `details`. Confirm rows in `wealth_job_runs`, `wealth_price_history`, and `wealth_daily_snapshots`.

## In-app status monitor

The authenticated endpoint `/api/wealth/status` powers the valuation status panel. It reads only the signed-in user's assets and latest snapshot under row-level security, and returns aggregate job status plus a per-market summary. It does not expose other users' financial data.

The panel shows the local timezone, close-refresh time, NAV polling windows, asset coverage, and the latest provider timestamp in that market's local time.

Scheduled delivery can be delayed or skipped; use the status panel and job log to monitor runs. The endpoint returns 401 without the cron secret and 503 if server-side Supabase configuration is missing.
