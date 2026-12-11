-- Explicit external cash movements are required for valid portfolio performance metrics.
-- Record contributions/withdrawals against a cash asset (unit price = 1).
alter table public.wealth_transactions
  drop constraint if exists wealth_transactions_transaction_type_check;
alter table public.wealth_transactions
  add constraint wealth_transactions_transaction_type_check
  check (transaction_type in ('BUY','SELL','INCOME','FEE','ADJUSTMENT','CASH_IN','CASH_OUT'));
