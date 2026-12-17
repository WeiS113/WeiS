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
