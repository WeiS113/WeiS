import { createClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { calculateAssetPosition } from "../../../../lib/wealth-calculations";
import { getOpenMarketRegions, isMarketRegion, isMarketTradingNow, marketLocalDate, type MarketRegion } from "../../../../lib/wealth-market-scheduler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Asset = {
  id: string; user_id: string; name: string; asset_type: string;
  ticker: string | null; market_region: MarketRegion; currency: string; fx_to_cny: number;
  current_price: number; price_source: string; price_as_of: string | null;
};
type Tx = {
  id: string; user_id: string; asset_id: string; transaction_type: string;
  trade_date: string; created_at?: string | null; quantity: number; unit_price: number; amount: number;
  fee: number; fx_rate: number;
};
type Quote = { price: number; time: string | null; source: string; name?: string };
const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Shanghai" });
const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "" || v === "-") return null;
  const n = Number(v); return Number.isFinite(n) ? n : null;
};
const asIso = (v: unknown): string | null => {
  if (v === null || v === undefined || v === "") return null;
  const raw = String(v);
  if (/^20\d{2}-\d{2}-\d{2}$/.test(raw)) return new Date(raw + "T16:00:00+08:00").toISOString();
  if (/^20\d{2}-\d{2}-\d{2} \d{2}:\d{2}(?::\d{2})?$/.test(raw)) return new Date(raw.replace(" ","T") + (raw.length === 16 ? ":00" : "") + "+08:00").toISOString();
  if (/^\d{12,14}$/.test(raw)) {
    const normalized = raw.length === 12 ? raw + "00" : raw;
    return new Date(normalized.slice(0,4)+"-"+normalized.slice(4,6)+"-"+normalized.slice(6,8)+"T"+normalized.slice(8,10)+":"+normalized.slice(10,12)+":00+08:00").toISOString();
  }
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
};
async function mapLimit<T,R>(items:T[],limit:number,worker:(item:T)=>Promise<R>):Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  await Promise.all(Array.from({length:Math.min(limit,items.length)},async()=>{
    while(true){const index=cursor++;if(index>=items.length)return;results[index]=await worker(items[index]);}
  }));
  return results;
}
const fetchJson = async (url: string, headers: Record<string,string> = {}) => {
  const response = await fetch(url, { headers, cache: "no-store", signal: AbortSignal.timeout(9000) });
  if (!response.ok) throw new Error("行情源 HTTP " + response.status);
  return response.json();
};
async function getQuote(asset: Asset): Promise<Quote> {
  const code = (asset.ticker ?? "").trim();
  const region = isMarketRegion(asset.market_region) ? asset.market_region : "CN";
  if (!code) throw new Error("未填写行情代码");

  if (region !== "CN") {
    if (!/^[A-Za-z0-9.^=_-]{1,32}$/.test(code)) throw new Error("请填写 Yahoo Finance 可识别的市场代码");
    const intraday = asset.asset_type !== "fund" && isMarketTradingNow(region);
    const interval = intraday ? "1m" : "1d";
    const range = intraday ? "1d" : "10d";
    const payload = await fetchJson(
      "https://query1.finance.yahoo.com/v8/finance/chart/" + encodeURIComponent(code) + "?range=" + range + "&interval=" + interval + "&includePrePost=false",
      { "User-Agent": "Mozilla/5.0", "Accept": "application/json" }
    );
    const chart = payload?.chart?.result?.[0];
    const meta = chart?.meta;
    const timestamps = Array.isArray(chart?.timestamp) ? chart.timestamp as number[] : [];
    const closes = chart?.indicators?.quote?.[0]?.close ?? [];
    let lastIndex = -1;
    for (let index = Math.min(timestamps.length, closes.length) - 1; index >= 0; index--) {
      if (Number.isFinite(Number(timestamps[index])) && num(closes[index]) !== null && num(closes[index])! > 0) { lastIndex = index; break; }
    }
    const barPrice = lastIndex >= 0 ? num(closes[lastIndex]) : null;
    const barTime = lastIndex >= 0 ? num(timestamps[lastIndex]) : null;
    const metaPrice = num(meta?.regularMarketPrice);
    const metaTime = num(meta?.regularMarketTime);
    const useMeta = metaPrice !== null && metaPrice > 0 && metaTime !== null && (barTime === null || metaTime >= barTime);
    const price = useMeta ? metaPrice : barPrice;
    const timestamp = useMeta ? metaTime : barTime;
    if (price === null || price <= 0 || timestamp === null) throw new Error("行情源没有返回有效的盘中报价/收盘价时间");
    return {
      price,
      time: new Date(timestamp * 1000).toISOString(),
      source: "Yahoo Finance·" + region + (intraday ? " 1分钟盘中行情（实时性取决于交易所数据权限）" : " 最新日线行情"),
      name: String(meta?.longName || meta?.shortName || meta?.symbol || code)
    };
  }

  if (!/^\d{6}$/.test(code)) throw new Error("中国内地代码须为六位数字");
  const headers = { "User-Agent": "Mozilla/5.0", Referer: "https://fund.eastmoney.com/" };
  if (asset.asset_type === "fund") {
    if (isMarketTradingNow("CN")) {
      const fields = "FCODE,SHORTNAME,GSZZL,GZTIME,GSZ,NAV,PDATE";
      const endpoints = [
        "https://fundcomapi.tiantianfunds.com/mm/newCore/FundValuationLast?FCODES="+code+"&FIELDS="+fields,
        "https://fundcomapi.eastmoney.com/mm/newCore/FundValuationLast?FCODES="+code+"&FIELDS="+fields
      ];
      for (const endpoint of endpoints) {
        try {
          const payload = await fetchJson(endpoint, headers);
          const rawRows = payload?.Datas ?? payload?.Data ?? payload?.data ?? [];
          const nestedRows = rawRows?.Datas ?? rawRows?.Data ?? rawRows?.data ?? rawRows?.List ?? rawRows?.list;
          const rows = Array.isArray(nestedRows) ? nestedRows : Array.isArray(rawRows) ? rawRows : rawRows ? [rawRows] : [];
          const item = rows.find((row: Record<string, unknown>) => String(row.FCODE ?? row.fundcode ?? "") === code) ?? rows[0];
          const estimate = num(item?.GSZ ?? item?.gsz);
          const estimateTime = asIso(item?.GZTIME ?? item?.gztime);
          if (estimate !== null && estimate > 0 && estimateTime && String(item?.FCODE ?? item?.fundcode ?? code) === code) {
            return {
              price: estimate,
              time: estimateTime,
              source: "天天基金·盘中估算净值（非基金公司正式净值）",
              name: String(item.SHORTNAME ?? item.name ?? code)
            };
          }
        } catch { /* try the alternate estimate endpoint */ }
      }
    }
    const url = "https://fundmobapi.eastmoney.com/FundMNewApi/FundMNDetailInformation?FCODE="+code+"&deviceid=weis&plat=Iphone&product=EFund&version=6.5.5";
    try {
      const payload = await fetchJson(url, headers);
      const data = payload?.Datas;
      const price = num(data?.DWJZ);
      if (String(data?.FCODE ?? "") === code && price !== null && price > 0) {
        const time = asIso(data?.FSRQ || data?.JZRQ);
        return { price, time, source: "东方财富·最新公布净值", name: String(data?.SHORTNAME ?? code) };
      }
    } catch { /* try published NAV history below */ }
    const backup = await fetch("https://fund.eastmoney.com/pingzhongdata/"+code+".js", {
      headers, cache: "no-store", signal: AbortSignal.timeout(9000)
    });
    if (!backup.ok) throw new Error("基金净值备用源不可用");
    const raw = await backup.text();
    const match = raw.match(/Data_netWorthTrend\s*=\s*(\[[\s\S]*?\])\s*;/);
    if (!match) throw new Error("未找到基金历史净值");
    const rows = JSON.parse(match[1]) as { x?: number; y?: number }[];
    const last = rows.at(-1);
    if (!last || !Number.isFinite(last.x) || !Number.isFinite(last.y) || Number(last.y) <= 0)
      throw new Error("基金历史净值为空");
    const time = new Date(Number(last.x)).toISOString();
    const name = raw.match(/(?:var\s+)?fS_name\s*=\s*["']([^"']+)["']/)?.[1];
    return { price: Number(last.y), time, source: "东方财富·历史公布净值备用源", name };
  }
  const market = /^[569]/.test(code) ? 1 : 0;
  const url = "https://push2.eastmoney.com/api/qt/stock/get?secid="+market+"."+code+"&fltt=2&fields=f43,f57,f58,f86";
  const payload = await fetchJson(url, { "User-Agent": "Mozilla/5.0", Referer: "https://quote.eastmoney.com/" });
  const data = payload?.data;
  const price = num(data?.f43);
  if (String(data?.f57 ?? "") !== code || price === null || price <= 0) throw new Error("未取得有效股票/ETF 报价");
  const rawTime = String(data?.f86 ?? "");
  const time = /^\d{10}$/.test(rawTime) ? new Date(Number(rawTime)*1000).toISOString() : asIso(rawTime);
  if (!time) throw new Error("境内行情源没有返回有效时间戳");
  return { price, time, source: "东方财富·境内行情（可能延迟）", name: String(data?.f58 ?? code) };
}

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const authorization = request.headers.get("authorization");
  if (!secret || authorization !== "Bearer "+secret)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey)
    return NextResponse.json({ error: "Missing server-side Supabase configuration" }, { status: 503 });

  const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const startedAt = new Date().toISOString();
  const runDate = today();
  const rawRegion = request.nextUrl.searchParams.get("region");
  const rawAssetTypes = request.nextUrl.searchParams.get("assetType");
  const intradayRun = request.nextUrl.searchParams.get("mode") === "intraday";
  const isMarketRun = intradayRun || rawRegion !== null || rawAssetTypes !== null;
  if (!intradayRun && isMarketRun && (!isMarketRegion(rawRegion) || !rawAssetTypes))
    return NextResponse.json({ error: "Market run requires a valid region and assetType." }, { status: 400 });
  const marketRegion = !intradayRun && isMarketRun ? rawRegion as MarketRegion : null;
  const requestedTypes = intradayRun ? ["fund","stock","etf","overseas"] : isMarketRun ? rawAssetTypes!.split(",").map(value => value.trim()) : [];
  if (isMarketRun && (!requestedTypes.length || requestedTypes.some(value => !["fund","stock","etf","overseas"].includes(value))))
    return NextResponse.json({ error: "assetType must contain fund, stock, etf, or overseas." }, { status: 400 });
  const openMarkets = intradayRun ? getOpenMarketRegions() : [];
  const errors: { asset_id: string; name: string; error: string }[] = [];
  let updated = 0, unchanged = 0, snapshotCount = 0;
  const assets: Asset[] = [];
  const pageSize = 500;
  for (let offset = 0; offset < 1000000; offset += pageSize) {
    const page = await supabase.from("wealth_assets")
      .select("id,user_id,name,asset_type,ticker,market_region,currency,fx_to_cny,current_price,price_source,price_as_of")
      .eq("archived", false).order("id", { ascending: true })
      .range(offset, offset + pageSize - 1);
    if (page.error) return NextResponse.json({ error: page.error.message }, { status: 500 });
    const rows = (page.data ?? []) as Asset[];
    assets.push(...rows);
    if (rows.length < pageSize) break;
  }
  const marketAssets = isMarketRun
    ? assets.filter(a => a.ticker && requestedTypes.includes(a.asset_type)
      && (intradayRun ? openMarkets.includes(a.market_region) && (a.asset_type !== "fund" || a.market_region === "CN") : a.market_region === marketRegion))
    : [];
  const quoteResults = await mapLimit(marketAssets, 5, async asset => {
    try { return { asset, quote: await getQuote(asset), error: null as string|null }; }
    catch (e) { return { asset, quote: null, error: e instanceof Error ? e.message : "报价失败" }; }
  });
  for (const result of quoteResults) {
    if (!result.quote) {
      errors.push({ asset_id: result.asset.id, name: result.asset.name, error: result.error ?? "报价失败" });
      unchanged++; continue;
    }
    const quote = result.quote;
    if (!quote.time || !Number.isFinite(new Date(quote.time).getTime())) {
      errors.push({ asset_id: result.asset.id, name: result.asset.name, error: "行情源未返回有效报价时间，拒绝写入" });
      unchanged++; continue;
    }
    const incomingTime = new Date(quote.time).getTime();
    const existingTime = result.asset.price_as_of ? new Date(result.asset.price_as_of).getTime() : NaN;
    if (Number.isFinite(existingTime) && (incomingTime < existingTime || (incomingTime === existingTime && Number(result.asset.current_price) === quote.price))) {
      unchanged++;
      continue;
    }
    const { error: updateError } = await supabase.from("wealth_assets").update({
      current_price: quote.price, price_source: quote.source, price_as_of: quote.time, updated_at: new Date().toISOString()
    }).eq("id", result.asset.id).eq("user_id", result.asset.user_id);
    if (updateError) {
      errors.push({ asset_id: result.asset.id, name: result.asset.name, error: "资产估值写入失败："+updateError.message });
      unchanged++; continue;
    }
    result.asset.current_price = quote.price;
    result.asset.price_source = quote.source;
    result.asset.price_as_of = quote.time;
    const { error: historyError } = await supabase.from("wealth_price_history").upsert({
      user_id: result.asset.user_id, asset_id: result.asset.id, price_date: marketLocalDate(quote.time, result.asset.market_region || "CN"),
      price: quote.price, currency: result.asset.currency || "CNY",
      fx_to_cny: Number(result.asset.fx_to_cny)||1, source: quote.source
    }, { onConflict: "asset_id,price_date,source" });
    if (historyError) errors.push({ asset_id: result.asset.id, name: result.asset.name, error: "价格历史写入失败："+historyError.message });
    updated++;
  }

  if (isMarketRun) {
    const summary = {
      run_date: runDate,
      market_region: intradayRun ? "MULTI" : marketRegion,
      active_markets: intradayRun ? openMarkets : (marketRegion ? [marketRegion] : []),
      run_mode: intradayRun ? "intraday" : "market-close",
      asset_types: requestedTypes,
      total_assets: assets.length,
      quote_targets: marketAssets.length,
      updated,
      unchanged,
      snapshots: 0,
      errors: errors.length
    };
    const completedAt = new Date().toISOString();
    const { error: logError } = await supabase.from("wealth_job_runs").insert({
      run_date: runDate,
      started_at: startedAt,
      completed_at: completedAt,
      status: errors.length === 0 ? "success" : updated > 0 ? "partial" : "failed",
      summary,
      errors
    });
    return NextResponse.json({
      ok: errors.length === 0,
      status: errors.length === 0 ? "success" : updated > 0 ? "partial" : "failed",
      ...summary,
      log_saved: !logError,
      log_error: logError?.message ?? null,
      details: errors
    }, { status: errors.length > 0 && updated === 0 ? 502 : 200 });
  }

  const userIds = [...new Set(assets.map(a => a.user_id))];
  for (const userId of userIds) {
    const userTx: Tx[] = [];
    let txError: { message: string } | null = null;
    for (let offset = 0; offset < 1000000; offset += pageSize) {
      const page = await supabase.from("wealth_transactions")
        .select("id,user_id,asset_id,transaction_type,trade_date,created_at,quantity,unit_price,amount,fee,fx_rate")
        .eq("user_id", userId)
        .order("trade_date", { ascending: true }).order("created_at", { ascending: true }).order("id", { ascending: true })
        .range(offset, offset + pageSize - 1);
      if (page.error) { txError = page.error; break; }
      const rows = (page.data ?? []) as Tx[];
      userTx.push(...rows);
      if (rows.length < pageSize) break;
    }
    if (txError) { errors.push({ asset_id: "user:"+userId, name: "用户账本", error: txError.message }); continue; }
    const userAssets = assets.filter(a => a.user_id === userId);
    const positions = userAssets.map(a => ({ asset:a, ...calculateAssetPosition(a,userTx) }));
    const totalAssets = positions.filter(p => p.asset.asset_type !== "liability").reduce((s,p)=>s+p.marketValue,0);
    const liabilities = positions.filter(p => p.asset.asset_type === "liability").reduce((s,p)=>s+p.marketValue,0);
    const totalCost = positions.filter(p => p.asset.asset_type !== "liability").reduce((s,p)=>s+p.cost,0);
    const realized = positions.filter(p => p.asset.asset_type !== "liability").reduce((s,p)=>s+p.realized,0);
    const unrealized = positions.filter(p => p.asset.asset_type !== "liability").reduce((s,p)=>s+p.unrealized,0);
    const hasMissing = positions.some(p => p.quantity > 0 && (!p.asset.price_as_of || Number(p.asset.current_price) <= 0));
    const hasStale = positions.some(p => {
      const a=p.asset;
      if (p.quantity <= 0 || !a.price_as_of) return false;
      const age = (Date.now()-new Date(a.price_as_of).getTime())/86400000;
      const threshold = a.ticker && ["fund","stock","etf","overseas"].includes(a.asset_type) ? 7 : 30;
      return !Number.isFinite(age) || age > threshold;
    });
    const dataStatus = hasMissing ? "partial" : hasStale ? "stale" : "complete";
    const snapshot = {
      user_id:userId, snapshot_date:runDate, total_assets:totalAssets, liabilities, net_worth:totalAssets-liabilities,
      total_cost:totalCost, unrealized_pnl:unrealized, realized_pnl:realized,
      cash_balance:positions.filter(p=>p.asset.asset_type==="cash").reduce((s,p)=>s+p.marketValue,0),
      holdings:positions.map(p=>({asset_id:p.asset.id,name:p.asset.name,type:p.asset.asset_type,market_region:p.asset.market_region,quantity:p.quantity,price:p.asset.current_price,currency:p.asset.currency,fx_to_cny:p.asset.fx_to_cny,market_value:p.marketValue,cost:p.cost})),
      data_status:dataStatus, created_at:new Date().toISOString()
    };
    const { error: snapshotError } = await supabase.from("wealth_daily_snapshots").upsert(snapshot,{onConflict:"user_id,snapshot_date"});
    if (snapshotError) errors.push({ asset_id:"user:"+userId, name:"每日快照", error:snapshotError.message });
    else snapshotCount++;
  }

  const summary = { run_date:runDate, total_assets:assets.length, quote_targets:marketAssets.length, updated, unchanged, snapshots:snapshotCount, errors:errors.length };
  const completedAt = new Date().toISOString();
  const { error: logError } = await supabase.from("wealth_job_runs").insert({
    run_date:runDate, started_at:startedAt, completed_at:completedAt,
    status:errors.length===0?"success":updated>0||snapshotCount>0?"partial":"failed",
    summary, errors
  });
  return NextResponse.json({
    ok: errors.length===0, status:errors.length===0?"success":updated>0||snapshotCount>0?"partial":"failed",
    ...summary, log_saved:!logError, log_error:logError?.message ?? null, details:errors
  }, { status: errors.length>0 && updated===0 && snapshotCount===0 ? 502 : 200 });
}
