import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const EASTMONEY_HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36",
  "Referer": "https://quote.eastmoney.com/",
  "Accept": "application/json,text/plain,*/*",
};
const YAHOO_HEADERS = {
  "User-Agent": EASTMONEY_HEADERS["User-Agent"],
  "Accept": "application/json",
};

const CORE_INDUSTRIES = [
  "电子", "计算机", "通信", "传媒", "电力设备", "机械设备", "汽车", "有色金属",
  "医药生物", "食品饮料", "银行", "非银金融", "基础化工", "石油石化", "国防军工", "房地产",
];

const CN_INDICES = [
  { code: "000001", secid: "1.000001", name: "上证指数" },
  { code: "399001", secid: "0.399001", name: "深证成指" },
  { code: "399006", secid: "0.399006", name: "创业板指" },
  { code: "000300", secid: "1.000300", name: "沪深300" },
];

const US_INDICES = [
  { symbol: "^GSPC", name: "标普500" },
  { symbol: "^IXIC", name: "纳斯达克综合" },
  { symbol: "^DJI", name: "道琼斯工业" },
];

const US_SECTORS = [
  { symbol: "XLK", name: "信息技术" },
  { symbol: "XLC", name: "通信服务" },
  { symbol: "XLY", name: "可选消费" },
  { symbol: "XLP", name: "日常消费" },
  { symbol: "XLE", name: "能源" },
  { symbol: "XLF", name: "金融" },
  { symbol: "XLV", name: "医疗保健" },
  { symbol: "XLI", name: "工业" },
  { symbol: "XLB", name: "原材料" },
  { symbol: "XLU", name: "公用事业" },
  { symbol: "XLRE", name: "房地产" },
];

const US_STYLE = [
  { symbol: "IWD", name: "价值风格" },
  { symbol: "IWF", name: "成长风格" },
  { symbol: "SPY", name: "大盘股" },
  { symbol: "IWM", name: "小盘股" },
];

const CN_STYLE = [
  { code: "510050", secid: "1.510050", name: "上证50ETF", style: "大盘权重" },
  { code: "588000", secid: "1.588000", name: "科创50ETF", style: "科技成长" },
  { code: "510880", secid: "1.510880", name: "红利ETF", style: "高股息" },
  { code: "159915", secid: "0.159915", name: "创业板ETF", style: "创业成长" },
  { code: "510300", secid: "1.510300", name: "沪深300ETF", style: "大盘宽基" },
  { code: "510500", secid: "1.510500", name: "中证500ETF", style: "中盘宽基" },
  { code: "512100", secid: "1.512100", name: "中证1000ETF", style: "小盘宽基" },
];

type IndustryQuote = {
  code: string;
  name: string;
  price: number | null;
  change: number | null;
  turnover: number | null;
  netFlow: number | null;
  netRatio: number | null;
  advancing: number | null;
  declining: number | null;
  asOf: string | null;
  source: string;
};
type IndexQuote = {
  code?: string;
  symbol?: string;
  name: string;
  price: number | null;
  change: number | null;
  turnover?: number | null;
  time?: string | null;
  asOf?: string | null;
  change5d?: number | null;
  change20d?: number | null;
  currency?: string | null;
  marketState?: string | null;
  source: string;
  error?: string;
};

const finite = (value: unknown): number | null => {
  if (value === null || value === undefined || value === "" || value === "-") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};
const rowsOf = (value: unknown): any[] => {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object") return Object.values(value);
  return [];
};
const epochIso = (value: unknown): string | null => {
  const n = finite(value);
  if (n === null || n <= 0) return null;
  const ms = n > 100000000000 ? n : n * 1000;
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};
const datePart = (value: string | null | undefined) => value ? value.slice(0, 10) : null;

async function fetchEastmoneyJson(url: string, timeout = 8000) {
  const response = await fetch(url, {
    cache: "no-store",
    signal: AbortSignal.timeout(timeout),
    headers: EASTMONEY_HEADERS,
  });
  if (!response.ok) throw new Error("东方财富接口 HTTP " + response.status);
  return response.json();
}

