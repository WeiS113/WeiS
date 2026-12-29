export type AllocationClass = "cash" | "fixed_income" | "domestic_equity" | "overseas_equity" | "gold" | "alternative";
export type PositionLike = { asset: { id: string; name: string; asset_type: string; allocation_class?: string | null }; marketValue: number; quantity: number; cost: number; realized: number; unrealized: number };
export type AllocationRow = { key: AllocationClass; label: string; current: number; target: number; currentWeight: number; targetWeight: number; difference: number; differenceWeight: number };
export const ALLOCATION_CLASSES: { key: AllocationClass; label: string }[] = [
  { key: "cash", label: "现金及活期" },
  { key: "fixed_income", label: "存款及固收" },
  { key: "domestic_equity", label: "境内权益" },
  { key: "overseas_equity", label: "海外权益" },
  { key: "gold", label: "黄金及商品" },
  { key: "alternative", label: "其他另类" }
];
export const ALLOCATION_PRESETS: Record<string, Record<AllocationClass, number>> = {
  cautious: { cash: 15, fixed_income: 50, domestic_equity: 20, overseas_equity: 5, gold: 10, alternative: 0 },
  balanced: { cash: 10, fixed_income: 30, domestic_equity: 35, overseas_equity: 15, gold: 10, alternative: 0 },
  growth: { cash: 8, fixed_income: 18, domestic_equity: 42, overseas_equity: 22, gold: 10, alternative: 0 },
  aggressive: { cash: 5, fixed_income: 10, domestic_equity: 50, overseas_equity: 25, gold: 10, alternative: 0 }
};
export function inferAllocationClass(assetType: string): AllocationClass {
  if (assetType === "cash") return "cash";
  if (assetType === "deposit" || assetType === "bond") return "fixed_income";
  if (assetType === "overseas") return "overseas_equity";
  if (assetType === "gold") return "gold";
  if (assetType === "crypto" || assetType === "other") return "alternative";
  return "domestic_equity";
}
export function normalizeTargets(input: Partial<Record<AllocationClass, number>>): Record<AllocationClass, number> {
  const values = Object.fromEntries(ALLOCATION_CLASSES.map(({ key }) => [key, Math.max(0, Number(input[key]) || 0)])) as Record<AllocationClass, number>;
  const total = Object.values(values).reduce((sum, value) => sum + value, 0);
  if (total <= 0) return { ...ALLOCATION_PRESETS.balanced };
  return Object.fromEntries(ALLOCATION_CLASSES.map(({ key }) => [key, values[key] * 100 / total])) as Record<AllocationClass, number>;
}
export function calculateAllocation(positions: PositionLike[], targets: Partial<Record<AllocationClass, number>>): AllocationRow[] {
  const current: Record<AllocationClass, number> = { cash: 0, fixed_income: 0, domestic_equity: 0, overseas_equity: 0, gold: 0, alternative: 0 };
  for (const position of positions) {
    if (position.asset.asset_type === "liability" || !Number.isFinite(position.marketValue)) continue;
    const key = (ALLOCATION_CLASSES.some((item) => item.key === position.asset.allocation_class) ? position.asset.allocation_class : inferAllocationClass(position.asset.asset_type)) as AllocationClass;
    current[key] += Math.max(0, position.marketValue);
  }
  const total = Object.values(current).reduce((sum, value) => sum + value, 0);
  const normalized = normalizeTargets(targets);
  return ALLOCATION_CLASSES.map(({ key, label }) => {
    const targetWeight = normalized[key];
    const target = total * targetWeight / 100;
    return { key, label, current: current[key], target, currentWeight: total ? current[key] / total * 100 : 0, targetWeight, difference: target - current[key], differenceWeight: targetWeight - (total ? current[key] / total * 100 : 0) };
  });
}
export function compoundValue(initial: number, monthlyContribution: number, annualRate: number, years: number, inflationRate = 0): { nominal: number; real: number; contributed: number; gain: number } {
  const months = Math.max(0, Math.round(years * 12));
  const rate = Math.pow(1 + annualRate, 1 / 12) - 1;
  let value = Math.max(0, initial);
  for (let month = 0; month < months; month += 1) value = value * (1 + rate) + Math.max(0, monthlyContribution);
  const contributed = Math.max(0, initial) + Math.max(0, monthlyContribution) * months;
  const real = value / Math.pow(1 + Math.max(-0.99, inflationRate), years);
  return { nominal: value, real, contributed, gain: value - contributed };
}
export function requiredMonthlyContribution(target: number, current: number, annualRate: number, months: number): number {
  const n = Math.max(0, Math.floor(months));
  if (!n) return Math.max(0, target - current);
  const rate = Math.pow(1 + annualRate, 1 / 12) - 1;
  const futureCurrent = Math.max(0, current) * Math.pow(1 + rate, n);
  const gap = Math.max(0, target - futureCurrent);
  if (Math.abs(rate) < 1e-10) return gap / n;
  return gap * rate / (Math.pow(1 + rate, n) - 1);
}
export function emergencyCoverageMonths(liquidAssets: number, monthlyExpenses: number): number | null {
  if (monthlyExpenses <= 0) return null;
  return Math.max(0, liquidAssets) / monthlyExpenses;
}
export function portfolioHealth(input: { cash: number; monthlyExpenses: number; liabilities: number; assets: number; largestPosition: number; allocationDrift: number }): { label: string; level: "good" | "watch" | "risk"; reasons: string[] } {
  const reasons: string[] = [];
  const reserve = emergencyCoverageMonths(input.cash, input.monthlyExpenses);
  const debtRatio = input.assets > 0 ? input.liabilities / input.assets : 0;
  if (reserve !== null && reserve < 3) reasons.push("流动性储备不足 3 个月生活支出");
  if (debtRatio > 0.4) reasons.push("负债占总资产比例超过 40%");
  if (input.largestPosition > 0.35) reasons.push("单一资产占比超过 35%");
  if (input.allocationDrift > 10) reasons.push("组合偏离目标配置超过 10 个百分点");
  return { label: reasons.length >= 2 ? "需要优先处理" : reasons.length ? "有待改善" : "运行平稳", level: reasons.length >= 2 ? "risk" : reasons.length ? "watch" : "good", reasons };
}


