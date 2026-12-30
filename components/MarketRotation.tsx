"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";

type Quote = {
  code?: string;
  symbol?: string;
  name: string;
  style?: string;
  price: number | null;
  change: number | null;
  turnover?: number | null;
  netFlow?: number | null;
  netRatio?: number | null;
  advancing?: number | null;
  declining?: number | null;
  time?: string | null;
  asOf?: string | null;
  change5d?: number | null;
  change20d?: number | null;
  currency?: string | null;
  marketState?: string | null;
  source?: string;
  error?: string;
};
type Breadth = { up: number; down: number; flat: number; returned: number; total: number; complete: boolean } | null;
type Northbound = {
  date: string | null;
  total: number;
  sh: number | null;
  sz: number | null;
  delta: number | null;
  deltaPct: number | null;
  avg5: number | null;
  avg20: number | null;
  history?: { date: string; total: number; sh: number | null; sz: number | null }[];
  source: string;
  note: string;
} | null;
type Payload = {
  requestedAt: string;
  cnMarketDate: string;
  usMarketDate: string | null;
  cnQuoteTime: string | null;
  usQuoteTime: string | null;
  cnRealtime: boolean;
  usRealtime: boolean;
  cnIndices: Quote[];
  cnTurnover: number | null;
  cnBreadth: Breadth;
  cnIndustryBreadth: { up: number; down: number; total: number };
  industries: Quote[];
  industryTotal: number;
  flows: { inflow: Quote[]; outflow: Quote[] };
  usIndices: Quote[];
  usSectors: Quote[];
  cnStyle: Quote[];
  usStyle: Quote[];
  northbound: Northbound;
  sources: { cn: string; us: string; northbound: string };
  status: { cnIndices: boolean; industries: boolean; flows: boolean; us: boolean; northbound: boolean };
  warnings: { industry: string | null; breadth: string | null; northbound: string | null };
};

type Market = "CN" | "US";
type SortMode = "change" | "flow" | "name";

const percent = (value: number | null | undefined, digits = 2) => {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return (value > 0 ? "+" : "") + value.toFixed(digits) + "%";
};
const amount = (value: number | null | undefined, digits = 2) => {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return (value > 0 ? "+" : "") + value.toFixed(digits) + " 亿";
};
const compact = (value: number | null | undefined) => {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("zh-CN", { notation: "compact", maximumFractionDigits: 2 }).format(value);
};
const signedTone = (value: number | null | undefined) =>
  value === null || value === undefined ? "text-slate-500" : value >= 0 ? "text-rose-400" : "text-emerald-400";
const positiveColor = (value: number | null | undefined) =>
  value === null || value === undefined ? "#64748b" : value >= 0 ? "#fb6472" : "#20c997";
const dateTime = (value?: string | null, timeZone?: string) => {
  if (!value) return "时间未提供";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false, ...(timeZone ? { timeZone } : {}) }).format(date);
};


function marketClock(timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date());
  const value = (type: string) => parts.find(part => part.type === type)?.value ?? "";
  return { weekday: value("weekday"), hour: Number(value("hour")), minute: Number(value("minute")) };
}
function isCnMarketOpenNow() {
  const { weekday, hour, minute } = marketClock("Asia/Shanghai");
  const day = ["Mon", "Tue", "Wed", "Thu", "Fri"].includes(weekday);
  const time = hour * 60 + minute;
  return day && ((time >= 570 && time < 690) || (time >= 780 && time < 900));
}
function isUsMarketOpenNow() {
  const { weekday, hour, minute } = marketClock("America/New_York");
  const day = ["Mon", "Tue", "Wed", "Thu", "Fri"].includes(weekday);
  const time = hour * 60 + minute;
  return day && time >= 570 && time < 960;
}

function Panel({ title, eyebrow, subtitle, action, children, className = "" }: {
  title: string;
  eyebrow?: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={"min-w-0 rounded-2xl border border-[#24334b] bg-[#101a2a] shadow-[0_14px_40px_rgba(0,0,0,.18)] " + className}>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#202d42] px-4 py-4 sm:px-5">
        <div className="min-w-0">
          {eyebrow && <p className="mb-1 text-[9px] font-bold tracking-[.2em] text-cyan-500">{eyebrow}</p>}
          <h2 className="text-sm font-semibold tracking-wide text-slate-100">{title}</h2>
          {subtitle && <p className="mt-1 max-w-3xl text-[10px] leading-5 text-slate-500">{subtitle}</p>}
        </div>
        {action}
      </div>
      <div className="p-4 sm:p-5">{children}</div>
    </section>
  );
}

function MetricCard({ label, value, change, detail, accent = "cyan" }: {
  label: string;
  value: string;
  change?: number | null;
  detail?: string;
  accent?: "cyan" | "rose" | "emerald" | "slate";
}) {
  const accentClass = accent === "rose" ? "bg-rose-400" : accent === "emerald" ? "bg-emerald-400" : accent === "slate" ? "bg-slate-500" : "bg-cyan-400";
  return (
    <div className="relative min-w-0 overflow-hidden rounded-xl border border-[#293850] bg-[#0b1422] p-3.5">
      <span className={"absolute inset-y-3 left-0 w-[2px] rounded-r " + accentClass} />
      <p className="truncate pl-1 text-[10px] text-slate-500">{label}</p>
      <p className="mt-2 truncate pl-1 font-mono text-[21px] font-semibold tracking-tight text-slate-100 sm:text-2xl">{value}</p>
      {change !== undefined && <p className={"mt-1 pl-1 text-xs font-semibold " + signedTone(change)}>{percent(change)}</p>}
      {detail && <p className="mt-1 truncate pl-1 text-[9px] text-slate-600">{detail}</p>}
    </div>
  );
}

function StatusPill({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <span className={"inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[9px] " + (ok ? "border-emerald-500/20 bg-emerald-500/[.07] text-emerald-300" : "border-amber-500/20 bg-amber-500/[.07] text-amber-300")}>
      <span className={"h-1.5 w-1.5 rounded-full " + (ok ? "bg-emerald-400" : "bg-amber-400")} />
      {children}
    </span>
  );
}