async function fetchCnIndex(item: typeof CN_INDICES[number]): Promise<IndexQuote> {
  try {
    const url = "https://push2.eastmoney.com/api/qt/stock/get?secid=" + item.secid
      + "&fltt=2&fields=f43,f48,f57,f58,f60,f124,f170";
    const data = (await fetchEastmoneyJson(url, 6500))?.data;
    if (String(data?.f57 ?? "") !== item.code) throw new Error("指数代码校验失败");
    return {
      code: item.code,
      name: String(data.f58 || item.name),
      price: finite(data.f43),
      change: finite(data.f170),
      turnover: finite(data.f48) === null ? null : Number(data.f48) / 1e8,
      time: epochIso(data.f124),
      source: "东方财富指数行情",
    };
  } catch {
    return { code: item.code, name: item.name, price: null, change: null, turnover: null, time: null, source: "东方财富指数行情", error: "暂不可用" };
  }
}

async function fetchIndustryBoards() {
  const fields = "f2,f3,f6,f12,f14,f62,f184,f104,f105,f124";
  const url = "https://push2.eastmoney.com/api/qt/clist/get?pn=1&pz=100&po=1&np=1&ut=bd1d9ddb04089700cf9c27f6f7426281&fltt=2&invt=2&fid=f3&fs=m:90+t:2+f:!50&fields=" + fields;
  const payload = await fetchEastmoneyJson(url, 9000);
  const data = payload?.data;
  const all: IndustryQuote[] = rowsOf(data?.diff).map((item: any) => ({
    code: String(item.f12 ?? ""),
    name: String(item.f14 ?? ""),
    price: finite(item.f2),
    change: finite(item.f3),
    turnover: finite(item.f6) === null ? null : Number(item.f6) / 1e8,
    netFlow: finite(item.f62) === null ? null : Number(item.f62) / 1e8,
    netRatio: finite(item.f184),
    advancing: finite(item.f104),
    declining: finite(item.f105),
    asOf: epochIso(item.f124),
    source: "东方财富行业板块行情及主力资金估算",
  })).filter((item: IndustryQuote) => item.code && item.name);

  const selected = CORE_INDUSTRIES.map(name => all.find(item => item.name === name) ?? {
    code: "",
    name,
    price: null,
    change: null,
    turnover: null,
    netFlow: null,
    netRatio: null,
    advancing: null,
    declining: null,
    asOf: null,
    source: "东方财富·申万一级行业行情及主力资金估算",
  });
  const ranked = all.filter(item => item.netFlow !== null).sort((a, b) => (b.netFlow ?? 0) - (a.netFlow ?? 0));
  return {
    industries: selected,
    allIndustries: all,
    inflow: ranked.filter(item => (item.netFlow ?? 0) > 0).slice(0, 6),
    outflow: [...ranked].filter(item => (item.netFlow ?? 0) < 0).sort((a, b) => (a.netFlow ?? 0) - (b.netFlow ?? 0)).slice(0, 6),
    total: finite(data?.total) ?? all.length,
    source: "东方财富公开行情接口，行业板块筛选器",
  };
}

async function fetchCnBreadth() {
  try {
    const fs = "m:0+t:6,m:0+t:80,m:1+t:2,m:1+t:23";
    const url = "https://push2.eastmoney.com/api/qt/clist/get?pn=1&pz=6000&po=1&np=1&fltt=2&invt=2&fid=f3&fs="
      + fs + "&fields=f3,f12,f14";
    const payload = await fetchEastmoneyJson(url, 9000);
    const data = payload?.data;
    const rows = rowsOf(data?.diff);
    let up = 0, down = 0, flat = 0;
    for (const row of rows) {
      const change = finite(row.f3);
      if (change === null) continue;
      if (change > 0) up++;
      else if (change < 0) down++;
      else flat++;
    }
    return {
      up, down, flat, returned: rows.length,
      total: finite(data?.total) ?? rows.length,
      complete: rows.length > 0 && rows.length >= (finite(data?.total) ?? rows.length),
    };
  } catch {
    return null;
  }
}

