import { createClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Asset = {
  id: string; user_id: string; name: string; asset_type: string;
  ticker: string | null; currency: string; fx_to_cny: number;
  current_price: number; price_source: string; price_as_of: string | null;
};
type Tx = {
  id: string; user_id: string; asset_id: string; transaction_type: string;
  trade_date: string; quantity: number; unit_price: number; amount: number;
  fee: number; fx_rate: number;
};
type Quote = { price: number; time: string; source: string; name?: string };
const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Shanghai" });
const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "" || v === "-") return null;
  const n = Number(v); return Number.isFinite(n) ? n : null;
};
const asIso = (v: unknown): string | null => {
  if (v === null || v === undefined || v === "") return null;
  const raw = String(v);
  if (/^20\d{2}-\d{2}-\d{2}$/.test(raw)) return new Date(raw + "T16:00:00+08:00").toISOString();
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
  if (!/^\d{6}$/.test(code)) throw new Error("代码格式不正确，当前仅支持六位数字代码");
  const headers = { "User-Agent": "Mozilla/5.0", Referer: "https://fund.eastmoney.com/" };
  if (asset.asset_type === "fund") {
    const url = "https://fundmobapi.eastmoney.com/FundMNewApi/FundMNDetailInformation?FCODE="+code+"&deviceid=weis&plat=Iphone&product=EFund&version=6.5.5";
    try {
      const payload = await fetchJson(url, headers);
      const data = payload?.Datas;
      const price = num(data?.DWJZ);
      if (String(data?.FCODE ?? "") === code && price !== null && price > 0) {
        const time = asIso(data?.FSRQ || data?.JZRQ) ?? new Date().toISOString();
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
  if (String(data?.f57 ?? "") !== code || price === null || price <= 0)
    throw new Error("未取得有效股票/ETF 报价");
  const rawTime = String(data?.f86 ?? "");
  let time: string | null = null;
  if (/^\d{10}$/.test(rawTime)) time = new Date(Number(rawTime)*1000).toISOString();
  else time = asIso(rawTime);
  return { price, time: time ?? new Date().toISOString(), source: "东方财富行情（可能延迟）", name: String(data?.f58 ?? code) };
}

function buildPosition(asset: Asset, rows: Tx[]) {
  let quantity = 0, cost = 0, realized = 0;
  for (const tx of rows.filter(t => t.asset_id === asset.id).sort((a,b) => a.trade_date.localeCompare(b.trade_date))) {
    const q = Number(tx.quantity) || 0, amount = Number(tx.amount) || 0;
    const fee = Number(tx.fee) || 0, fx = Number(tx.fx_rate) || 1;
    if (tx.transaction_type === "BUY") { quantity += q; cost += (amount > 0 ? amount + fee : q*(Number(tx.unit_price)||0)+fee)*fx; }
    else if (tx.transaction_type === "SELL") {
      const avg = quantity > 0 ? cost/quantity : 0, soldCost = Math.min(quantity,q)*avg;
      realized += ((amount > 0 ? amount : q*(Number(tx.unit_price)||0))-fee)*fx-soldCost;
      quantity = Math.max(0,quantity-q); cost = Math.max(0,cost-soldCost);
    } else if (tx.transaction_type === "CASH_IN") { quantity += amount; cost += amount*fx; }
    else if (tx.transaction_type === "CASH_OUT") {
      const out = Math.min(quantity,amount), avg = quantity > 0 ? cost/quantity : 0;
      quantity = Math.max(0,quantity-out); cost = Math.max(0,cost-out*avg);
    } else if (tx.transaction_type === "INCOME") realized += (amount-fee)*fx;
    else if (tx.transaction_type === "FEE") realized -= (amount+fee)*fx;
    else if (tx.transaction_type === "ADJUSTMENT") { quantity += q; cost += (amount > 0 ? amount : q*(Number(tx.unit_price)||0))*fx; }
  }
  const value = quantity*(Number(asset.current_price)||0)*(Number(asset.fx_to_cny)||1);
  return { quantity, cost, value, realized, unrealized: value-cost };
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
  const errors: { asset_id: string; name: string; error: string }[] = [];
  let updated = 0, unchanged = 0, snapshotCount = 0;
  const { data: assetsData, error: assetsError } = await supabase.from("wealth_assets")
    .select("id,user_id,name,asset_type,ticker,currency,fx_to_cny,current_price,price_source,price_as_of")
    .eq("archived", false);
  if (assetsError) return NextResponse.json({ error: assetsError.message }, { status: 500 });
  const assets = (assetsData ?? []) as Asset[];
  const marketAssets = assets.filter(a => a.ticker && ["fund","stock","etf"].includes(a.asset_type));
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
      user_id: result.asset.user_id, asset_id: result.asset.id, price_date: runDate,
      price: quote.price, currency: result.asset.currency || "CNY",
      fx_to_cny: Number(result.asset.fx_to_cny)||1, source: quote.source
    }, { onConflict: "asset_id,price_date,source" });
    if (historyError) errors.push({ asset_id: result.asset.id, name: result.asset.name, error: "价格历史写入失败："+historyError.message });
    updated++;
  }

  const userIds = [...new Set(assets.map(a => a.user_id))];
  for (const userId of userIds) {
    const { data: txData, error: txError } = await supabase.from("wealth_transactions")
      .select("id,user_id,asset_id,transaction_type,trade_date,quantity,unit_price,amount,fee,fx_rate")
      .eq("user_id", userId).order("trade_date", { ascending: true });
    if (txError) { errors.push({ asset_id: "user:"+userId, name: "用户账本", error: txError.message }); continue; }
    const userAssets = assets.filter(a => a.user_id === userId);
    const userTx = (txData ?? []) as Tx[];
    const positions = userAssets.map(a => ({ asset:a, ...buildPosition(a,userTx) }));
    const totalAssets = positions.filter(p => p.asset.asset_type !== "liability").reduce((s,p)=>s+p.value,0);
    const liabilities = positions.filter(p => p.asset.asset_type === "liability").reduce((s,p)=>s+p.value,0);
    const totalCost = positions.filter(p => p.asset.asset_type !== "liability").reduce((s,p)=>s+p.cost,0);
    const realized = positions.filter(p => p.asset.asset_type !== "liability").reduce((s,p)=>s+p.realized,0);
    const unrealized = positions.filter(p => p.asset.asset_type !== "liability").reduce((s,p)=>s+p.unrealized,0);
    const hasMissing = userAssets.some(a => !a.price_as_of || Number(a.current_price) <= 0);
    const hasStale = userAssets.some(a => {
      if (!a.price_as_of) return false;
      const age = (Date.now()-new Date(a.price_as_of).getTime())/86400000;
      const threshold = a.ticker && ["fund","stock","etf"].includes(a.asset_type) ? 7 : 30;
      return !Number.isFinite(age) || age > threshold;
    });
    const dataStatus = hasMissing ? "partial" : hasStale ? "stale" : "complete";
    const snapshot = {
      user_id:userId, snapshot_date:runDate, total_assets:totalAssets, liabilities, net_worth:totalAssets-liabilities,
      total_cost:totalCost, unrealized_pnl:unrealized, realized_pnl:realized,
      cash_balance:positions.filter(p=>p.asset.asset_type==="cash").reduce((s,p)=>s+p.value,0),
      holdings:positions.map(p=>({asset_id:p.asset.id,name:p.asset.name,type:p.asset.asset_type,quantity:p.quantity,price:p.asset.current_price,currency:p.asset.currency,fx_to_cny:p.asset.fx_to_cny,market_value:p.value,cost:p.cost})),
      data_status:dataStatus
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
