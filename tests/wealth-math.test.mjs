import test from "node:test";
import assert from "node:assert/strict";
import { applyLedgerTransaction, futureValue, maxDrawdown, portfolioProfit, requiredMonthly, xirr } from "../lib/wealth-math.mjs";

const cash = (value, cost = value) => ({ id:"cash", name:"现金账户", category:"cash", value, cost, updatedAt:"2026-01-01" });
const fund = (value, cost = value) => ({ id:"fund", name:"基金A", category:"domesticEquity", value, cost, updatedAt:"2026-01-01" });

test("zero-return compounding adds principal and monthly contributions exactly", () => {
  const result = futureValue(10000, 1000, 0, 10, 0, 0);
  assert.equal(result.fv, 130000);
  assert.equal(result.contributions, 130000);
  assert.equal(result.earnings, 0);
});

test("required monthly contribution handles a zero-return target", () => {
  assert.equal(requiredMonthly(120000, 0, 0, 10, 0), 1000);
});

test("overdue goals do not compound backwards", () => {
  const result = futureValue(50000, 1000, 5, 0, 0.5, 2);
  assert.equal(result.fv, 50000);
  assert.equal(result.real, 50000);
});

test("cash cannot go negative when buying or paying fees", () => {
  assert.throws(() => applyLedgerTransaction({ assets:[cash(100), fund(0)], kind:"buy", amount:101, assetId:"fund" }), /现金余额不足/);
  assert.throws(() => applyLedgerTransaction({ assets:[cash(100)], kind:"fee", amount:101 }), /现金余额不足/);
});

test("dividends and fees flow through cash value-cost once, without double counting", () => {
  let assets = [cash(100)];
  let txs = [];
  assets = applyLedgerTransaction({ assets, kind:"interest", amount:10 }).assets;
  assets = applyLedgerTransaction({ assets, kind:"fee", amount:5 }).assets;
  const result = portfolioProfit(assets, txs);
  assert.equal(result.unrealized, 5);
  assert.equal(result.realized, 0);
  assert.equal(result.total, 5);
});

test("buy and sell transfer value between cash and investment while retaining profit", () => {
  let assets = [cash(100), fund(0, 0)];
  let txs = [];
  const buy = applyLedgerTransaction({ assets, kind:"buy", amount:50, assetId:"fund" });
  assets = buy.assets;
  txs.push({ realizedPnl:buy.realizedPnl });
  assets = assets.map(a => a.id === "fund" ? { ...a, value:60 } : a);
  const sell = applyLedgerTransaction({ assets, kind:"sell", amount:30, assetId:"fund", costRemoved:25 });
  assets = sell.assets;
  txs.push({ realizedPnl:sell.realizedPnl });
  const result = portfolioProfit(assets, txs);
  assert.equal(assets.reduce((s,a)=>s+a.value,0),110);
  assert.ok(Math.abs(result.total - 10) < 1e-8);
});

test("withdrawal realizes the cash gain but leaves total profit unchanged", () => {
  const result = applyLedgerTransaction({ assets:[cash(120,100)], kind:"withdrawal", amount:110 });
  const pnl = portfolioProfit(result.assets,[{realizedPnl:result.realizedPnl}]);
  assert.ok(Math.abs(pnl.total - 20) < 1e-8);
  assert.ok(result.assets.every(a=>a.value >= 0));
});

test("XIRR solves a known one-year 10 percent return", () => {
  const result = xirr([{kind:"opening",date:"2023-01-01",amount:1000}],1100,"2024-01-01");
  assert.ok(result !== null && Math.abs(result - 10) < 0.01);
});

test("XIRR is unavailable without a valid opening or contribution flow", () => {
  assert.equal(xirr([],1000,"2024-01-01"),null);
});

test("maximum drawdown is calculated from ordered snapshots", () => {
  assert.equal(maxDrawdown([{date:"2024-01-01",value:100},{date:"2024-01-02",value:120},{date:"2024-01-03",value:90}]),-25);
});

test("money-market fund assets are not silently treated as settlement cash", () => {
  const moneyFund = { id:"mmf", name:"货币基金", category:"cash", value:1000, cost:1000, updatedAt:"2026-01-01" };
  assert.throws(() => applyLedgerTransaction({ assets:[moneyFund, fund(0,0)], kind:"buy", amount:100, assetId:"fund" }), /现金资产余额不足/);
});