async function fetchCnStyle(item: typeof CN_STYLE[number]): Promise<IndexQuote> {
  try {
    const snapshotUrl = "https://push2.eastmoney.com/api/qt/stock/get?secid=" + item.secid
      + "&fltt=2&fields=f43,f57,f58,f124,f170";
    const klineUrl = "https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=" + item.secid
      + "&klt=101&fqt=1&lmt=35&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61,f62,f63,f64,f65";
    const [snapshotPayload, klinePayload] = await Promise.all([
      fetchEastmoneyJson(snapshotUrl, 6500),
      fetchEastmoneyJson(klineUrl, 7000),
    ]);
    const snapshot = snapshotPayload?.data;
    if (snapshot?.f57 && String(snapshot.f57) !== item.code) throw new Error("ETF代码校验失败");
    const klines: string[] = Array.isArray(klinePayload?.data?.klines) ? klinePayload.data.klines : [];
    const closes = klines.map(line => finite(String(line).split(",")[2])).filter((n): n is number => n !== null && n > 0);
    const pctFrom = (days: number) => closes.length > days && closes[closes.length - 1 - days] > 0
      ? (closes.at(-1)! / closes[closes.length - 1 - days] - 1) * 100 : null;
    const livePrice = finite(snapshot?.f43);
    const liveChange = finite(snapshot?.f170);
    const quoteTime = epochIso(snapshot?.f124);
    const price = livePrice ?? closes.at(-1) ?? null;
    const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Shanghai" });
    const isToday = Boolean(quoteTime && quoteTime.slice(0, 10) === today);
    return {
      code: item.code,
      name: item.name,
      price,
      change: liveChange ?? pctFrom(1),
      change5d: pctFrom(5),
      change20d: pctFrom(20),
      asOf: quoteTime ?? klines.at(-1)?.split(",")[0] ?? null,
      marketState: isToday ? "当日行情" : "最近交易日收盘",
      source: "东方财富实时ETF快照 + ETF日K历史序列",
    };
  } catch {
    return { code: item.code, name: item.name, price: null, change: null, change5d: null, change20d: null, asOf: null, marketState: "行情缺失", source: "东方财富实时ETF快照", error: "暂不可用" };
  }
}
async function fetchYahooChart(item: { symbol: string; name: string }): Promise<IndexQuote> {
  try {
    const base = "https://query1.finance.yahoo.com/v8/finance/chart/" + encodeURIComponent(item.symbol);
    const [intradayResponse, dailyResponse] = await Promise.all([
      fetch(base + "?range=1d&interval=1m&includePrePost=true", {
        cache: "no-store", signal: AbortSignal.timeout(8000), headers: YAHOO_HEADERS,
      }),
      fetch(base + "?range=3mo&interval=1d&includePrePost=false", {
        cache: "no-store", signal: AbortSignal.timeout(8000), headers: YAHOO_HEADERS,
      }),
    ]);
    if (!intradayResponse.ok && !dailyResponse.ok) throw new Error("Yahoo Finance HTTP error");
    const [intradayPayload, dailyPayload] = await Promise.all([
      intradayResponse.ok ? intradayResponse.json() : Promise.resolve(null),
      dailyResponse.ok ? dailyResponse.json() : Promise.resolve(null),
    ]);
    const intraday = intradayPayload?.chart?.result?.[0];
    const daily = dailyPayload?.chart?.result?.[0];
    const result = intraday?.meta ? intraday : daily;
    if (!result?.meta) throw new Error("Yahoo Finance 无有效报价");
    const meta = result.meta;
    const timestamps: number[] = intraday?.timestamp ?? daily?.timestamp ?? [];
    const intradayCloses = (intraday?.indicators?.quote?.[0]?.close ?? [])
      .map(finite).filter((n: number | null): n is number => n !== null && n > 0);
    const dailyCloses = (daily?.indicators?.quote?.[0]?.close ?? [])
      .map(finite).filter((n: number | null): n is number => n !== null && n > 0);
    const livePrice = finite(intraday?.meta?.regularMarketPrice)
      ?? finite(meta.regularMarketPrice)
      ?? intradayCloses.at(-1)
      ?? dailyCloses.at(-1)
      ?? null;
    const previous = finite(intraday?.meta?.chartPreviousClose ?? intraday?.meta?.previousClose)
      ?? finite(meta.chartPreviousClose ?? meta.previousClose)
      ?? dailyCloses.at(-2)
      ?? null;
    const pctFrom = (days: number) => dailyCloses.length > days && dailyCloses[dailyCloses.length - 1 - days] > 0
      ? (dailyCloses.at(-1)! / dailyCloses[dailyCloses.length - 1 - days] - 1) * 100 : null;
    const timestamp = finite(intraday?.meta?.regularMarketTime)
      ?? finite(meta.regularMarketTime)
      ?? timestamps.at(-1)
      ?? null;
    const marketState = typeof (intraday?.meta?.marketState ?? meta.marketState) === "string"
      ? String(intraday?.meta?.marketState ?? meta.marketState) : null;
    return {
      symbol: item.symbol,
      name: item.name,
      price: livePrice,
      change: livePrice !== null && previous !== null && previous > 0 ? (livePrice / previous - 1) * 100 : null,
      change5d: pctFrom(5),
      change20d: pctFrom(20),
      asOf: epochIso(timestamp),
      currency: typeof meta.currency === "string" ? meta.currency : null,
      marketState,
      source: "Yahoo Finance 1分钟行情快照 + 日K历史序列",
    };
  } catch {
    return { symbol: item.symbol, name: item.name, price: null, change: null, change5d: null, change20d: null, asOf: null, source: "Yahoo Finance 实时行情", error: "暂不可用" };
  }
}
function stripHtml(value: string) {
  return value.replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(Number(code)))
    .replace(/\s+/g, " ").trim();
}
function parseAmount(value: string | undefined) {
  if (!value) return null;
  const match = value.replace(/,/g, "").match(/[+-]?\d+(?:\.\d+)?/);
  return match ? Number(match[0]) : null;
}
function parseNorthboundHtml(html: string) {
  const plain = stripHtml(html);
  const pick = (label: string) => {
    const match = plain.match(new RegExp(label + "\\s*([+-]?[\\d,]+(?:\\.\\d+)?)\\s*亿"));
    return match ? Number(match[1].replace(/,/g, "")) : null;
  };
  const date = plain.match(/数据日期\s*[:：]?\s*(20\d{2}-\d{2}-\d{2})/);
  const total = pick("北向成交总额");
  if (total === null) return null;
  const tableRows = [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)];
  const history = tableRows.map(match => {
    const cells = [...match[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)]
      .map(cell => stripHtml(cell[1]));
    const rowDate = cells[0]?.match(/20\d{2}-\d{2}-\d{2}/)?.[0];
    if (!rowDate || cells.length < 4) return null;
    return {
      date: rowDate,
      total: parseAmount(cells[1]),
      sh: parseAmount(cells[2]),
      sz: parseAmount(cells[3]),
    };
  }).filter((row): row is { date: string; total: number; sh: number | null; sz: number | null } => row !== null && row.total !== null).slice(0, 30);

  const deltaMatch = plain.match(/较上一交易日\s*([+-]?[\d,]+(?:\.\d+)?)\s*亿/);
  const pctMatch = plain.match(/变化幅度\s*([+-]?\d+(?:\.\d+)?)\s*%/);
  return {
    date: date?.[1] ?? null,
    total,
    sh: pick("沪股通成交额"),
    sz: pick("深股通成交额"),
    delta: deltaMatch ? Number(deltaMatch[1].replace(/,/g, "")) : null,
    deltaPct: pctMatch ? Number(pctMatch[1]) : null,
    avg5: pick("5日平均"),
    avg20: pick("20日平均"),
    history,
    source: "iGu888北向成交额汇总",
    note: "成交总额为买入与卖出成交额之和；自2024-08-19披露规则调整后，不代表北向净买入或净流入。",
  };
}

