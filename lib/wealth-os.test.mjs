import test from "node:test";
import assert from "node:assert/strict";
import { ALLOCATION_PRESETS, calculateAllocation, compoundValue, emergencyCoverageMonths, inferAllocationClass, normalizeTargets, portfolioHealth, requiredMonthlyContribution } from "./wealth-os.ts";
test("allocation targets normalize and portfolio values map into investment classes", () => {
  const targets = normalizeTargets({ cash: 10, fixed_income: 30, domestic_equity: 40, overseas_equity: 10, gold: 10, alternative: 0 });
  assert.equal(Object.values(targets).reduce((a, b) => a + b, 0), 100);
  assert.equal(inferAllocationClass("cash"), "cash");
  const rows = calculateAllocation([{ asset: { id: "1", name: "cash", asset_type: "cash" }, marketValue: 100, quantity: 100, cost: 100, realized: 0, unrealized: 0 }, { asset: { id: "2", name: "fund", asset_type: "fund" }, marketValue: 900, quantity: 90, cost: 800, realized: 0, unrealized: 100 }], targets);
  assert.equal(rows.find((x) => x.key === "cash")?.currentWeight, 10);
  assert.equal(rows.find((x) => x.key === "domestic_equity")?.current, 900);
});
test("compound projection separates contributions, gain and inflation-adjusted value", () => {
  const result = compoundValue(10000, 1000, 0.06, 10, 0.02);
  assert.ok(result.nominal > result.contributed);
  assert.equal(result.contributed, 130000);
  assert.ok(result.real < result.nominal);
  assert.ok(result.gain > 0);
});
test("required monthly saving solves the future value target", () => {
  const monthly = requiredMonthlyContribution(500000, 50000, 0.05, 120);
  const projected = compoundValue(50000, monthly, 0.05, 10, 0);
  assert.ok(Math.abs(projected.nominal - 500000) < 1);
});
test("emergency coverage and health checks are explicit", () => {
  assert.equal(emergencyCoverageMonths(30000, 10000), 3);
  assert.equal(emergencyCoverageMonths(30000, 0), null);
  assert.equal(portfolioHealth({ cash: 1000, monthlyExpenses: 10000, liabilities: 50000, assets: 100000, largestPosition: 0.5, allocationDrift: 12 }).level, "risk");
});
test("preset target weights each sum to 100", () => {
  for (const preset of Object.values(ALLOCATION_PRESETS)) assert.equal(Object.values(preset).reduce((a, b) => a + b, 0), 100);
});


import { buildNewMoneyAllocationPlan } from "./wealth-os.ts";
test("new monthly money is allocated only to underweight classes and never sells overweight assets", () => {
  const rows = calculateAllocation([
    { asset: { id: "cash", name: "cash", asset_type: "cash" }, marketValue: 100, quantity: 100, cost: 100, realized: 0, unrealized: 0 },
    { asset: { id: "fund", name: "fund", asset_type: "fund" }, marketValue: 900, quantity: 90, cost: 800, realized: 0, unrealized: 100 }
  ], { cash: 20, fixed_income: 20, domestic_equity: 40, overseas_equity: 10, gold: 10, alternative: 0 });
  const plan = buildNewMoneyAllocationPlan(rows, 1000);
  assert.equal(plan.monthlyBudget, 1000);
  assert.equal(plan.allocated, 1000);
  assert.equal(plan.unallocated, 0);
  assert.ok(plan.rows.every(row => row.monthlyAmount > 0 && row.monthlyAmount <= row.shortfall + 0.01));
  assert.ok(!plan.rows.some(row => row.key === "domestic_equity"));
});
test("new money plan caps at total underweight gap and preserves surplus as unallocated", () => {
  const rows = calculateAllocation([
    { asset: { id: "cash", name: "cash", asset_type: "cash" }, marketValue: 100, quantity: 100, cost: 100, realized: 0, unrealized: 0 },
    { asset: { id: "fund", name: "fund", asset_type: "fund" }, marketValue: 900, quantity: 90, cost: 800, realized: 0, unrealized: 100 }
  ], { cash: 10, fixed_income: 10, domestic_equity: 70, overseas_equity: 5, gold: 5, alternative: 0 });
  const plan = buildNewMoneyAllocationPlan(rows, 5000);
  assert.equal(plan.allocated, plan.totalGap);
  assert.equal(plan.unallocated, 5000 - plan.totalGap);
});
test("new money plan leaves the full budget unallocated when no class is underweight", () => {
  const plan = buildNewMoneyAllocationPlan([], 123.45);
  assert.equal(plan.allocated, 0);
  assert.equal(plan.unallocated, 123.45);
  assert.deepEqual(plan.rows, []);
});
