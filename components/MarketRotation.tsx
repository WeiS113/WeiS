"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

type Quote = { code?: string; symbol?: string; name: string; short?: string; style?: string; price: number | null; change: number | null; change5d?: number | null; change20d?: number | null; netFlow?: number | null; netRatio?: number | null; time?: string | null; asOf?: string | null; source?: string; error?: string };
type Payload = {
  requestedAt: string; marketDate: string; cnIndices: Quote[]; usIndices: Quote[];
  industries: (Quote | null)[]; flows: { inflow: Quote[]; outflow: Quote[] };
  usSectors: Quote[]; cnStyle: Quote[]; usStyle: Quote[]; northbound: null | {
    date: string | null; total: number; sh: number | null; sz: number | null; avg5: number | null; avg20: number | null; delta: number | null; deltaPct: number | null; vsAvg5Pct: number | null; source: string; note: string;
  }; sources: { cn: string; us: string; northbound: string };
};
const fmt = (v: number | null | undefined, digits = 2) => v == null || !Number.isFinite(v) ? "—" : (v > 0 ? "+" : "") + v.toFixed(digits) + "%";
const money = (v: number | null | undefined) => v == null ? "—" : (v > 0 ? "+" : "") + v.toFixed(2) + "亿";
const tone = (v: number | null | undefined) => v == null ? "text-slate-400" : v >= 0 ? "text-[#ff5964]" : "text-[#19c99a]";
const bgTone = (v: number | null | undefined) => v == null ? "bg-slate-800/70 border-slate-700" : v >= 0 ? "bg-rose-500/[var(--heat)] border-rose-400/20" : "bg-emerald-500/[var(--heat)] border-emerald-400/20";
const cn = (v: number | null | undefined) => v == null ? "text-slate-500" : v >= 0 ? "text-rose-400" : "text-emerald-400";
function Panel({ title, sub, children, className = "" }: { title: string; sub?: string; children: React.ReactNode; className?: string }) {
  return <section className={"rounded-2xl border border-[#243047] bg-[#101827] p-4 shadow-[0_12px_34px_rgba(0,0,0,.18)] sm:p-5 " + className}>
    <div className="mb-4 flex items-start justify-between gap-3"><div><h2 className="text-sm font-semibold tracking-wide text-slate-100">{title}</h2>{sub && <p className="mt-1 text-[10px] leading-5 text-slate-500">{sub}</p>}</div></div>{children}
  </section>;
}
function Bars({ rows, negative = false }: { rows: Quote[]; negative?: boolean }) {
  const max = Math.max(1, ...rows.map(x => Math.abs(x.netFlow ?? 0)));
  return <div className="space-y-3">{rows.length ? rows.map((x, i) => <div key={x.code || x.name} className="grid grid-cols-[82px_1fr_66px] items-center gap-2 text-[11px]">
    <span className="truncate text-slate-300">{x.name}</span><div className="h-2 overflow-hidden rounded-full bg-[#202b3d]"><div className={"h-full rounded-full " + (negative ? "bg-emerald-400" : "bg-rose-400")} style={{ width: Math.max(2, Math.abs(x.netFlow ?? 0) / max * 100) + "%" }} /></div><span className={"text-right font-mono tabular-nums " + (negative ? "text-emerald-400" : "text-rose-400")}>{money(x.netFlow)}</span>
  </div>) : <p className="py-5 text-center text-xs text-slate-500">暂无可用资金流数据</p>}</div>;
}
function Metric({ label, value, change, detail }: { label: string; value: string; change?: number | null; detail?: string }) {
  return <div className="rounded-xl border border-[#263249] bg-[#0b1321] p-3"><p className="text-[10px] text-slate-500">{label}</p><p className="mt-2 text-xl font-semibold tracking-tight text-slate-100">{value}</p>{change !== undefined && <p className={"mt-1 text-xs font-semibold " + tone(change)}>{fmt(change)}</p>}{detail && <p className="mt-1 text-[10px] text-slate-600">{detail}</p>}</div>;
}
export default function MarketRotation() {
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [updated, setUpdated] = useState("");
  const [market, setMarket] = useState<"CN" | "US">("CN");
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const response = await fetch("/api/finance/rotation", { cache: "no-store" });
      if (!response.ok) throw new Error("行情服务暂不可用");
      const payload = await response.json() as Payload;
      setData(payload); setUpdated(new Date().toLocaleTimeString("zh-CN", { hour12: false }));
    } catch (e) { setError(e instanceof Error ? e.message : "行情加载失败"); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); const timer = window.setInterval(() => void load(), 60000); return () => window.clearInterval(timer); }, [load]);
  const indices = market === "CN" ? data?.cnIndices ?? [] : data?.usIndices ?? [];
  const sectors = market === "CN" ? data?.industries.filter((x): x is Quote => Boolean(x)) ?? [] : data?.usSectors ?? [];
  const leaders = useMemo(() => [...sectors].filter(x => x.change != null).sort((a,b) => (b.change ?? -999) - (a.change ?? -999)).slice(0,3), [sectors]);
  const laggards = useMemo(() => [...sectors].filter(x => x.change != null).sort((a,b) => (a.change ?? 999) - (b.change ?? 999)).slice(0,3), [sectors]);
  const styles = market === "CN" ? data?.cnStyle ?? [] : data?.usStyle ?? [];
  const stylePairs = market === "CN"
    ? [{ label: "大盘价值", a: styles.find(x=>x.style==="大盘价值"), b: styles.find(x=>x.style==="成长风格") || styles.find(x=>x.style==="科技成长"), left:"大盘价值", right:"小盘 / 成长" }, { label: "高股息", a: styles.find(x=>x.style==="高股息"), b: styles.find(x=>x.style==="科技成长"), left:"红利防御", right:"科技成长" }]
    : [{ label: "价值 vs 成长", a: styles.find(x=>x.symbol==="IWD"), b: styles.find(x=>x.symbol==="IWF"), left:"价值", right:"成长" }, { label: "大盘 vs 小盘", a: styles.find(x=>x.symbol==="SPY"), b: styles.find(x=>x.symbol==="IWM"), left:"大盘", right:"小盘" }];
  const insight = [
    { title: "主线确认：观察涨幅与资金是否共振", text: leaders[0] ? leaders[0].name + " 当前相对领涨（" + fmt(leaders[0].change) + "）。若同时进入净流入前列且成交额放大，可列为短线主线观察对象；单日涨幅不构成追涨依据。" : "等待行业涨跌数据恢复后再识别主线。", tag: "趋势跟踪" },
    { title: "资金验证：优先关注持续净流入", text: data?.flows.inflow[0] ? data.flows.inflow[0].name + " 净流入 " + money(data.flows.inflow[0].netFlow) + "。建议与近 3–5 个交易日持续性、行业宽度及龙头表现交叉验证。" : "行业资金净流入暂不可用，避免用涨幅代替资金证据。", tag: "资金质量" },
    { title: "风格配置：用相对强弱控制暴露", text: stylePairs[0]?.a?.change != null && stylePairs[0]?.b?.change != null ? stylePairs[0].left + " " + fmt(stylePairs[0].a.change) + "，" + stylePairs[0].right + " " + fmt(stylePairs[0].b.change) + "。可按周观察相对收益，避免依据单日波动频繁切换。" : "风格ETF数据不完整，暂不做方向性判断。", tag: "组合平衡" },
  ];
  return <main className="min-h-screen bg-[#080e18] text-slate-100">
    <div className="mx-auto max-w-[1600px] space-y-5 px-3 py-4 sm:px-6 sm:py-6">
      <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#263249] bg-gradient-to-r from-[#121e31] to-[#0d1523] p-5">
        <div><div className="flex items-center gap-2 text-[10px] font-bold tracking-[.24em] text-cyan-400"><span className="h-1.5 w-1.5 rounded-full bg-cyan-400"/> WEIS MARKET INTELLIGENCE</div><h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">行业轮动 · 资金流向</h1><p className="mt-2 text-xs text-slate-400">A股行业热力 / 美股板块轮动 / 风格因子 / 跨市场资金观察</p></div>
        <div className="flex flex-wrap items-center gap-2"><div className="flex rounded-xl border border-[#2b3850] bg-[#0a1220] p-1"><button onClick={()=>setMarket("CN")} className={"rounded-lg px-4 py-2 text-xs font-semibold " + (market==="CN"?"bg-cyan-500 text-[#07111d]":"text-slate-400")}>A 股</button><button onClick={()=>setMarket("US")} className={"rounded-lg px-4 py-2 text-xs font-semibold " + (market==="US"?"bg-cyan-500 text-[#07111d]":"text-slate-400")}>美 股</button></div><button onClick={()=>void load()} disabled={loading} className="rounded-xl border border-[#33425b] px-3 py-2 text-xs text-slate-300 hover:bg-white/5">{loading?"更新中…":"↻ 刷新数据"}</button></div>
      </header>
      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500"><span>数据日期：{data?.marketDate ?? "—"} · 页面刷新：{updated || "—"}（每 60 秒）</span><span className="rounded-full border border-[#33425b] px-2 py-1">{error ? "数据连接异常" : loading ? "正在同步" : "数据源已连接 / 逐项核验"}</span></div>
      {error && <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">{error}。页面不会以模拟数字替代真实行情。</div>}
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{indices.map((x,i)=><Metric key={x.code || x.symbol || i} label={x.name} value={x.price == null ? "—" : x.price.toLocaleString("zh-CN",{maximumFractionDigits:2})} change={x.change} detail={market==="CN" ? "东方财富 · 指数报价" : "Yahoo Finance · 最近可用交易日"}/>)}</section>
      <section className="grid gap-5 xl:grid-cols-[1.5fr_1fr]">
        <Panel title={market==="CN"?"16 个一级行业涨跌热力图":"美股 11 大板块涨跌热力图"} sub="红涨绿跌；颜色深浅随涨跌幅绝对值增强。缺失数据保持灰色，不作补值。">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{sectors.map((x,i)=>{const v=x.change;const alpha=v==null?0.12:Math.min(.52,.13+Math.abs(v)/7*.39);return <div key={x.code||x.symbol||i} style={{"--heat":alpha} as React.CSSProperties} className={"min-h-[86px] rounded-xl border p-3 "+bgTone(v)}><div className="flex items-start justify-between gap-1"><span className="text-xs font-semibold text-slate-100">{x.name}</span><span className="text-[9px] text-slate-400">{x.code||x.symbol||""}</span></div><p className={"mt-3 font-mono text-lg font-semibold "+cn(v)}>{fmt(v)}</p><p className="mt-1 text-[9px] text-slate-400">{x.netFlow==null?"":("净流入 "+money(x.netFlow))}</p></div>})}</div>
          {market==="CN" && sectors.length<16 && <p className="mt-3 text-[10px] text-amber-400">部分行业数据暂缺；仅显示接口实际返回的数据。</p>}
        </Panel>
        <Panel title="今日资金主线 · 行业净流入排行" sub="单位：亿元。来源字段为东方财富行业板块资金流；正值净流入，负值净流出。">
          <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-1"><div><div className="mb-3 text-[10px] font-semibold text-rose-400">净流入 TOP 6</div><Bars rows={data?.flows.inflow ?? []}/></div><div><div className="mb-3 text-[10px] font-semibold text-emerald-400">净流出 TOP 6</div><Bars rows={data?.flows.outflow ?? []} negative/></div></div>
        </Panel>
      </section>
      <section className="grid gap-5 xl:grid-cols-2">
        <Panel title="风格轮动强弱" sub="用可交易ETF代理风格因子；比较近 1 日、5 日及 20 日相对表现。">
          <div className="space-y-4">{stylePairs.map(pair=><div key={pair.label} className="rounded-xl border border-[#263249] bg-[#0b1321] p-3"><p className="mb-3 text-xs font-semibold text-slate-300">{pair.label}</p><div className="grid grid-cols-2 gap-3">{[pair.a,pair.b].map((x,i)=><div key={i}><p className="text-[10px] text-slate-500">{i===0?pair.left:pair.right}</p><p className={"mt-1 text-lg font-semibold "+tone(x?.change)}>{fmt(x?.change)}</p><p className="mt-1 text-[10px] text-slate-500">5D {fmt(x?.change5d)} · 20D {fmt(x?.change20d)}</p><p className="text-[9px] text-slate-600">{x?.name ?? "数据暂缺"}</p></div>)}</div></div>)}</div>
          <div className="mt-4 grid grid-cols-2 gap-2">{styles.map((x,i)=><div key={x.code||x.symbol||i} className="flex justify-between gap-2 rounded-lg bg-[#0b1321] px-3 py-2 text-[10px]"><span className="text-slate-400">{x.name}</span><span className={"font-mono "+tone(x.change)}>{fmt(x.change)}</span></div>)}</div>
        </Panel>
        <Panel title="北向资金动向与趋势" sub="注意：沪深港通自 2024-08-19 起不再披露实时买入/卖出金额及净买入额；这里仅显示可获得的成交统计，不把成交总额误写为净流入。">
          {data?.northbound ? <><div className="grid grid-cols-2 gap-3"><Metric label="北向成交总额" value={data.northbound.total.toFixed(2)+" 亿"} detail={"数据日期 "+(data.northbound.date||"未提供")}/><Metric label="较前一交易日" value={money(data.northbound.delta)} detail={fmt(data.northbound.deltaPct)}/><Metric label="沪股通成交额" value={money(data.northbound.sh)}/><Metric label="深股通成交额" value={money(data.northbound.sz)}/></div><div className="mt-4 rounded-xl border border-[#263249] bg-[#0b1321] p-3"><div className="flex justify-between text-[10px] text-slate-400"><span>5 日均值</span><b className="font-mono text-slate-200">{money(data.northbound.avg5)}</b></div><div className="mt-2 flex justify-between text-[10px] text-slate-400"><span>20 日均值</span><b className="font-mono text-slate-200">{money(data.northbound.avg20)}</b></div><p className="mt-3 text-[10px] leading-5 text-amber-300">{data.northbound.note}</p></div></> : <div className="rounded-xl border border-dashed border-[#34415a] p-8 text-center text-xs leading-6 text-slate-500">当前来源未能提供可验证的北向成交统计。<br/>不展示虚构的实时净买入数据。</div>}
        </Panel>
      </section>
      <Panel title="行业配置研判 · 3 条观察线索" sub="规则化观察框架，不构成个性化投资建议；需要结合估值、盈利、风险预算和连续多日数据复核。">
        <div className="grid gap-3 lg:grid-cols-3">{insight.map((x,i)=><div key={x.title} className="rounded-xl border border-[#28364d] bg-[#0b1321] p-4"><div className="flex items-center justify-between"><span className="text-[10px] font-semibold tracking-widest text-cyan-400">0{i+1} / {x.tag}</span><span className="h-1.5 w-1.5 rounded-full bg-cyan-400"/></div><h3 className="mt-3 text-sm font-semibold text-slate-100">{x.title}</h3><p className="mt-2 text-xs leading-6 text-slate-400">{x.text}</p></div>)}</div>
      </Panel>
      <footer className="space-y-2 border-t border-[#263249] pt-4 text-[10px] leading-5 text-slate-600"><p>数据来源：{data?.sources.cn ?? "东方财富公开行情接口"}；{data?.sources.us ?? "Yahoo Finance Chart API"}；北向资金来源：{data?.sources.northbound ?? "成交统计第三方汇总（仅作参考）"}。</p><p>数据口径：A 股盘中报价可能延迟；非交易时段显示最近一个可用交易日。行业主力资金属于数据供应商估算口径。美股板块采用行业 ETF 作为代理指标，非全部上市公司加权行业指数。</p><p>北向资金制度说明：2024 年 8 月 19 日起，沪深港通交易信息披露机制调整，实时买入/卖出金额和净买入额不再披露。请勿将成交总额解读为净流入。行情服务异常时留空，不以静态演示数据冒充实时数据。</p></footer>
    </div>
  </main>;
}