export type NewMoneyAllocationRow = {
  key: AllocationClass;
  label: string;
  currentWeight: number;
  targetWeight: number;
  shortfall: number;
  monthlyAmount: number;
};
export type NewMoneyAllocationPlan = {
  monthlyBudget: number;
  totalGap: number;
  allocated: number;
  unallocated: number;
  rows: NewMoneyAllocationRow[];
};

/**
 * Allocate only new monthly money to underweight asset classes.
 * It never sells overweight positions; any budget above all remaining gaps stays unallocated.
 * Amounts are rounded to cents with deterministic largest-remainder allocation.
 */
export function buildNewMoneyAllocationPlan(
  allocation: AllocationRow[],
  monthlyBudget: number
): NewMoneyAllocationPlan {
  const budget = Math.round(Math.max(0, Number.isFinite(monthlyBudget) ? monthlyBudget : 0) * 100) / 100;
  const underweight = allocation
    .filter(row => Number.isFinite(row.difference) && row.difference > 0.005)
     .map(row => ({ row, gap: Math.round(Math.max(0, row.difference) * 100) / 100 }));
  const totalGap = Math.round(underweight.reduce((sum, item) => sum + item.gap, 0) * 100) / 100;
  const deployable = Math.min(budget, totalGap);
  if (deployable <= 0 || totalGap <= 0) {
    return { monthlyBudget: budget, totalGap, allocated: 0, unallocated: budget, rows: [] };
  }

  const exact = underweight.map(item => {
    const raw = deployable * item.gap / totalGap;
    const cents = Math.floor(raw * 100 + 1e-9);
    return { ...item, cents, remainder: raw * 100 - cents };
  });
  let remainingCents = Math.max(0, Math.round(deployable * 100) - exact.reduce((sum, item) => sum + item.cents, 0));
  const order = [...exact].sort((a, b) => b.remainder - a.remainder || a.row.key.localeCompare(b.row.key));
  for (const item of order) {
    if (remainingCents <= 0) break;
    const cap = Math.round(item.gap * 100);
    if (item.cents < cap) { item.cents += 1; remainingCents -= 1; }
  }

  const rows = exact.map(item => ({
    key: item.row.key,
    label: item.row.label,
    currentWeight: item.row.currentWeight,
    targetWeight: item.row.targetWeight,
    shortfall: Math.round(item.gap * 100) / 100,
    monthlyAmount: item.cents / 100
  })).filter(row => row.monthlyAmount > 0).sort((a, b) => b.monthlyAmount - a.monthlyAmount);
  const allocated = Math.round(rows.reduce((sum, row) => sum + row.monthlyAmount, 0) * 100) / 100;
  return {
    monthlyBudget: budget,
    totalGap,
    allocated,
    unallocated: Math.round(Math.max(0, budget - allocated) * 100) / 100,
    rows
  };
}