function IndexCard({ quote, market }: { quote: Quote; market: Market }) {
  return (
    <div className="min-w-0 rounded-xl border border-[#293850] bg-gradient-to-br from-[#111f32] to-[#0b1422] p-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[11px] font-medium text-slate-400">{quote.name}</span>
        <span className="shrink-0 text-[9px] text-slate-600">{market === "CN" ? quote.code : quote.symbol}</span>
      </div>
      <div className="mt-3 flex flex-wrap items-end justify-between gap-2">
        <span className="font-mono text-xl font-semibold tracking-tight text-slate-100 sm:text-2xl">
          {quote.price === null ? "—" : quote.price.toLocaleString("zh-CN", { maximumFractionDigits: 2 })}
        </span>
        <span className={"rounded-md px-2 py-1 font-mono text-xs font-semibold " + (quote.change === null ? "bg-slate-700/30 text-slate-500" : quote.change >= 0 ? "bg-rose-500/10 text-rose-400" : "bg-emerald-500/10 text-emerald-400")}>
          {percent(quote.change)}
        </span>
      </div>
      <p className="mt-2 text-[9px] text-slate-600">行情时间 {dateTime(quote.time ?? quote.asOf, market === "CN" ? "Asia/Shanghai" : "America/New_York")}</p>
    </div>
  );
}

function HeatTile({ quote, selected, onClick }: { quote: Quote; selected: boolean; onClick: () => void }) {
  const value = quote.change;
  const alpha = value === null ? 0.07 : Math.min(0.38, 0.09 + Math.abs(value) * 0.065);
  const color = value === null ? "100,116,139" : value >= 0 ? "244,63,94" : "16,185,129";
  const style: CSSProperties = {
    backgroundColor: "rgba(" + color + "," + alpha + ")",
    borderColor: selected ? "#67e8f9" : value === null ? "rgba(100,116,139,.2)" : "rgba(" + color + ",.28)",
    boxShadow: selected ? "0 0 0 1px rgba(103,232,249,.25), 0 0 24px rgba(34,211,238,.08)" : "none",
  };
  return (
    <button type="button" onClick={onClick} aria-pressed={selected} style={style}
      className="group min-h-[98px] min-w-0 rounded-xl border p-3 text-left transition duration-200 hover:-translate-y-0.5 hover:brightness-110 focus:outline-none focus:ring-2 focus:ring-cyan-400/50">
      <div className="flex items-start justify-between gap-1">
        <span className="truncate text-[11px] font-semibold text-slate-100">{quote.name}</span>
        <span className="shrink-0 text-[8px] text-slate-500">{quote.code || quote.symbol || ""}</span>
      </div>
      <div className={"mt-3 font-mono text-lg font-semibold tracking-tight " + signedTone(value)}>{percent(value)}</div>
      <div className="mt-1 flex items-center justify-between gap-1 text-[9px] text-slate-500">
        <span>{quote.netFlow === null || quote.netFlow === undefined ? "资金数据 —" : "净流 " + amount(quote.netFlow, 1)}</span>
        <span className="opacity-0 transition group-hover:opacity-100">查看 ↗</span>
      </div>
    </button>
  );
}