async function fetchNorthbound() {
  try {
    const response = await fetch("https://www.igu888.com/m.DDX/hsgt/?fresh=1", {
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
      headers: { "User-Agent": EASTMONEY_HEADERS["User-Agent"], "Accept": "text/html,*/*" },
    });
    if (!response.ok) throw new Error("北向数据源 HTTP " + response.status);
    return parseNorthboundHtml(await response.text());
  } catch {
    return null;
  }
}

async function mapLimit<T, R>(items: T[], limit: number, worker: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const index = cursor++;
      if (index >= items.length) return;
      results[index] = await worker(items[index]);
    }
  });
  await Promise.all(runners);
  return results;
}

export async function GET() {
  const requestedAt = new Date().toISOString();
  const [industryResult, cnIndices, cnBreadth, cnStyle, northbound, usData] = await Promise.all([
    fetchIndustryBoards().catch(() => null),
    mapLimit(CN_INDICES, 4, fetchCnIndex),
    fetchCnBreadth(),
    mapLimit(CN_STYLE, 4, fetchCnStyle),
    fetchNorthbound(),
    mapLimit([...US_INDICES, ...US_SECTORS, ...US_STYLE], 6, fetchYahooChart),
  ]);

  const usMap = new Map(usData.map(item => [item.symbol, item]));
  const monitoredIndustries = industryResult?.industries ?? [];
  const upIndustries = monitoredIndustries.filter(item => (item.change ?? 0) > 0).length;
  const downIndustries = monitoredIndustries.filter(item => (item.change ?? 0) < 0).length;
  const indexTurnover = cnIndices
    .filter(item => ["000001", "399001"].includes(item.code ?? ""))
    .reduce((sum, item) => sum + (item.turnover ?? 0), 0);
  const latest = (values: (string | null | undefined)[]) => values
    .filter((value): value is string => Boolean(value))
    .sort((a, b) => b.localeCompare(a))[0] ?? null;
  const cnIndexTime = latest(cnIndices.map(item => item.time));
  const cnIndustryTime = latest((industryResult?.industries ?? []).map(item => item.asOf));
  const cnQuoteTime = latest([cnIndexTime, cnIndustryTime]);
  const usQuoteTime = latest(usData.map(item => item.asOf));
  const cnMarketDate = datePart(cnQuoteTime)
    ?? new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Shanghai" });
  const usMarketDate = datePart(usQuoteTime);
  const cnToday = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Shanghai" });
  const cnFresh = (value: string | null | undefined) => Boolean(value && value.slice(0, 10) === cnToday && Date.now() - new Date(value).getTime() < 120000);
  const validCnIndices = cnIndices.filter(item => item.price !== null);
  const validCnIndustries = (industryResult?.industries ?? []).filter(item => item.change !== null);
  const cnRealtime = validCnIndices.length === cnIndices.length && validCnIndices.every(item => cnFresh(item.time))
    && validCnIndustries.length >= 8 && validCnIndustries.every(item => cnFresh(item.asOf));
  const usQuoteFresh = usData.filter(item => item.price !== null).length > 0
    && usData.filter(item => item.price !== null).every(item => Boolean(item.asOf && Date.now() - new Date(item.asOf).getTime() < 300000));
  const usRealtime = usQuoteFresh && usData.some(item => item.marketState === "REGULAR");

  return NextResponse.json({
    requestedAt,
    cnMarketDate,
    usMarketDate,
    cnQuoteTime,
    usQuoteTime,
    cnRealtime,
    usRealtime,
    cnIndices,
    cnTurnover: indexTurnover > 0 ? indexTurnover : null,
    cnBreadth,
    cnIndustryBreadth: { up: upIndustries, down: downIndustries, total: monitoredIndustries.length },
    industries: industryResult?.industries ?? CORE_INDUSTRIES.map(name => ({
      code: "", name, price: null, change: null, turnover: null, netFlow: null,
      netRatio: null, advancing: null, declining: null, asOf: null,
      source: "东方财富·申万一级行业行情及主力资金估算",
    })),
    industryTotal: industryResult?.total ?? 0,
    flows: {
      inflow: industryResult?.inflow ?? [],
      outflow: industryResult?.outflow ?? [],
    },
    usIndices: US_INDICES.map(item => usMap.get(item.symbol)),
    usSectors: US_SECTORS.map(item => usMap.get(item.symbol)),
    cnStyle,
    usStyle: US_STYLE.map(item => usMap.get(item.symbol)),
    northbound,
    sources: {
      cn: "东方财富公开行情接口（指数、行业板块、主力资金估算及ETF实时快照）",
      us: "Yahoo Finance Chart API（美股指数与行业ETF；最近可用交易日）",
      northbound: "iGu888北向成交额历史汇总；披露规则以沪深港交易所公告为准",
    },
    status: {
      cnIndices: cnIndices.some(item => item.price !== null),
      industries: Boolean(industryResult?.industries.some(item => item.change !== null)),
      flows: Boolean(industryResult?.inflow.length || industryResult?.outflow.length),
      us: usData.some(item => item.price !== null),
      northbound: northbound !== null,
    },
    warnings: {
      industry: industryResult ? null : "申万一级行业行情接口暂不可用",
      breadth: cnBreadth ? null : "全市场涨跌家数接口暂不可用",
      northbound: northbound ? null : "北向成交额来源暂不可用",
    },
  }, { headers: { "Cache-Control": "no-store" } });
}
