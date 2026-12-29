"use client";

import { useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";

type Holding = { asset_id?: string; name?: string; type?: string; market_value?: number | string; cost?: number | string };
type Snapshot = {
  id: string; snapshot_date: string; created_at: string; total_assets: number | string; liabilities: number | string;
  net_worth: number | string; total_cost: number | string; unrealized_pnl: number | string;
  realized_pnl: number | string; cash_balance: number | string;
  data_status: "complete" | "partial" | "stale"; holdings?: Holding[] | string;
};
type CashFlow = { transaction_type: "CASH_IN" | "CASH_OUT"; trade_date: string; created_at: string; amount: number | string; fx_rate: number | string };
const num = (v: number | string | undefined) => Number.isFinite(Number(v)) ? Number(v) : 0;
const cny = (v: number) => "¥" + v.toLocaleString("zh-CN", { maximumFractionDigits: 2 });
const dayGap = (a: string, b: string) => Math.round((new Date(b + "T00:00:00").getTime() - new Date(a + "T00:00:00").getTime()) / 86400000);

function xirr(flows: { date: string; value: number }[]): number | null {
  if (flows.length < 2 || !flows.some(x => x.value < 0) || !flows.some(x => x.value > 0)) return null;
  const dates = flows.map(flow => new Date(flow.date + "T00:00:00").getTime());
  if (!dates.every(Number.isFinite) || Math.max(...dates) - Math.min(...dates) < 86400000) return null;
  const origin = Math.min(...flows.map(x => new Date(x.date + "T00:00:00").getTime()));
  const npv = (rate: number) => flows.reduce((sum, f) => {
    const years = (new Date(f.date + "T00:00:00").getTime() - origin) / (365 * 86400000);
    return sum + f.value / Math.pow(1 + rate, years);
  }, 0);
  let low = -0.9999, high = 10;
  let lowValue = npv(low), highValue = npv(high);
  while (Number.isFinite(highValue) && lowValue * highValue > 0 && high < 100000) {
    high = high * 2 + 1;
    highValue = npv(high);
  }
  if (!Number.isFinite(lowValue) || !Number.isFinite(highValue) || lowValue * highValue > 0) return null;
  for (let i = 0; i < 180; i++) {
    const mid = (low + high) / 2;
    const value = npv(mid);
    if (!Number.isFinite(value)) return null;
    if (Math.abs(value) < 0.005) return mid;
    if (lowValue * value <= 0) { high = mid; highValue = value; }
    else { low = mid; lowValue = value; }
  }
  const result = (low + high) / 2;
  return Number.isFinite(result) ? result : null;
}

function parseHoldings(value: Snapshot["holdings"]): Holding[] {
  if (Array.isArray(value)) return value;
  if (typeof value === "string") {
    try { const parsed = JSON.parse(value); return Array.isArray(parsed) ? parsed : []; } catch { return []; }
  }
  return [];
}

const TYPE_LABELS: Record<string, string> = {
  cash: "现金", deposit: "存款/理财", fund: "场外基金", stock: "股票", etf: "ETF",
  bond: "债券", gold: "黄金/商品", overseas: "海外资产", crypto: "数字资产", other: "其他资产"
};

export default function WealthAnalytics({ userId }: { userId: string }) {
  const [rows, setRows] = useState<Snapshot[]>([]);
  const [flows, setFlows] = useState<CashFlow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true);
      const [snapshotResult, flowResult] = await Promise.all([
        supabase.from("wealth_daily_snapshots")
          .select("id,snapshot_date,created_at,total_assets,liabilities,net_worth,total_cost,unrealized_pnl,realized_pnl,cash_balance,data_status,holdings")
          .eq("user_id", userId).order("snapshot_date", { ascending: false }).limit(1000),
        supabase.from("wealth_transactions")
          .select("transaction_type,trade_date,created_at,amount,fx_rate")
          .eq("user_id", userId).in("transaction_type", ["CASH_IN", "CASH_OUT"])
          .order("trade_date", { ascending: true }).limit(5000)
      ]);
      if (!alive) return;
      if (snapshotResult.error) {
        setError("历史快照暂不可读取：" + snapshotResult.error.message);
        setRows([]); setFlows([]);
      } else if (flowResult.error) {
        setError("外部资金流水暂不可读取：" + flowResult.error.message);
        setRows((snapshotResult.data ?? []) as Snapshot[]); setFlows([]);
      } else {
        setError(""); setRows(((snapshotResult.data ?? []) as Snapshot[]).reverse()); setFlows((flowResult.data ?? []) as CashFlow[]);
      }
      setLoading(false);
    })();
    return () => { alive = false; };
  }, [userId]);

  const stats = useMemo(() => {
    if (!rows.length) return null;
    const first = rows[0], last = rows[rows.length - 1];
    const latest = num(last.net_worth), initial = num(first.net_worth);
    const recentBase = [...rows].reverse().find(x => dayGap(x.snapshot_date, last.snapshot_date) >= 30) ?? first;
    const thirtyChange = latest - num(recentBase.net_worth);

    const snapshotTime=(row:Snapshot)=>new Date(row.created_at).getTime();
    const relevantFlows=flows.filter(flow=>new Date(flow.created_at).getTime()>snapshotTime(first)&&new Date(flow.created_at).getTime()<=snapshotTime(last)&&flow.trade_date>=first.snapshot_date&&flow.trade_date<=last.snapshot_date);
    const xirrFlows=[{date:first.snapshot_date,value:-initial}];
    for(const flow of relevantFlows)xirrFlows.push({date:flow.trade_date,value:num(flow.amount)*num(flow.fx_rate||1)*(flow.transaction_type==="CASH_IN"?-1:1)});
    xirrFlows.push({date:last.snapshot_date,value:latest});
    const flowsAfterLast=flows.some(flow=>new Date(flow.created_at).getTime()>snapshotTime(last));
    const valuationSeriesComplete=rows.every(row=>row.data_status==="complete");
    const annualXirr=flowsAfterLast||!valuationSeriesComplete?null:xirr(xirrFlows);
    const twrCovered=!flowsAfterLast&&valuationSeriesComplete&&relevantFlows.every(flow=>rows.some(row=>row.snapshot_date>=flow.trade_date&&Number.isFinite(snapshotTime(row))&&snapshotTime(row)>=new Date(flow.created_at).getTime()));
    let twrIndex=1;
    if(rows.length>1&&twrCovered){
      for(let i=1;i<rows.length;i++){
        const previous=num(rows[i-1].net_worth),current=num(rows[i].net_worth),previousTime=snapshotTime(rows[i-1]),currentTime=snapshotTime(rows[i]);
        const flow=relevantFlows.filter(item=>{const time=new Date(item.created_at).getTime();return time>previousTime&&time<=currentTime;})
          .reduce((sum,item)=>sum+num(item.amount)*num(item.fx_rate||1)*(item.transaction_type==="CASH_IN"?1:-1),0);
        if(previous<=0){twrIndex=NaN;break;}
        twrIndex*=1+(current-flow-previous)/previous;
      }
    }else twrIndex=NaN;
    const elapsedDays=Math.max(1,dayGap(first.snapshot_date,last.snapshot_date));
    const twrAnnual=Number.isFinite(twrIndex)&&twrIndex>0?Math.pow(twrIndex,365/elapsedDays)-1:null;

    // Volatility/Sharpe are shown only for a complete daily series. Sparse manual
    // snapshots are not a valid substitute for daily returns.
    const dailySeries = !flowsAfterLast && rows.length >= 31 && rows.every((r, i) => r.data_status === "complete" && (i === 0 || dayGap(rows[i - 1].snapshot_date, r.snapshot_date) === 1));
    const dailyReturns: number[] = [];
    if (dailySeries) {
      for (let i = 1; i < rows.length; i++) {
        const previous = num(rows[i - 1].net_worth);
        if (previous <= 0) { dailyReturns.length = 0; break; }
        const previousTime = snapshotTime(rows[i - 1]), currentTime = snapshotTime(rows[i]);
        const flow = relevantFlows.filter(item => { const time = new Date(item.created_at).getTime(); return time > previousTime && time <= currentTime; })
          .reduce((sum, item) => sum + num(item.amount) * num(item.fx_rate || 1) * (item.transaction_type === "CASH_IN" ? 1 : -1), 0);
        dailyReturns.push((num(rows[i].net_worth) - flow) / previous - 1);
      }
    }
    let volatility: number | null = null, sharpe: number | null = null, dailyMaxDrawdown: number | null = null;
    if (dailyReturns.length >= 30) {
      const mean = dailyReturns.reduce((a, b) => a + b, 0) / dailyReturns.length;
      const variance = dailyReturns.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / (dailyReturns.length - 1);
      const sd = Math.sqrt(variance);
      volatility = sd * Math.sqrt(252);
      // Explicit default risk-free assumption: 2% annualized, converted to a daily rate.
      sharpe = sd > 0 ? ((mean - (Math.pow(1.02, 1 / 252) - 1)) / sd) * Math.sqrt(252) : null;
      let wealthIndex = 1, peakIndex = 1, maxDrop = 0;
      for (const dailyReturn of dailyReturns) {
        wealthIndex *= 1 + dailyReturn;
        peakIndex = Math.max(peakIndex, wealthIndex);
        if (peakIndex > 0) maxDrop = Math.max(maxDrop, (peakIndex - wealthIndex) / peakIndex);
      }
      dailyMaxDrawdown = maxDrop * 100;
    }

    const holdings = parseHoldings(last.holdings);
    const attributionMap = new Map<string, { value: number; cost: number; count: number }>();
    for (const h of holdings) {
      if (h.type === "liability") continue;
      const key = TYPE_LABELS[h.type ?? ""] ?? "其他资产";
      const current = attributionMap.get(key) ?? { value: 0, cost: 0, count: 0 };
      current.value += num(h.market_value); current.cost += num(h.cost); current.count += 1;
      attributionMap.set(key, current);
    }
    const attribution = [...attributionMap.entries()].map(([label, v]) => ({
      label, pnl: v.value - v.cost, value: v.value, count: v.count
    })).sort((a, b) => Math.abs(b.pnl) - Math.abs(a.pnl));

    const gaps = rows.slice(1).filter((r, i) => dayGap(rows[i].snapshot_date, r.snapshot_date) > 1).length;
    const latestAge = Math.max(0, dayGap(last.snapshot_date, new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Shanghai" })));
    return {
      latest, initial, change: latest - initial, thirtyChange, annualXirr, twrAnnual, twrCovered, valuationSeriesComplete,
      firstDate: first.snapshot_date, lastDate: last.snapshot_date,
      complete: rows.filter(x => x.data_status === "complete").length,
      flowCount: flows.length, volatility, sharpe, dailyMaxDrawdown, dailySeries,
      attribution, gaps, latestAge, dailyIntervals: dailyReturns.length
    };
  }, [rows, flows]);

  const chart = useMemo(() => {
    if (rows.length < 2) return null;
    const values = rows.map(r => num(r.net_worth));
    const min = Math.min(...values), max = Math.max(...values), range = max - min || 1;
    const w = 760, h = 210, p = 16;
    const pts = values.map((v, i) => ({ x: p + i * (w - 2 * p) / (values.length - 1), y: h - p - (v - min) / range * (h - 2 * p) }));
    return { w, h, path: pts.map((v, i) => (i ? "L" : "M") + v.x.toFixed(1) + "," + v.y.toFixed(1)).join(" "), min, max };
  }, [rows]);

  return <section className="mt-4 space-y-4">
    <div className="grid gap-4 xl:grid-cols-[1.5fr_1fr]">
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_5px_22px_rgba(15,23,42,.035)] sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2"><div><h2 className="font-semibold text-slate-900">净资产历史曲线</h2><p className="mt-1 text-xs text-slate-400">基于手动保存的每日快照；展示家庭净资产变化</p></div><span className="rounded-full bg-slate-50 px-2.5 py-1 text-xs text-slate-500">{rows.length} 条记录</span></div>
        {loading ? <p className="py-16 text-center text-sm text-slate-400">正在读取历史快照…</p> : error ? <p className="py-12 text-sm text-amber-700">{error}</p> : rows.length < 2 ? <div className="py-14 text-center"><p className="text-sm font-medium text-slate-600">历史数据还不够</p><p className="mt-1 text-xs text-slate-400">至少保存两天的资产快照后，这里才会显示趋势曲线。</p></div> : <>
          <div className="mt-5 flex items-end justify-between gap-3"><div><p className="text-xs text-slate-400">最新净资产</p><p className="mt-1 text-2xl font-semibold tabular-nums text-slate-950">{cny(stats!.latest)}</p></div><div className="text-right"><p className="text-xs text-slate-400">较首条记录变化</p><p className={"mt-1 text-lg font-semibold tabular-nums " + (stats!.change >= 0 ? "text-rose-600" : "text-emerald-600")}>{stats!.change >= 0 ? "+" : ""}{cny(stats!.change)}</p></div></div>
          <div className="mt-4"><svg viewBox={"0 0 " + chart!.w + " " + chart!.h} role="img" aria-label="净资产历史变化曲线" className="h-auto w-full overflow-visible"><line x1="16" y1="16" x2="744" y2="16" stroke="#e2e8f0" strokeDasharray="4 5"/><line x1="16" y1="105" x2="744" y2="105" stroke="#e2e8f0" strokeDasharray="4 5"/><line x1="16" y1="194" x2="744" y2="194" stroke="#e2e8f0" strokeDasharray="4 5"/><path d={chart!.path} fill="none" stroke="#C45B68" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/></svg><div className="flex justify-between text-[10px] text-slate-400"><span>{stats!.firstDate}</span><span>{stats!.lastDate}</span></div><div className="mt-2 flex justify-between text-xs text-slate-400"><span>低点 {cny(chart!.min)}</span><span>高点 {cny(chart!.max)}</span></div></div>
        </>}
      </div>
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_5px_22px_rgba(15,23,42,.035)] sm:p-5">
        <h2 className="font-semibold text-slate-900">收益绩效与风险指标</h2>
        {loading ? <p className="py-10 text-sm text-slate-400">正在计算…</p> : !stats ? <p className="py-10 text-sm text-slate-400">保存快照后生成历史指标。</p> : <>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">资金加权年化收益率 XIRR</p><p className="mt-1 text-lg font-semibold tabular-nums text-slate-900">{stats.annualXirr === null ? (stats.valuationSeriesComplete ? "数据不足/无唯一解" : "估值数据不完整") : (stats.annualXirr * 100).toFixed(2) + "%"}</p></div>
            <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">时间加权年化收益率 TWR</p><p className="mt-1 text-lg font-semibold tabular-nums text-slate-900">{stats.twrAnnual === null ? (stats.valuationSeriesComplete ? "数据不足" : "估值数据不完整") : (stats.twrAnnual * 100).toFixed(2) + "%"}</p></div>
            <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">年化波动率</p><p className="mt-1 text-lg font-semibold tabular-nums text-slate-900">{stats.volatility === null ? "需要连续日频数据" : (stats.volatility * 100).toFixed(2) + "%"}</p></div>
            <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">夏普比率</p><p className="mt-1 text-lg font-semibold tabular-nums text-slate-900">{stats.sharpe === null ? "需要连续日频数据" : stats.sharpe.toFixed(2)}</p></div>
            <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">近30天净资产变化</p><p className="mt-1 text-lg font-semibold tabular-nums text-slate-900">{cny(stats.thirtyChange)}</p></div>
            <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">日频最大回撤</p><p className="mt-1 text-lg font-semibold tabular-nums text-slate-900">{stats.dailyMaxDrawdown === null ? "需要连续日频数据" : stats.dailyMaxDrawdown.toFixed(2) + "%"}</p></div>
          </div>
          <div className="mt-4 space-y-2 text-xs text-slate-500"><p>快照：{rows.length} 条，其中完整 {stats.complete} 条；收益率核算序列{stats.valuationSeriesComplete?"完整":"含部分/过期估值"}</p><p>外部资金流水：{stats.flowCount} 笔</p><p>统计区间：{stats.firstDate} 至 {stats.lastDate}</p><p>日频连续性：{stats.dailySeries ? "满足" : "不足"}；中断区间 {stats.gaps} 处</p><p>最新快照距今天：{stats.latestAge} 天</p></div>
          <p className="mt-4 rounded-xl border border-amber-100 bg-amber-50 p-3 text-xs leading-5 text-amber-800">XIRR 以首条净资产快照为初始投入，并使用之后登记的外部转入/转出和期末净资产；XIRR 与 TWR 仅在所选区间内每条快照均标记为 complete 时计算，包含 partial/stale 估值时明确暂停收益率计算。TWR 要求每笔外部资金流水当天都有快照。波动率、夏普和日频最大回撤仅在至少31条连续、完整的日快照时计算；夏普暂按年化无风险利率2%估算。净资产指标包含负债，不等同于单只基金或证券组合绩效。</p>
        </>}
      </div>
    </div>
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_5px_22px_rgba(15,23,42,.035)] sm:p-5">
      <div><h2 className="font-semibold text-slate-900">资产类别未实现盈亏归因</h2><p className="mt-1 text-xs text-slate-400">按最新快照中的市值减累计成本统计；不包含已实现收益、分红及费用，不代表完整收益贡献</p></div>
      {loading ? <p className="py-8 text-sm text-slate-400">正在读取资产快照…</p> : !stats?.attribution.length ? <p className="py-8 text-sm text-slate-400">保存一份包含持仓明细的快照后显示归因。</p> : <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[520px] text-left text-sm"><thead><tr className="border-b border-slate-200 text-xs text-slate-400"><th className="py-3">资产类别</th><th>资产数量</th><th>市值</th><th>未实现盈亏</th></tr></thead><tbody>{stats.attribution.map(item => <tr key={item.label} className="border-b border-slate-100"><td className="py-3 font-medium text-slate-700">{item.label}</td><td>{item.count}</td><td className="tabular-nums">{cny(item.value)}</td><td className={"font-semibold tabular-nums " + (item.pnl >= 0 ? "text-rose-600" : "text-emerald-600")}>{item.pnl >= 0 ? "+" : ""}{cny(item.pnl)}</td></tr>)}</tbody></table></div>}
    </div>
  </section>;
}
