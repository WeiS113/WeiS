const EPSILON = 1e-8;
const today = () => new Date().toISOString().slice(0, 10);

export function futureValue(principal, monthly, annualReturn, years, fee = 0, inflation = 0) {
  const p = Math.max(0, Number(principal) || 0);
  const m = Math.max(0, Number(monthly) || 0);
  const y = Math.max(0, Number(years) || 0);
  const annual = Math.max(-100, Number(annualReturn) || 0);
  const cost = Math.min(100, Math.max(0, Number(fee) || 0));
  const cpi = Math.max(-99, Number(inflation) || 0);
  const n = Math.max(0, Math.round(y * 12));
  const netAnnual = Math.max(-1, (1 + annual / 100) * (1 - cost / 100) - 1);
  const r = Math.pow(1 + netAnnual, 1 / 12) - 1;
  const factor = Math.pow(1 + r, n);
  const contributionFactor = n === 0 ? 0 : Math.abs(r) < 1e-10 ? n : (factor - 1) / r;
  const fv = p * factor + m * contributionFactor;
  const contributions = p + m * n;
  return {
    fv,
    real: fv / Math.pow(1 + cpi / 100, y),
    contributions,
    earnings: fv - contributions,
    netAnnual: netAnnual * 100
  };
}

export function requiredMonthly(target, principal, annualReturn, years, fee = 0) {
  const goal = Math.max(0, Number(target) || 0);
  const p = Math.max(0, Number(principal) || 0);
  const y = Math.max(0, Number(years) || 0);
  const annual = Math.max(-100, Number(annualReturn) || 0);
  const cost = Math.min(100, Math.max(0, Number(fee) || 0));
  const n = Math.max(1, Math.round(y * 12));
  const netAnnual = Math.max(-1, (1 + annual / 100) * (1 - cost / 100) - 1);
  const r = Math.pow(1 + netAnnual, 1 / 12) - 1;
  const factor = Math.pow(1 + r, n);
  const remaining = goal - p * factor;
  if (remaining <= 0) return 0;
  const contributionFactor = Math.abs(r) < 1e-10 ? n : (factor - 1) / r;
  return contributionFactor > 0 ? remaining / contributionFactor : remaining;
}

export function xirr(transactions, terminalValue, valuationDate = today()) {
  const flows = (Array.isArray(transactions) ? transactions : [])
    .filter(t => ["opening", "contribution", "withdrawal"].includes(t.kind))
    .map(t => ({ date: t.date, amount: t.kind === "withdrawal" ? Number(t.amount) : -Number(t.amount) }))
    .filter(f => Number.isFinite(f.amount) && Number.isFinite(Date.parse(f.date + "T00:00:00Z")));
  const terminal = Number(terminalValue);
  if (!Number.isFinite(terminal) || terminal <= 0) return null;
  flows.push({ date: valuationDate, amount: terminal });
  if (!flows.some(f => f.amount < 0) || !flows.some(f => f.amount > 0)) return null;
  const times = flows.map(f => Date.parse(f.date + "T00:00:00Z"));
  const start = Math.min(...times);
  const npv = rate => flows.reduce((sum, f) => {
    const years = Math.max(0, (Date.parse(f.date + "T00:00:00Z") - start) / 86400000 / 365);
    return sum + f.amount / Math.pow(1 + rate, years);
  }, 0);
  let low = -0.9999;
  let high = 10;
  let fl = npv(low);
  let fh = npv(high);
  let expansions = 0;
  while (fl * fh > 0 && expansions < 8) {
    high = high * 2 + 1;
    fh = npv(high);
    expansions++;
  }
  if (!Number.isFinite(fl) || !Number.isFinite(fh) || fl * fh > 0) return null;
  for (let i = 0; i < 160; i++) {
    const mid = (low + high) / 2;
    const fm = npv(mid);
    if (!Number.isFinite(fm)) return null;
    if (Math.abs(fm) < 1e-8) return mid * 100;
    if (fl * fm <= 0) { high = mid; fh = fm; }
    else { low = mid; fl = fm; }
  }
  return ((low + high) / 2) * 100;
}

export function maxDrawdown(snapshots) {
  if (!Array.isArray(snapshots) || snapshots.length < 2) return null;
  const ordered = [...snapshots].filter(s => Number.isFinite(Number(s.value)) && Number(s.value) >= 0).sort((a, b) => a.date.localeCompare(b.date));
  if (ordered.length < 2) return null;
  let peak = ordered[0].value;
  let worst = 0;
  for (const snapshot of ordered) {
    peak = Math.max(peak, snapshot.value);
    if (peak > 0) worst = Math.min(worst, (snapshot.value / peak - 1) * 100);
  }
  return worst;
}