function FlowDiverging({ inflow, outflow }: { inflow: Quote[]; outflow: Quote[] }) {
  const rows = useMemo(() => [...inflow, ...outflow]
    .filter(item => item.netFlow !== null && item.netFlow !== undefined)
    .sort((a, b) => Math.abs(b.netFlow ?? 0) - Math.abs(a.netFlow ?? 0))
    .slice(0, 12), [inflow, outflow]);
  const max = Math.max(1, ...rows.map(item => Math.abs(item.netFlow ?? 0)));
  if (!rows.length) return <div className="rounded-xl border border-dashed border-[#34435a] p-8 text-center text-xs text-slate-500">资金流向数据暂不可用，接口恢复后自动填充。</div>;
  return (
    <div>
      <div className="mb-3 grid grid-cols-[1fr_90px_1fr] items-center gap-2 text-[9px] text-slate-500">
        <span className="text-right text-emerald-400">净流出 ←</span>
        <span className="text-center">行业</span>
        <span className="text-rose-400">→ 净流入</span>
      </div>
      <div className="space-y-3">
        {rows.map((item, index) => {
          const flow = item.netFlow ?? 0;
          const width = Math.max(2, Math.abs(flow) / max * 100);
          const negative = flow < 0;
          return (
            <div key={item.code || item.name} className="grid grid-cols-[minmax(0,1fr)_90px_minmax(0,1fr)] items-center gap-2">
              <div className="flex min-w-0 items-center justify-end gap-2">
                {negative && <span className="shrink-0 font-mono text-[10px] tabular-nums text-emerald-400">{amount(flow, 1)}</span>}
                <div className="flex h-2 min-w-0 flex-1 justify-end overflow-hidden rounded-full bg-[#202c3e]">
                  {negative && <div className="h-full rounded-full bg-emerald-400/90" style={{ width: width + "%" }} />}
                </div>
              </div>
              <div className="truncate text-center text-[10px] font-medium text-slate-300" title={item.name}>{item.name}</div>
              <div className="flex min-w-0 items-center gap-2">
                <div className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-[#202c3e]">
                  {!negative && <div className="h-full rounded-full bg-rose-400/90" style={{ width: width + "%" }} />}
                </div>
                {!negative && <span className="shrink-0 font-mono text-[10px] tabular-nums text-rose-400">{amount(flow, 1)}</span>}
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#202d42] pt-3 text-[9px] text-slate-600">
        <span>数据单位：亿元</span><span>按净流入 / 净流出绝对值排序 · 前 12</span>
      </div>
    </div>
  );
}

function StyleCard({ title, left, right, leftLabel, rightLabel }: {
  title: string;
  left?: Quote;
  right?: Quote;
  leftLabel: string;
  rightLabel: string;
}) {
  const a = left?.change ?? null;
  const b = right?.change ?? null;
  const spread = a !== null && b !== null ? a - b : null;
  const winner = spread === null ? null : spread >= 0 ? leftLabel : rightLabel;
  return (
    <div className="rounded-xl border border-[#293850] bg-[#0b1422] p-3.5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-200">{title}</span>
        <span className="text-[9px] text-slate-500">日涨跌幅对比</span>
      </div>
      <div className="grid grid-cols-2 gap-3">
        {[{ quote: left, label: leftLabel }, { quote: right, label: rightLabel }].map((item, index) => (
          <div key={item.label} className={index === 1 ? "border-l border-[#26354c] pl-3" : ""}>
            <p className="truncate text-[10px] text-slate-500">{item.label}</p>
            <p className={"mt-1 font-mono text-xl font-semibold " + signedTone(item.quote?.change)}>{percent(item.quote?.change)}</p>
            <p className="mt-1 text-[9px] text-slate-500">5日 {percent(item.quote?.change5d)} · 20日 {percent(item.quote?.change20d)}</p>
            <p className="mt-1 truncate text-[9px] text-slate-600">{item.quote?.name ?? "数据暂缺"}</p>
          </div>
        ))}
      </div>
      <div className="mt-3 flex items-center justify-between border-t border-[#202d42] pt-2 text-[10px]">
        <span className="text-slate-500">相对强弱差</span>
        <span className={"font-mono font-semibold " + signedTone(spread)}>{spread === null ? "—" : (spread > 0 ? "+" : "") + spread.toFixed(2) + " pct"}</span>
      </div>
      {winner && <p className="mt-1 text-[9px] text-slate-600">当前相对占优：<span className="text-cyan-300">{winner}</span></p>}
    </div>
  );
}

function NorthboundChart({ history }: { history: NonNullable<Northbound>["history"] }) {
  const values = (history ?? []).slice(0, 14).reverse();
  if (values.length < 2) return <div className="flex h-28 items-center justify-center text-[10px] text-slate-600">历史序列不足，暂不绘制趋势线</div>;
  const numbers = values.map(item => item.total);
  const min = Math.min(...numbers);
  const max = Math.max(...numbers);
  const span = Math.max(1, max - min);
  const points = numbers.map((value, index) => {
    const x = 8 + index * (284 / Math.max(1, numbers.length - 1));
    const y = 82 - ((value - min) / span) * 62;
    return x + "," + y;
  }).join(" ");
  const last = numbers[numbers.length - 1];
  const first = numbers[0];
  const trend = last - first;
  return (
    <div>
      <svg viewBox="0 0 300 100" className="h-28 w-full overflow-visible" role="img" aria-label="北向资金成交总额历史趋势">
        <defs><linearGradient id="northboundFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#22d3ee" stopOpacity=".22"/><stop offset="100%" stopColor="#22d3ee" stopOpacity="0"/></linearGradient></defs>
        <path d={"M " + points.replace(/ /g, " L ") + " L 292,90 L 8,90 Z"} fill="url(#northboundFill)"/>
        <polyline points={points} fill="none" stroke="#22d3ee" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/>
        {numbers.map((value, index) => {
          const x = 8 + index * (284 / Math.max(1, numbers.length - 1));
          const y = 82 - ((value - min) / span) * 62;
          return <circle key={index} cx={x} cy={y} r={index === numbers.length - 1 ? 3.2 : 1.8} fill={index === numbers.length - 1 ? "#67e8f9" : "#64748b"}/>;
        })}
        <text x="8" y="99" fill="#64748b" fontSize="7">{values[0]?.date?.slice(5) ?? ""}</text>
        <text x="292" y="99" fill="#64748b" fontSize="7" textAnchor="end">{values.at(-1)?.date?.slice(5) ?? ""}</text>
      </svg>
      <div className="flex items-center justify-between text-[9px] text-slate-500">
        <span>近 {values.length} 个交易日</span>
        <span className={signedTone(trend)}>{trend > 0 ? "较区间起点增加 " : trend < 0 ? "较区间起点减少 " : "区间持平 "}{Math.abs(trend).toFixed(2)} 亿</span>
      </div>
    </div>
  );
}

function InsightCard({ number, label, title, body, evidence, tone = "cyan" }: {
  number: string;
  label: string;
  title: string;
  body: string;
  evidence: string;
  tone?: "cyan" | "rose" | "emerald";
}) {
  const color = tone === "rose" ? "text-rose-300" : tone === "emerald" ? "text-emerald-300" : "text-cyan-300";
  return (
    <article className="rounded-xl border border-[#293850] bg-gradient-to-br from-[#111f32] to-[#0b1422] p-4">
      <div className="flex items-center justify-between gap-2">
        <span className={"text-[9px] font-bold tracking-[.16em] " + color}>{number} / {label}</span>
        <span className="h-1.5 w-1.5 rounded-full bg-current opacity-70"/>
      </div>
      <h3 className="mt-3 text-sm font-semibold leading-6 text-slate-100">{title}</h3>
      <p className="mt-2 text-[11px] leading-6 text-slate-400">{body}</p>
      <p className="mt-3 border-t border-[#293850] pt-2 text-[9px] leading-5 text-slate-600">{evidence}</p>
    </article>
  );
}

export default function MarketRotation() {
  const [data, setData] = useState<Payload | null>(null);
  const [market, setMarket] = useState<Market>("CN");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [selectedIndustry, setSelectedIndustry] = useState<string | null>(null);
  const [sortMode, setSortMode] = useState<SortMode>("change");
  const [search, setSearch] = useState("");
  const [autoRefresh, setAutoRefresh] = useState(true);
  const inFlight = useRef(false);

  const load = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setLoading(true);
    try {
      const response = await fetch("/api/finance/rotation", { cache: "no-store" });
      if (!response.ok) throw new Error("行情服务返回异常（HTTP " + response.status + "）");
      const payload = await response.json() as Payload;
      setData(payload);
      setUpdatedAt(new Date().toISOString());
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "行情数据加载失败");
    } finally {
      setLoading(false);
      inFlight.current = false;
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!autoRefresh) return;
    let timer: number | undefined;
    let stopped = false;
    const schedule = () => {
      const marketOpen = market === "CN" ? isCnMarketOpenNow() : isUsMarketOpenNow();
      const delay = marketOpen ? (market === "CN" ? 15000 : 30000) : 180000;
      timer = window.setTimeout(async () => {
        if (stopped) return;
        if (market === "CN" ? isCnMarketOpenNow() : isUsMarketOpenNow()) await load();
        schedule();
      }, delay);
    };
    schedule();
    return () => {
      stopped = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [autoRefresh, load, market]);

  const indices = market === "CN" ? data?.cnIndices ?? [] : data?.usIndices ?? [];
  const sectors = market === "CN" ? data?.industries ?? [] : data?.usSectors ?? [];
  const styles = market === "CN" ? data?.cnStyle ?? [] : data?.usStyle ?? [];
  const validSectors = sectors.filter(item => item.change !== null);
  const sortedSectors = useMemo(() => {
    const query = search.trim().toLowerCase();
    const filtered = sectors.filter(item => !query || item.name.toLowerCase().includes(query) || (item.code ?? item.symbol ?? "").toLowerCase().includes(query));
    return [...filtered].sort((a, b) => {
      if (sortMode === "name") return a.name.localeCompare(b.name, "zh-CN");
      if (sortMode === "flow") return Math.abs(b.netFlow ?? 0) - Math.abs(a.netFlow ?? 0);
      return (b.change ?? -Infinity) - (a.change ?? -Infinity);
    });
  }, [sectors, search, sortMode]);
  const selected = market === "CN"
    ? sectors.find(item => item.code === selectedIndustry || item.name === selectedIndustry)
    : sectors.find(item => item.symbol === selectedIndustry || item.name === selectedIndustry);

  const leaders = useMemo(() => [...validSectors].sort((a, b) => (b.change ?? -Infinity) - (a.change ?? -Infinity)).slice(0, 3), [validSectors]);
  const laggards = useMemo(() => [...validSectors].sort((a, b) => (a.change ?? Infinity) - (b.change ?? Infinity)).slice(0, 3), [validSectors]);

  const stylePairs = market === "CN"
    ? [
        { title: "大盘 ↔ 小盘", left: styles.find(item => item.style === "大盘宽基"), right: styles.find(item => item.style === "小盘宽基"), leftLabel: "大盘宽基", rightLabel: "小盘宽基" },
        { title: "红利 ↔ 科技成长", left: styles.find(item => item.style === "高股息"), right: styles.find(item => item.style === "科技成长"), leftLabel: "高股息", rightLabel: "科技成长" },
        { title: "权重 ↔ 中盘", left: styles.find(item => item.style === "大盘权重"), right: styles.find(item => item.style === "中盘宽基"), leftLabel: "大盘权重", rightLabel: "中盘宽基" },
      ]
    : [
        { title: "价值 ↔ 成长", left: styles.find(item => item.symbol === "IWD"), right: styles.find(item => item.symbol === "IWF"), leftLabel: "价值", rightLabel: "成长" },
        { title: "大盘 ↔ 小盘", left: styles.find(item => item.symbol === "SPY"), right: styles.find(item => item.symbol === "IWM"), leftLabel: "大盘", rightLabel: "小盘" },
      ];

  const strongestFlow = data?.flows.inflow?.[0];
  const flowLeaderQuote = strongestFlow ? sectors.find(item => item.name === strongestFlow.name) : undefined;
  const mainLeader = leaders[0];
  const breadthTotal = (data?.cnBreadth?.up ?? 0) + (data?.cnBreadth?.down ?? 0) + (data?.cnBreadth?.flat ?? 0);
  const breadthUpPct = breadthTotal > 0 ? (data!.cnBreadth!.up / breadthTotal) * 100 : 0;
  const hasConfluence = market === "CN" && mainLeader && strongestFlow
    && mainLeader.name === strongestFlow.name
    && (mainLeader.change ?? 0) > 0
    && (strongestFlow.netFlow ?? 0) > 0;

  const insightCards = market === "CN" ? [
    {
      number: "01", label: "趋势主线", tone: "rose" as const,
      title: mainLeader ? (hasConfluence ? mainLeader.name + "：价格与资金形成共振" : mainLeader.name + " 暂居行业涨幅前列") : "行业涨幅数据尚未就绪",
      body: mainLeader
        ? "当日涨幅 " + percent(mainLeader.change) + "。观察其上涨是否伴随行业成交额放大、上涨家数扩散，以及龙头个股同步走强；单日领涨不等于趋势确立。"
        : "等待行业行情恢复后再识别相对强势方向，不使用历史或模拟数值替代当日数据。",
      evidence: "依据：东方财富行业板块当日涨跌幅" + (mainLeader ? " · " + mainLeader.name + " " + percent(mainLeader.change) : ""),
    },
    {
      number: "02", label: "资金验证", tone: "emerald" as const,
      title: strongestFlow ? strongestFlow.name + " 净流入居前" : "行业资金数据暂不可用",
      body: strongestFlow
        ? "供应商估算主力净流入 " + amount(strongestFlow.netFlow) + "。需要进一步核对连续 3–5 个交易日资金方向、行业成交额占比和价格表现，避免把单日大额流入等同于持续配置。"
        : "当前未取得可验证的行业资金流向数据，暂不据此判断资金主线。",
      evidence: "依据：东方财富行业板块主力资金估算 · 单位亿元",
    },
    {
      number: "03", label: "风格平衡", tone: "cyan" as const,
      title: stylePairs[0]?.left && stylePairs[0]?.right
        ? ((stylePairs[0].left.change ?? 0) >= (stylePairs[0].right.change ?? 0) ? "大盘风格相对占优" : "小盘风格相对占优")
        : "风格比较数据不完整",
      body: stylePairs[0]?.left && stylePairs[0]?.right
        ? "大盘代理 " + percent(stylePairs[0].left.change) + "，小盘代理 " + percent(stylePairs[0].right.change) + "。建议结合 5 日与 20 日相对收益观察风格延续性，避免因单日波动频繁切换。"
        : "风格ETF日K数据尚不完整，暂不输出方向性结论。",
      evidence: "依据：大盘 / 小盘 ETF 日涨跌幅及 5D、20D 相对表现",
    },
  ] : [
    {
      number: "01", label: "板块强度", tone: "rose" as const,
      title: leaders[0] ? leaders[0].name + " 领跑美股行业ETF" : "行业ETF行情尚未就绪",
      body: leaders[0] ? "当日涨幅 " + percent(leaders[0].change) + "。这是行业ETF价格表现，不代表板块资金净流入；可与相对大盘收益及成交量进一步验证。" : "等待美股行业ETF行情恢复后再识别强势板块。",
      evidence: "依据：美股行业ETF日涨跌幅 · Yahoo Finance",
    },
    {
      number: "02", label: "相对弱势", tone: "emerald" as const,
      title: laggards[0] ? laggards[0].name + " 相对表现靠后" : "弱势板块数据不足",
      body: laggards[0] ? "当日涨跌幅 " + percent(laggards[0].change) + "。关注是否连续多个交易日落后于标普500，避免仅凭单日回撤判断行业景气度反转。" : "当前无足够行业ETF报价可供比较。",
      evidence: "依据：美股行业ETF日涨跌幅 · Yahoo Finance",
    },
    {
      number: "03", label: "风格平衡", tone: "cyan" as const,
      title: "对比价值成长与大小盘风格",
      body: stylePairs[0]?.left && stylePairs[0]?.right ? "价值 " + percent(stylePairs[0].left.change) + "，成长 " + percent(stylePairs[0].right.change) + "；大盘与小盘的相对强弱需结合 5 日、20 日周期观察。" : "风格ETF数据暂缺，暂不作方向性判断。",
      evidence: "依据：IWD / IWF / SPY / IWM ETF日线表现",
    },
  ];

  const marketDate = market === "CN" ? data?.cnMarketDate : data?.usMarketDate;
  const quoteTime = market === "CN" ? data?.cnQuoteTime : data?.usQuoteTime;
  const realtime = market === "CN" ? data?.cnRealtime : data?.usRealtime;
  const marketOpenNow = market === "CN" ? isCnMarketOpenNow() : isUsMarketOpenNow();
  const quoteSourcesReady = market === "CN"
    ? Boolean(data?.status.cnIndices && data?.status.industries)
    : Boolean(data?.status.us);
  const freshnessLabel = !quoteSourcesReady ? "行情源暂不可用" : realtime ? "当日实时行情" : marketOpenNow ? "交易时段数据滞后" : "最近交易日行情";

  return (
    <main className="market-terminal min-h-screen bg-[#080e18] text-slate-100">
      <div className="mx-auto max-w-[1680px] space-y-5 px-3 py-4 sm:px-5 sm:py-6 xl:px-7">
        <header className="relative overflow-hidden rounded-2xl border border-[#26364e] bg-[radial-gradient(ellipse_at_top_right,_rgba(14,116,144,.20),_transparent_42%),linear-gradient(115deg,#142239,#0d1727_65%,#101b2d)] p-4 sm:p-6">
          <div className="pointer-events-none absolute -right-12 -top-20 h-56 w-56 rounded-full border border-cyan-400/10" />
          <div className="pointer-events-none absolute -right-2 -top-10 h-36 w-36 rounded-full border border-cyan-400/10" />
          <div className="relative flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-2 text-[9px] font-bold tracking-[.24em] text-cyan-300"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-cyan-400"/> WEIS MARKET INTELLIGENCE</span>
                <span className="rounded border border-cyan-400/20 bg-cyan-400/[.07] px-2 py-0.5 text-[8px] tracking-wider text-cyan-200">MARKET MONITOR</span>
              </div>
              <h1 className="mt-3 text-2xl font-semibold tracking-tight text-white sm:text-3xl">行业轮动 <span className="text-cyan-400">/</span> 资金流向</h1>
              <p className="mt-2 max-w-2xl text-[11px] leading-6 text-slate-400">跨市场行业强弱、资金偏好与风格切换监控。以可核验行情为基础，缺失数据明确留空。</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex rounded-xl border border-[#34445e] bg-[#091321]/80 p-1">
                <button type="button" onClick={() => { setMarket("CN"); setSelectedIndustry(null); }} aria-pressed={market === "CN"}
                  className={"rounded-lg px-4 py-2.5 text-xs font-semibold transition " + (market === "CN" ? "bg-cyan-400 text-[#07111d] shadow-lg shadow-cyan-950/30" : "text-slate-400 hover:text-white")}>A 股市场</button>
                <button type="button" onClick={() => { setMarket("US"); setSelectedIndustry(null); }} aria-pressed={market === "US"}
                  className={"rounded-lg px-4 py-2.5 text-xs font-semibold transition " + (market === "US" ? "bg-cyan-400 text-[#07111d] shadow-lg shadow-cyan-950/30" : "text-slate-400 hover:text-white")}>美股市场</button>
              </div>
              <button type="button" onClick={() => void load()} disabled={loading}
                className="inline-flex items-center gap-2 rounded-xl border border-[#40516a] bg-white/[.04] px-3.5 py-2.5 text-xs font-medium text-slate-200 transition hover:bg-white/[.09] disabled:cursor-wait disabled:opacity-60">
                <span className={loading ? "animate-spin" : ""}>↻</span>{loading ? "同步中" : "刷新行情"}
              </button>
            </div>
          </div>
          <div className="relative mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-white/[.08] pt-3 text-[9px] text-slate-500">
            <span>行情日期 <b className="ml-1 font-mono text-slate-300">{marketDate ?? "等待数据"}</b></span>
            <span>行情时间 <b className="ml-1 font-mono text-slate-300">{quoteTime ? dateTime(quoteTime, market === "CN" ? "Asia/Shanghai" : "America/New_York") : "—"}</b></span>
            <span>页面拉取 <b className="ml-1 font-mono text-slate-300">{updatedAt ? dateTime(updatedAt) : "—"}</b></span>
            <span>自动刷新 <button type="button" onClick={() => setAutoRefresh(value => !value)} className={"ml-1 rounded px-1.5 py-0.5 " + (autoRefresh ? "bg-emerald-500/10 text-emerald-300" : "bg-slate-700/40 text-slate-400")}>{autoRefresh ? (marketOpenNow ? (market === "CN" ? "开启 · 15秒" : "开启 · 30秒") : "开启 · 3分钟") : "已暂停"}</button></span>
            <span className="ml-auto"><StatusPill ok={quoteSourcesReady && (!marketOpenNow || Boolean(realtime))}>{freshnessLabel}</StatusPill></span>
          </div>
        </header>

        {error && <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/20 bg-amber-500/[.07] px-4 py-3 text-[11px] text-amber-200"><span>本次更新失败：{error}。{data ? "仍展示上一次成功获取的数据。" : "暂无可展示的实时数据。"}</span>{data && <span className="text-[9px] text-amber-300/70">数据可能已过时</span>}</div>}
        {marketOpenNow && data && !realtime && <div className="rounded-xl border border-amber-500/25 bg-amber-500/[.07] px-4 py-3 text-[11px] leading-5 text-amber-100">当前处于{market === "CN" ? "A股" : "美股"}常规交易时段，但行情时间未达到实时更新标准。页面不会把上一交易日数据标记为实时行情；请以行情时间为准。</div>}

        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {indices.map((quote, index) => <IndexCard key={quote.code || quote.symbol || quote.name || index} quote={quote} market={market}/>)}
        </section>

        {market === "CN" ? (
          <section className="grid gap-3 sm:grid-cols-3">
            <MetricCard label="沪深两市成交额" value={data?.cnTurnover == null ? "—" : compact(data.cnTurnover) + " 亿"} detail="上证 + 深证指数成交额" accent="cyan"/>
            <MetricCard label="全市场涨跌家数" value={data?.cnBreadth ? compact(data.cnBreadth.up) + " / " + compact(data.cnBreadth.down) : "—"} detail={data?.cnBreadth ? "上涨 / 下跌 · 平盘 " + data.cnBreadth.flat + (data.cnBreadth.complete ? "" : " · 抽样返回") : "涨跌家数接口暂不可用"} accent="rose"/>
            <MetricCard label="行业板块宽度" value={data ? data.cnIndustryBreadth.up + " 涨 / " + data.cnIndustryBreadth.down + " 跌" : "—"} detail="东方财富返回的全部行业板块涨跌分布" accent="emerald"/>
          </section>
        ) : (
          <section className="grid gap-3 sm:grid-cols-3">
            <MetricCard label="行业ETF上涨" value={String(validSectors.filter(item => (item.change ?? 0) > 0).length)} detail={"可用板块 " + validSectors.length + " / " + sectors.length} accent="rose"/>
            <MetricCard label="行业ETF下跌" value={String(validSectors.filter(item => (item.change ?? 0) < 0).length)} detail="以行业ETF日涨跌幅统计" accent="emerald"/>
            <MetricCard label="当前相对领涨" value={leaders[0]?.name ?? "—"} change={leaders[0]?.change} detail="不是行业资金净流入排名" accent="cyan"/>
          </section>
        )}

        <section className="grid gap-3 lg:grid-cols-[minmax(0,1.35fr)_minmax(300px,.9fr)]">
          <div className="relative overflow-hidden rounded-2xl border border-cyan-500/20 bg-[radial-gradient(ellipse_at_top_right,_rgba(34,211,238,.12),_transparent_45%),linear-gradient(120deg,#102137,#0c1727)] p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[9px] font-bold tracking-[.2em] text-cyan-300">{market === "CN" ? "TODAY'S CAPITAL THEME" : "TODAY'S SECTOR THEME"}</p>
              <span className="rounded-full border border-cyan-400/20 bg-cyan-400/[.06] px-2 py-1 text-[9px] text-cyan-200">{market === "CN" ? (hasConfluence ? "价量资金共振" : "资金主线观察") : "行业ETF相对强度"}</span>
            </div>
            <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[10px] text-slate-500">{market === "CN" ? "当日净流入领先行业" : "当日涨幅领先板块"}</p>
                <h2 className="mt-1 truncate text-2xl font-semibold tracking-tight text-white sm:text-3xl">{market === "CN" ? (strongestFlow?.name ?? "资金数据暂缺") : (leaders[0]?.name ?? "行业行情暂缺")}</h2>
                <p className="mt-2 text-[11px] text-slate-400">{market === "CN"
                  ? (strongestFlow ? ("主力资金估算净流入 " + amount(strongestFlow.netFlow) + (flowLeaderQuote?.change == null ? "" : " · 行业涨跌 " + percent(flowLeaderQuote.change))) : "当前未取得可用的行业净流入数据")
                  : (leaders[0] ? ("行业ETF当日涨跌 " + percent(leaders[0].change) + " · 价格表现不代表资金净流入") : "当前未取得可用的美股行业ETF行情")}</p>
              </div>
              <div className="rounded-xl border border-white/[.08] bg-black/20 px-4 py-3 text-right">
                <p className="text-[9px] text-slate-500">{market === "CN" ? "净流入金额" : "当日涨幅"}</p>
                <p className={"mt-1 font-mono text-xl font-semibold " + (market === "CN" ? signedTone(strongestFlow?.netFlow) : signedTone(leaders[0]?.change))}>{market === "CN" ? amount(strongestFlow?.netFlow) : percent(leaders[0]?.change)}</p>
              </div>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2 border-t border-white/[.08] pt-3 sm:grid-cols-3">
              <div><p className="text-[9px] text-slate-500">{market === "CN" ? "最大净流出" : "当日领跌行业"}</p><p className="mt-1 truncate text-xs font-semibold text-emerald-300">{market === "CN" ? (data?.flows.outflow[0]?.name ?? "—") : (laggards[0]?.name ?? "—")}</p></div>
              <div><p className="text-[9px] text-slate-500">{market === "CN" ? "行业涨跌共振" : "上涨行业数量"}</p><p className="mt-1 text-xs font-semibold text-slate-200">{market === "CN" ? (hasConfluence ? "已形成" : "待确认") : String(validSectors.filter(item => (item.change ?? 0) > 0).length)}</p></div>
              <div className="col-span-2 sm:col-span-1"><p className="text-[9px] text-slate-500">行情日期</p><p className="mt-1 font-mono text-xs text-slate-200">{marketDate ?? "—"}</p></div>
            </div>
          </div>
          <div className="rounded-2xl border border-[#24334b] bg-[#101a2a] p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2"><div><p className="text-[9px] font-bold tracking-[.2em] text-cyan-500">MARKET BREADTH</p><h2 className="mt-1 text-sm font-semibold text-slate-100">{market === "CN" ? "全市场涨跌分布" : "美股行业上涨 / 下跌分布"}</h2></div><span className="text-[9px] text-slate-600">{market === "CN" ? (data?.cnBreadth?.complete ? "全量返回" : "接口返回口径") : "行业ETF样本"}</span></div>
            {market === "CN" ? (
              data?.cnBreadth ? <>
                <div className="mt-5 flex items-end justify-between gap-3"><div><p className="text-[9px] text-slate-500">上涨家数</p><p className="mt-1 font-mono text-2xl font-semibold text-rose-400">{compact(data.cnBreadth.up)}</p></div><div className="text-right"><p className="text-[9px] text-slate-500">下跌家数</p><p className="mt-1 font-mono text-2xl font-semibold text-emerald-400">{compact(data.cnBreadth.down)}</p></div></div>
                <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-[#26354a]"><div className="h-full bg-rose-400" style={{width: breadthUpPct + "%"}}/><div className="h-full bg-emerald-400" style={{width: (data.cnBreadth.down / Math.max(1,breadthTotal) * 100) + "%"}}/></div>
                <div className="mt-2 flex justify-between text-[9px] text-slate-500"><span>平盘 {data.cnBreadth.flat}</span><span>返回 {data.cnBreadth.returned} / {data.cnBreadth.total} 只</span></div>
              </> : <div className="mt-7 rounded-lg border border-dashed border-[#34435a] p-5 text-center text-[10px] text-slate-500">涨跌家数数据暂不可用</div>
            ) : (
              <>
                <div className="mt-5 flex items-end justify-between gap-3"><div><p className="text-[9px] text-slate-500">上涨板块</p><p className="mt-1 font-mono text-2xl font-semibold text-rose-400">{validSectors.filter(item => (item.change ?? 0) > 0).length}</p></div><div className="text-right"><p className="text-[9px] text-slate-500">下跌板块</p><p className="mt-1 font-mono text-2xl font-semibold text-emerald-400">{validSectors.filter(item => (item.change ?? 0) < 0).length}</p></div></div>
                <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-[#26354a]"><div className="h-full bg-rose-400" style={{width: (validSectors.filter(item => (item.change ?? 0) > 0).length / Math.max(1,validSectors.length) * 100) + "%"}}/><div className="h-full bg-emerald-400" style={{width: (validSectors.filter(item => (item.change ?? 0) < 0).length / Math.max(1,validSectors.length) * 100) + "%"}}/></div>
                <p className="mt-2 text-[9px] text-slate-500">按 11 个行业 ETF 的当日涨跌幅统计</p>
              </>
            )}
          </div>
        </section>

        <section className="grid gap-5 xl:grid-cols-[minmax(0,1.55fr)_minmax(360px,1fr)]">
          <Panel eyebrow="SECTOR HEATMAP" title={market === "CN" ? "全部东方财富行业板块涨跌热力图" : "美股 11 大行业板块热力图"}
            subtitle={market === "CN" ? "直接展示东方财富接口返回的行业板块，不再用申万名称做精确匹配过滤 · 涨红跌绿 · 点击查看详细数据。" : "以美股行业 ETF 作为板块代理 · 红涨绿跌 · 颜色深浅表示当日涨跌幅强度。"}
            action={<div className="flex items-center gap-1.5 text-[9px] text-slate-500"><span className="h-2 w-2 rounded-sm bg-rose-500"/>上涨<span className="ml-2 h-2 w-2 rounded-sm bg-emerald-500"/>下跌<span className="ml-2 h-2 w-2 rounded-sm bg-slate-600"/>缺失</div>}>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <div className="relative min-w-[140px] flex-1">
                <input value={search} onChange={event => setSearch(event.target.value)} placeholder="搜索行业名称 / 代码"
                  className="h-9 w-full rounded-lg border border-[#2c3b52] bg-[#091321] px-3 text-[11px] text-slate-200 outline-none placeholder:text-slate-600 focus:border-cyan-500/60"/>
              </div>
              <select value={sortMode} onChange={event => setSortMode(event.target.value as SortMode)} className="h-9 rounded-lg border border-[#2c3b52] bg-[#091321] px-2.5 text-[10px] text-slate-300 outline-none focus:border-cyan-500/60">
                <option value="change">按涨幅排序</option>{market === "CN" && <option value="flow">按资金强度</option>}<option value="name">按行业名称</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 2xl:grid-cols-4">
              {sortedSectors.map((quote, index) => {
                const key = quote.code || quote.symbol || quote.name;
                return <HeatTile key={key || index} quote={quote} selected={selectedIndustry === key || selectedIndustry === quote.name}
                  onClick={() => setSelectedIndustry(selectedIndustry === key ? null : key)}/>;
              })}
            </div>
            {market === "CN" && sortedSectors.filter(item => item.change !== null).length < 16 && <p className="mt-3 text-[10px] text-amber-400">部分行业行情字段缺失；灰色卡片不使用模拟值填充。</p>}
            {selected && (
              <div className="mt-4 rounded-xl border border-cyan-500/20 bg-cyan-500/[.045] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div><p className="text-[9px] tracking-widest text-cyan-300">SELECTED SECTOR</p><h3 className="mt-1 text-sm font-semibold text-white">{selected.name}</h3></div>
                  <span className={"font-mono text-lg font-semibold " + signedTone(selected.change)}>{percent(selected.change)}</span>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div><p className="text-[9px] text-slate-500">主力净流入</p><p className={"mt-1 font-mono text-xs " + signedTone(selected.netFlow)}>{amount(selected.netFlow)}</p></div>
                  <div><p className="text-[9px] text-slate-500">成交额</p><p className="mt-1 font-mono text-xs text-slate-200">{amount(selected.turnover)}</p></div>
                  <div><p className="text-[9px] text-slate-500">主力净流入占比</p><p className="mt-1 font-mono text-xs text-slate-200">{selected.netRatio == null ? "—" : percent(selected.netRatio)}</p></div>
                  <div><p className="text-[9px] text-slate-500">行业代码</p><p className="mt-1 font-mono text-xs text-slate-200">{selected.code || selected.symbol || "—"}</p></div>
                </div>
              </div>
            )}
          </Panel>

          {market === "CN" ? (
            <Panel eyebrow="CAPITAL FLOW" title="主力资金行业净流入排行" subtitle="双向条形以零轴为中心：左侧为净流出（绿），右侧为净流入（红）。金额单位：亿元。">
              <FlowDiverging inflow={data?.flows.inflow ?? []} outflow={data?.flows.outflow ?? []}/>
              <div className="mt-4 grid grid-cols-2 gap-2">
                <div className="rounded-lg border border-rose-500/15 bg-rose-500/[.05] p-3">
                  <p className="text-[9px] text-slate-500">最大净流入行业</p>
                  <p className="mt-1 truncate text-xs font-semibold text-rose-300">{data?.flows.inflow[0]?.name ?? "—"}</p>
                  <p className="mt-1 font-mono text-sm text-rose-300">{amount(data?.flows.inflow[0]?.netFlow)}</p>
                </div>
                <div className="rounded-lg border border-emerald-500/15 bg-emerald-500/[.05] p-3">
                  <p className="text-[9px] text-slate-500">最大净流出行业</p>
                  <p className="mt-1 truncate text-xs font-semibold text-emerald-300">{data?.flows.outflow[0]?.name ?? "—"}</p>
                  <p className="mt-1 font-mono text-sm text-emerald-300">{amount(data?.flows.outflow[0]?.netFlow)}</p>
                </div>
              </div>
            </Panel>
          ) : (
            <Panel eyebrow="SECTOR LEADERS" title="美股行业ETF相对强弱" subtitle="美股板块以行业ETF日涨跌幅排序；这里展示价格表现，不将ETF涨幅误标为资金净流入。">
              <div className="space-y-3">
                {[...sectors].filter(item => item.change !== null).sort((a,b) => (b.change ?? 0) - (a.change ?? 0)).map((item, index) => {
                  const max = Math.max(1, ...sectors.map(row => Math.abs(row.change ?? 0)));
                  const positive = (item.change ?? 0) >= 0;
                  return <div key={item.symbol || item.name} className="grid grid-cols-[74px_minmax(0,1fr)_58px] items-center gap-2 text-[10px]">
                    <span className="truncate text-slate-300">{item.name}</span>
                    <div className="h-2 overflow-hidden rounded-full bg-[#202c3e]"><div className={"h-full rounded-full " + (positive ? "bg-rose-400" : "bg-emerald-400")} style={{width: Math.max(2,Math.abs(item.change ?? 0)/max*100)+"%"}}/></div>
                    <span className={"text-right font-mono " + signedTone(item.change)}>{percent(item.change)}</span>
                  </div>;
                })}
                {!validSectors.length && <p className="py-8 text-center text-xs text-slate-500">美股行业ETF行情暂不可用。</p>}
              </div>
            </Panel>
          )}
        </section>

        <section className="grid gap-5 xl:grid-cols-2">
          <Panel eyebrow="STYLE ROTATION" title="市场风格轮动强弱" subtitle="采用可交易 ETF 作为风格代理，比较 1 日、5 日与 20 日收益，识别大盘 / 小盘、价值 / 成长之间的相对强弱。">
            <div className="grid gap-3 md:grid-cols-2">
              {stylePairs.map(pair => <StyleCard key={pair.title} {...pair}/>)}
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#202d42] pt-3 text-[9px] text-slate-600">
              <span>风格代理：</span>
              {styles.map(item => <span key={item.code || item.symbol || item.name} className="rounded-md border border-[#2b3a51] bg-[#0b1422] px-2 py-1">{item.name} <b className={"ml-1 font-mono " + signedTone(item.change)}>{percent(item.change)}</b></span>)}
            </div>
          </Panel>

          {market === "CN" ? (
            <Panel eyebrow="NORTHBOUND FLOW" title="北向资金动向与趋势" subtitle="展示可获得的北向成交总额统计。成交总额不是净买入额，不将其解释为资金净流入。"
              action={<StatusPill ok={Boolean(data?.northbound)}>{data?.northbound ? "统计可用" : "数据缺失"}</StatusPill>}>
              {data?.northbound ? (
                <>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <MetricCard label="北向成交总额" value={amount(data.northbound.total)} detail={"日期 " + (data.northbound.date ?? "—")} accent="cyan"/>
                    <MetricCard label="较前一交易日" value={amount(data.northbound.delta)} detail={percent(data.northbound.deltaPct)} accent={data.northbound.delta !== null && data.northbound.delta < 0 ? "emerald" : "rose"}/>
                    <MetricCard label="沪股通成交额" value={amount(data.northbound.sh)} accent="slate"/>
                    <MetricCard label="深股通成交额" value={amount(data.northbound.sz)} accent="slate"/>
                  </div>
                  <div className="mt-4 rounded-xl border border-[#293850] bg-[#0b1422] p-3.5">
                    <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[10px] font-semibold text-slate-300">北向成交总额历史趋势</p>
                      <span className="text-[9px] text-slate-600">5日均值 {amount(data.northbound.avg5)} · 20日均值 {amount(data.northbound.avg20)}</span>
                    </div>
                    <NorthboundChart history={data.northbound.history}/>
                  </div>
                  <p className="mt-3 rounded-lg border border-amber-500/15 bg-amber-500/[.05] px-3 py-2 text-[9px] leading-5 text-amber-200/80">{data.northbound.note}</p>
                </>
              ) : (
                <div className="flex min-h-[240px] flex-col items-center justify-center rounded-xl border border-dashed border-[#34435a] p-6 text-center">
                  <span className="text-2xl text-slate-600">⌁</span><p className="mt-3 text-xs text-slate-400">当前未取得可核验的北向成交统计</p><p className="mt-2 max-w-sm text-[10px] leading-5 text-slate-600">不以历史净买入数据或虚构数字填补。数据源恢复后将自动显示。</p>
                </div>
              )}
            </Panel>
          ) : (
            <Panel eyebrow="US MARKET BREADTH" title="美股市场观察" subtitle="用主要指数和行业ETF识别风险偏好，不展示不具备统一公开口径的所谓美股行业主力净流入。">
              <div className="grid grid-cols-2 gap-2">
                <MetricCard label="行业上涨" value={String(validSectors.filter(item => (item.change ?? 0) > 0).length)} detail={"共 " + sectors.length + " 个行业ETF"} accent="rose"/>
                <MetricCard label="行业下跌" value={String(validSectors.filter(item => (item.change ?? 0) < 0).length)} detail="按当日涨跌幅计算" accent="emerald"/>
              </div>
              <div className="mt-4 rounded-xl border border-[#293850] bg-[#0b1422] p-3.5">
                <p className="text-[10px] font-semibold text-slate-300">当日领涨 / 领跌</p>
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <div><p className="text-[9px] text-rose-300">相对领涨</p>{leaders.slice(0,3).map(item => <div key={item.symbol || item.name} className="mt-2 flex justify-between gap-2 text-[10px]"><span className="truncate text-slate-400">{item.name}</span><b className="font-mono text-rose-300">{percent(item.change)}</b></div>)}</div>
                  <div><p className="text-[9px] text-emerald-300">相对领跌</p>{laggards.slice(0,3).map(item => <div key={item.symbol || item.name} className="mt-2 flex justify-between gap-2 text-[10px]"><span className="truncate text-slate-400">{item.name}</span><b className="font-mono text-emerald-300">{percent(item.change)}</b></div>)}</div>
                </div>
              </div>
            </Panel>
          )}
        </section>

        <Panel eyebrow="ROTATION OUTLOOK" title="行业配置研判 · 三条观察线索" subtitle="根据当前可见行情生成的规则化观察摘要，不构成投资建议；数据不完整时明确降低结论强度。">
          <div className="grid gap-3 lg:grid-cols-3">
            {insightCards.map(item => <InsightCard key={item.number} {...item}/>)}
          </div>
        </Panel>

        <footer className="rounded-xl border border-[#1e2b40] bg-[#0b1420] px-4 py-3 text-[9px] leading-5 text-slate-600">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#202d42] pb-2">
            <span className="font-semibold tracking-[.16em] text-slate-400">DATA SOURCES & METHODOLOGY</span>
            <span>接口请求时间：{data?.requestedAt ? dateTime(data.requestedAt) : "—"}</span>
          </div>
          <p className="mt-2">A股：{data?.sources.cn ?? "东方财富公开行情接口"}。指数、行业板块及ETF快照在交易时段按约15秒轮询；行业主力资金为数据供应商估算口径，不等同于交易所逐笔资金统计。</p>
          <p>美股：{data?.sources.us ?? "Yahoo Finance Chart API"}。行业板块采用行业 ETF 作为代理，并非全市场成分股加权指数；美股日期按美东交易日计算，休市时展示最近可用交易日。</p>
          <p>北向资金：{data?.sources.northbound ?? "第三方北向成交额历史汇总"}。沪深港通自 2024 年 8 月 19 日起调整信息披露机制，实时买入 / 卖出金额及净买入额不再公开披露；成交总额不得解读为净流入。</p>
          <p className="mt-2 text-slate-700">行情接口可能存在延迟、限流或临时不可用。页面按数据源返回情况显示；缺失值以“—”呈现，不使用静态演示数据冒充实时行情。</p>
        </footer>
      </div>
    </main>
  );
}
