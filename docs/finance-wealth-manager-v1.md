# WeiS Wealth Manager v1.1

## Purpose
The /finance route is now the personal wealth-management workspace. The previous market/fund research center is preserved at /finance/markets; the existing /finance/holdings, /finance/research, fund detail, quote, and API routes are not removed.

## Core capabilities
- Personal balance sheet: assets, liabilities, net worth, asset values and cost basis.
- Asset allocation: risk/time-horizon questionnaire, transparent editable target-allocation draft, current-vs-target drift, threshold alerts, full-rebalance amounts and new-contribution distribution.
- Compounding: initial invested principal, monthly contribution, editable bear/base/bull annual-return assumptions, fees and inflation; nominal and inflation-adjusted future values.
- Goals: target amount/date, current savings, planned monthly contribution, assumed return, projected value and required monthly contribution.
- Transaction ledger: cash-aware contributions/withdrawals, buys/sells, dividends, interest, fees and taxes. Cash cannot go negative; cash cost basis is proportionally settled on buys and withdrawals; dividends/interest and fees/taxes are reflected once in cash value-versus-cost profit.
- Opening-balance baseline: when the first transaction is entered against existing assets, a non-cashflow opening record is created so subsequent XIRR is measured from a known start value.
- Legacy fund bridge: import existing fund holdings from the existing `finance_portfolios` Supabase row or the original browser keys; current published NAVs are fetched from the existing quote API. Missing quotes are skipped, missing unit cost is assigned a neutral import-date basis, and the original portfolio is never modified.
- Risk diagnostics: single-position concentration, stale valuations, cash reserve coverage and transparent static stress tests. Metrics requiring a complete price history are intentionally not fabricated.
- Local JSON backup/restore and optional Supabase cloud sync.

## Supabase setup
Review and run supabase/migrations/20261210_finance_wealth_manager.sql in the existing Supabase project's SQL editor. It creates finance_wealth_plans with row-level security so authenticated users can read/write only their own row. Existing finance tables are not modified.

Until the migration is applied, the app continues to save in browser localStorage and displays a cloud-sync warning. Export a JSON backup before clearing browser storage or changing devices.

## Important data conventions
- All asset values are entered in CNY-equivalent terms. Convert foreign-currency assets to CNY before entry and record the source in the note.
- Manually entered market values remain user-maintained. Imported funds are valued from the existing public-NAV API at import time; estimates are not treated as verified holdings history and the original fund portfolio remains the source of truth for units/costs.
- Record external transfers as contribution/withdrawal. Internal buys/sells are not external cash flows. The displayed XIRR is only meaningful when all material external flows and a reliable current portfolio value are entered.
- For sells, enter the cost basis removed if known; otherwise the app estimates it proportionally from current value/cost. The ledger uses a dedicated asset named `现金账户` as the settlement wallet; cash-like funds are not silently treated as immediately spendable cash.
- Daily wealth snapshots are recorded when the user opens the app and the portfolio value changes. Max drawdown is based only on available snapshots.
- Stress-test shocks are transparent illustrative assumptions, not forecasts. Correlations, full fund look-through, taxes, FX, slippage and liquidity discounts are not yet modeled.

## Release checklist
- [ ] Apply the Supabase migration and verify row-level security with two separate users.
- [ ] Test local backup/restore before and after sign-in.
- [x] Add automated tests for zero-return compounding, goal date edge cases, cash sufficiency, buy/sell cost transfer, dividend/fee treatment, withdrawal realization, XIRR and maximum drawdown.
- [ ] Verify contribution, withdrawal, buy, sell, dividend, fee and tax arithmetic against real anonymized examples.
- [ ] Verify allocation target sums, drift threshold and cashflow-first contribution plan.
- [ ] Verify compounding against an independent calculator for zero and non-zero return cases.
- [ ] Verify XIRR using known dated cash flows.
- [ ] Confirm Vercel preview build and mobile layouts.
- [ ] Review quote provider permissions before any automatic price synchronization is added.

This application is an educational planning and record-keeping tool, not a broker, custodian, tax service or personalized investment adviser.