export function applyLedgerTransaction({ assets, kind, amount, assetId = "", costRemoved: requestedCost, date = today() }) {
  if (!Array.isArray(assets)) throw new Error("资产列表无效。");
  if (!Number.isFinite(amount) || amount <= 0) throw new Error("交易金额必须大于0。");
  const next = assets.map(asset => ({ ...asset }));
  let costRemoved = 0;
  let realizedPnl = 0;
  const addCash = (valueDelta, costDelta) => {
    const index = next.findIndex(asset => asset.category === "cash" && asset.name === "现金账户");
    if (index < 0) {
      if (valueDelta < 0) throw new Error("现金资产余额不足，请先记录资金转入或补充现金资产。");
      next.push({
        id: "cash-account-" + Date.now(),
        name: "现金账户",
        code: "",
        category: "cash",
        value: valueDelta,
        cost: Math.max(0, costDelta),
        updatedAt: date,
        note: "由交易流水自动维护"
      });
    } else {
      next[index] = {
        ...next[index],
        value: Math.max(0, next[index].value + valueDelta),
        cost: Math.max(0, next[index].cost + costDelta),
        updatedAt: date
      };
    }
  };
  const consumeCash = (value, settleCost) => {
    const cashRows = next.map((asset, index) => ({ asset, index })).filter(row => row.asset.category === "cash" && row.asset.name === "现金账户" && row.asset.value > 0);
    const available = cashRows.reduce((sum, row) => sum + row.asset.value, 0);
    if (available + EPSILON < value) throw new Error("现金余额不足：需要 ¥" + value.toFixed(2) + "，当前现金资产合计 ¥" + available.toFixed(2) + "。请先记录资金转入。");
    let remaining = value;
    let removedBasis = 0;
    for (let i = 0; i < cashRows.length && remaining > EPSILON; i++) {
      const { asset, index } = cashRows[i];
      const take = Math.min(asset.value, remaining);
      const basis = settleCost && asset.value > 0 ? asset.cost * take / asset.value : 0;
      next[index] = {
        ...asset,
        value: Math.max(0, asset.value - take),
        cost: Math.max(0, asset.cost - basis),
        updatedAt: date
      };
      remaining -= take;
      removedBasis += basis;
    }
    return removedBasis;
  };

  if (kind === "contribution") {
    addCash(amount, amount);
  } else if (kind === "dividend" || kind === "interest") {
    addCash(amount, 0);
  } else if (kind === "withdrawal") {
    costRemoved = consumeCash(amount, true);
    realizedPnl = amount - costRemoved;
  } else if (kind === "fee" || kind === "tax") {
    consumeCash(amount, false);
  } else if (kind === "buy") {
    const index = next.findIndex(asset => asset.id === assetId);
    if (index < 0 || next[index].category === "cash") throw new Error("请选择有效的非现金资产进行买入。");
    costRemoved = consumeCash(amount, true);
    realizedPnl = amount - costRemoved;
    next[index] = { ...next[index], value: next[index].value + amount, cost: next[index].cost + amount, updatedAt: date };
  } else if (kind === "sell") {
    const index = next.findIndex(asset => asset.id === assetId);
    if (index < 0 || next[index].category === "cash") throw new Error("请选择有效的非现金资产进行卖出。");
    const asset = next[index];
    if (amount > asset.value + EPSILON) throw new Error("卖出金额不能超过该资产当前市值。");
    costRemoved = requestedCost == null ? (asset.value > 0 ? amount * asset.cost / asset.value : 0) : Number(requestedCost);
    if (!Number.isFinite(costRemoved) || costRemoved < 0 || costRemoved > asset.cost + EPSILON) throw new Error("卖出对应成本必须在0至剩余成本之间。");
    costRemoved = Math.min(asset.cost, costRemoved);
    realizedPnl = amount - costRemoved;
    next[index] = {
      ...asset,
      value: Math.max(0, asset.value - amount),
      cost: Math.max(0, asset.cost - costRemoved),
      updatedAt: date
    };
    addCash(amount, amount);
  } else {
    throw new Error("不支持的交易类型。");
  }
  return { assets: next, costRemoved, realizedPnl };
}

export function portfolioProfit(assets, transactions) {
  const unrealized = (Array.isArray(assets) ? assets : []).reduce((sum, asset) => sum + (Number(asset.value) || 0) - (Number(asset.cost) || 0), 0);
  const realized = (Array.isArray(transactions) ? transactions : []).reduce((sum, tx) => sum + (Number(tx.realizedPnl) || 0), 0);
  return { unrealized, realized, total: unrealized + realized };
}
