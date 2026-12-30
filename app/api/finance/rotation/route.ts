import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const revalidate = 15;

const headers = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36",
  "Referer": "https://quote.eastmoney.com/",
  "Accept": "application/json,text/plain,*/*",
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
  { symbol: "^IXIC", name: "纳斯达克" },
  { symbol: "^DJI", name: "道琼斯" },
];

const US_SECTORS = [
  { symbol: "XLK", name: "信息技术", short: "科技" },
  { symbol: "XLC", name: "通信服务", short: "通信" },
  { symbol: "XLY", name: "可选消费", short: "可选消费" },
  { symbol: "XLP", name: "日常消费", short: "日常消费" },
  { symbol: "XLE", name: "能源", short: "能源" },
  { symbol: "XLF", name: "金融", short: "金融" },
  { symbol: "XLV", name: "医疗保健", short: "医疗" },
  { symbol: "XLI", name: "工业", short: "工业" },
  { symbol: "XLB", name: "原材料", short: "材料" },
  { symbol: "XLU", name: "公用事业", short: "公用事业" },
  { symbol: "XLRE", name: "房地产", short: "地产" },
];

const US_STYLE = [
  { symbol: "IWD", name: "美股价值" },
  { symbol: "IWF", name: "美股成长" },
  { symbol: "IWM", name: "美股小盘" },
  { symbol: "SPY", name: "美股大盘" },
];

const CN_STYLE = [
  { code: "510050", secid: "1.510050", name: "上证50ETF", style: "大盘价值" },
  { code: "588000", secid: "1.588000", name: "科创50ETF", style: "科技成长" },
  { code: "510500", secid: "1.510500", name: "中证500ETF", style: "中小盘" },
  { code: "510880", secid: "1.510880", name: "红利ETF", style: "高股息" },
  { code: "159915", secid: "0.159915", name: "创业板ETF", style: "成长风格" },
  { code: "510300", secid: "1.510300", name: "沪深300ETF", style: "大盘宽基" },
];

const finite = (value: unknown): number | null => {
  if (value === null || value === undefined || value === "" || value === "-") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

const rowsOf = (value: any): any[] => {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object") return Object.values(value);
  return [];
};

async function fetchEastmoneyIndustries() {
  const url = "https://push2.eastmoney.com/api/qt/clist/get?pn=1&pz=100&po=1&np=1&fltt=2&invt=2&fid=f62&fs=m:90+t:2&fields=f2,f3,f6,f12,f14,f62,f184";
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(8000), headers });
  if (!response.ok) throw new Error("Eastmoney industry request failed");
  const payload = await response.json();
  const data = payload?.data;
  const all = rowsOf(data?.diff).map((item: any) => ({
    code: String(item.f12 ?? ""),
    name: String(item.f14 ?? ""),
    price: finite(item.f2),
    change: finite(item.f3),
    turnover: finite(item.f6),
    netFlow: finite(item.f62) === null ? null : Number(item.f62) / 1e8,
    netRatio: finite(item.f184),
  })).filter((item: any) => item.code && item.name);

  const selected = CORE_INDUSTRIES.map(name => all.find(item => item.name === name) ?? null);
  const ranked = [...all].filter(item => item.netFlow !== null).sort((a, b) => (b.netFlow ?? 0) - (a.netFlow ?? 0));
  return {
    industries: selected,
    inflow: ranked.filter(item => (item.netFlow ?? 0) > 0).slice(0, 6),
    outflow: [...ranked].filter(item => (item.netFlow ?? 0) < 0).sort((a, b) => (a.netFlow ?? 0) - (b.netFlow ?? 0)).slice(0, 6),
    allCount: all.length,
    source: "东方财富行业板块公开行情接口",
  };
}

async function fetchCnIndex(item: typeof CN_INDICES[number]) {
  try {
    const url = "https://push2.eastmoney.com/api/qt/stock/get?secid=" + item.secid + "&fltt=2&fields=f43,f57,f58,f60,f170,f86";
    const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(6500), headers });
    if (!response.ok) throw new Error("quote request failed");
    const data = (await response.json())?.data;
    if (String(data?.f57 ?? "") !== item.code) throw new Error("symbol mismatch");
    return {
      code: item.code, name: String(data.f58 || item.name), price: finite(data.f43),
      change: finite(data.f170), time: data.f86 ? String(data.f86) : null,
      source: "东方财富",
    };
  } catch {
    return { code: item.code, name: item.name, price: null, change: null, time: null, source: "东方财富", error: "暂不可用" };
  }
}

async function fetchYahooChart(item: { symbol: string; name: string; short?: string }) {
  try {
    const url = "https://query1.finance.yahoo.com/v8/finance/chart/" + encodeURIComponent(item.symbol) + "?range=1mo&interval=1d&includePrePost=false";
    const response = await fetch(url, {
      cache: "no-store", signal: AbortSignal.timeout(7500),
      headers: { "User-Agent": headers["User-Agent"], "Accept": "application/json" },
    });
    if (!response.ok) throw new Error("Yahoo chart request failed");
    const payload = await response.json();
    const result = payload?.chart?.result?.[0];
    if (payload?.chart?.error || !result?.meta) throw new Error("No chart data");
    const meta = result.meta;
    const closes = (result?.indicators?.quote?.[0]?.close ?? []).map(finite).filter((n: number | null): n is number => n !== null && n > 0);
    const last = finite(meta.regularMarketPrice) ?? closes.at(-1) ?? null;
    const previous = finite(meta.chartPreviousClose ?? meta.previousClose) ?? closes.at(-2) ?? null;
    const at = finite(meta.regularMarketTime);
    const pctFrom = (days: number) => closes.length > days ? (closes.at(-1)! / closes[closes.length - 1 - days] - 1) * 100 : null;
    return {
      symbol: item.symbol, name: item.name, short: item.short ?? item.name,
      price: last, change: last !== null && previous !== null && previous > 0 ? (last / previous - 1) * 100 : null,
      change5d: pctFrom(5), change20d: pctFrom(20),
      asOf: at ? new Date(at * 1000).toISOString() : (result.timestamp?.length ? new Date(result.timestamp.at(-1) * 1000).toISOString() : null),
      currency: meta.currency ?? null, source: "Yahoo Finance",
    };
  } catch {
    return { symbol: item.symbol, name: item.name, short: item.short ?? item.name, price: null, change: null, change5d: null, change20d: null, asOf: null, currency: null, source: "Yahoo Finance", error: "暂不可用" };
  }
}

async function fetchCnStyle(item: typeof CN_STYLE[number]) {
  try {
    const url = "https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=" + item.secid + "&klt=101&fqt=1&lmt=30&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61,f62,f63,f64,f65";
    const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(7000), headers });
    if (!response.ok) throw new Error("style kline request failed");
    const payload = await response.json();
    const klines = Array.isArray(payload?.data?.klines) ? payload.data.klines : [];
    const closes = klines.map((line: string) => finite(String(line).split(",")[2])).filter((n: number | null): n is number => n !== null && n > 0);
    const last = closes.at(-1) ?? null;
    const pctFrom = (days: number) => closes.length > days ? (closes.at(-1)! / closes[closes.length - 1 - days] - 1) * 100 : null;
    return { code: item.code, name: item.name, style: item.style, price: last, change: pctFrom(1), change5d: pctFrom(5), change20d: pctFrom(20), asOf: klines.at(-1)?.split(",")[0] ?? null, source: "东方财富ETF日K" };
  } catch {
    return { code: item.code, name: item.name, style: item.style, price: null, change: null, change5d: null, change20d: null, asOf: null, source: "东方财富ETF日K", error: "暂不可用" };
  }
}

function parseNorthboundText(html: string) {
  const plain = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ");
  const pick = (label: string) => {
    const match = plain.match(new RegExp(label + "\\s*([\\d,]+(?:\\.\\d+)?)\\s*亿"));
    return match ? Number(match[1].replace(/,/g, "")) : null;
  };
  const date = plain.match(/数据日期\s*[:：]?\s*(20\d{2}-\d{2}-\d{2})/);
  const total = pick("北向成交总额");
  const sh = pick("沪股通成交额");
  const sz = pick("深股通成交额");
  const avg5 = pick("5日平均");
  const avg20 = pick("20日平均");
  const delta = plain.match(/较上一交易日\s*([+-]?[\\d,]+(?:\\.\\d+)?)\s*亿/);
  const deltaPct = plain.match(/变化幅度\s*([+-]?\\d+(?:\\.\\d+)?)\s*%/);
  if (total === null) return null;
  return {
    date: date?.[1] ?? null, total, sh, sz, avg5, avg20,
    delta: delta ? Number(delta[1].replace(/,/g, "")) : null,
    deltaPct: deltaPct ? Number(deltaPct[1]) : null,
    vsAvg5Pct: avg5 && avg5 > 0 ? (total / avg5 - 1) * 100 : null,
    source: "iGu888 北向资金成交额汇总",
    note: "成交总额为买入与卖出之和，不代表净买入或净流入。",
  };
}

async function fetchNorthbound() {
  try {
    const response = await fetch("https://www.igu888.com/m.DDX/hsgt/?fresh=1", {
      cache: "no-store", signal: AbortSignal.timeout(7000),
      headers: { "User-Agent": headers["User-Agent"], "Accept": "text/html,*/*" },
    });
    if (!response.ok) throw new Error("northbound source unavailable");
    return parseNorthboundText(await response.text());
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
  const [industryResult, cnIndices, usData, cnStyle, northbound] = await Promise.all([
    fetchEastmoneyIndustries().catch(() => ({ industries: CORE_INDUSTRIES.map(() => null), inflow: [], outflow: [], allCount: 0, source: "东方财富行业板块公开行情接口", error: "行业行情暂不可用" })),
    mapLimit(CN_INDICES, 4, fetchCnIndex),
    mapLimit([...US_INDICES, ...US_SECTORS, ...US_STYLE], 6, fetchYahooChart),
    mapLimit(CN_STYLE, 4, fetchCnStyle),
    fetchNorthbound(),
  ]);

  const usMap = new Map(usData.map(item => [item.symbol, item]));
  return NextResponse.json({
    requestedAt,
    marketDate: new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Shanghai" }),
    cnIndices,
    usIndices: US_INDICES.map(item => usMap.get(item.symbol)),
    industries: industryResult.industries,
    industryCount: industryResult.allCount,
    flows: { inflow: industryResult.inflow, outflow: industryResult.outflow },
    usSectors: US_SECTORS.map(item => usMap.get(item.symbol)),
    cnStyle,
    usStyle: US_STYLE.map(item => usMap.get(item.symbol)),
    northbound,
    sources: {
      cn: "东方财富公开行情接口（行业板块、指数及ETF日K；盘中数据可能延迟）",
      us: "Yahoo Finance Chart API（美股ETF及指数；按最近一个可用交易日）",
      northbound: "iGu888北向资金成交额汇总；交易所披露口径说明见大智慧北向资金页",
    },
    status: {
      industries: industryResult.industries.some((item: any) => item !== null),
      cnIndices: cnIndices.some(item => item.price !== null),
      us: usData.some(item => item.price !== null),
      northbound: northbound !== null,
    },
  }, { headers: { "Cache-Control": "no-store" } });
}
