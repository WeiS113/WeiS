import { NextRequest, NextResponse } from "next/server";
import { isMarketRegion, type MarketRegion } from "../../../../lib/wealth-market-scheduler";

export const dynamic = "force-dynamic";
type Result = { code: string; name: string; kind: "stock" | "fund"; price: number | null; change: number | null; time: string | null; source: string };
function num(v: unknown): number | null {
  if (v == null || v === "" || v === "-") return null;
  const n = Number(v); return Number.isFinite(n) ? n : null;
}
function quoteTime(v: unknown): string | null {
  const s=String(v??"").trim();
  if(s.length===10&&s.startsWith("20")&&s[4]==="-"){const d=new Date(s+"T16:00:00+08:00");return Number.isNaN(d.getTime())?null:d.toISOString();}
  if((s.length===12||s.length===14)&&s.startsWith("20")&&[...s].every(c=>c>="0"&&c<="9")){const d=new Date(s.slice(0,4)+"-"+s.slice(4,6)+"-"+s.slice(6,8)+"T"+s.slice(8,10)+":"+s.slice(10,12)+":00+08:00");return Number.isNaN(d.getTime())?null:d.toISOString();}
  if(s.length===10&&[...s].every(c=>c>="0"&&c<="9")){const d=new Date(Number(s)*1000);return Number.isNaN(d.getTime())?null:d.toISOString();}
  return null;
}

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code")?.trim() || "";
  const kind = request.nextUrl.searchParams.get("kind");
  const rawRegion = request.nextUrl.searchParams.get("region") || "CN";
  if (!isMarketRegion(rawRegion) || (kind !== "stock" && kind !== "fund"))
    return NextResponse.json({ error: "Invalid market region or asset kind" }, { status: 400 });
  const region: MarketRegion = rawRegion;
  if (region === "CN" ? !/^\\d{6}$/.test(code) : !/^[A-Za-z0-9.^=_-]{1,32}$/.test(code))
    return NextResponse.json({ error: "Invalid symbol for selected market" }, { status: 400 });

  try {
    let result: Result;
    if (region !== "CN") {
      // Yahoo Finance chart endpoint accepts exchange-qualified symbols, e.g. 0700.HK,
      // 7203.T, VOD.L, SAP.DE, D05.SI. Coverage is provider-dependent.
      const url = "https://query1.finance.yahoo.com/v8/finance/chart/" + encodeURIComponent(code) + "?range=10d&interval=1d";
      const response = await fetch(url, {
        headers: { "User-Agent": "Mozilla/5.0", "Accept": "application/json" },
        signal: AbortSignal.timeout(9000),
        cache: "no-store"
      });
      if (!response.ok) throw new Error("Regional quote provider HTTP " + response.status);
      const payload = await response.json();
      const chart = payload?.chart?.result?.[0];
      const meta = chart?.meta;
      const timestamps = Array.isArray(chart?.timestamp) ? chart.timestamp as number[] : [];
      const closes = chart?.indicators?.quote?.[0]?.close ?? [];
      let lastIndex = -1;
      for (let index = Math.min(timestamps.length, closes.length) - 1; index >= 0; index--) {
        if (Number.isFinite(Number(timestamps[index])) && num(closes[index]) !== null && num(closes[index])! > 0) {
          lastIndex = index;
          break;
        }
      }
      const price = num(meta?.regularMarketPrice) ?? (lastIndex >= 0 ? num(closes[lastIndex]) : null);
      const timestamp = num(meta?.regularMarketTime) ?? (lastIndex >= 0 ? num(timestamps[lastIndex]) : null);
      if (price === null || price <= 0 || timestamp === null)
        throw new Error("No published regional price/NAV for symbol");
      result = {
        code,
        name: String(meta?.longName || meta?.shortName || meta?.symbol || code),
        kind,
        price,
        change: null,
        time: new Date(timestamp * 1000).toISOString(),
        source: "Yahoo Finance·" + region + (kind === "fund" ? " latest published NAV" : " daily market quote")
      };
    } else if (kind === "fund") {
      const url = `https://fundmobapi.eastmoney.com/FundMNewApi/FundMNDetailInformation?FCODE=${code}&deviceid=weis&plat=Iphone&product=EFund&version=6.5.5`;
      const headers = { "User-Agent": "Mozilla/5.0", Referer: "https://fund.eastmoney.com/" };
      const urls = [url,`https://fundmobapi.eastmoney.com/FundMNewApi/FundMNBasicInformation?FCODE=${code}&deviceid=weis&plat=Android&product=EFund&version=6.2.8`];
      let data: Record<string, unknown> | null = null;
      for (const candidate of urls) {
        try {
          const res = await fetch(candidate, {headers, signal:AbortSignal.timeout(5000), cache:"no-store"});
          if (!res.ok) continue;
          const json = await res.json();
          const value = json?.Datas;
          if (value && String(value.FCODE??"")===code) {data=value;break;}
        }catch { /* try the next domestic NAV endpoint */ }
      }
      if (!data || !(num(data.DWJZ)!>0)) {
        try {
          const backup=await fetch("https://fund.eastmoney.com/pingzhongdata/"+code+".js",{
            headers,signal:AbortSignal.timeout(5500),cache:"no-store"
          });
          if(backup.ok){
            const raw=await backup.text();
            const found=raw.match(/Data_netWorthTrend\\s*=\\s*(\\[[\\s\\S]*?\\])\\s*;/);
            if(found){
              const rows=JSON.parse(found[1]) as {x?:number;y?:number;equityReturn?:number}[];
              const last=rows.at(-1);
              if(last&&num(last.y)!>0&&Number.isFinite(last.x)){
                const named=raw.match(/(?:var\\s+)?fS_name\\s*=\\s*["']([^"']+)["']/);
                result={code,name:String(data?.SHORTNAME||named?.[1]||code),kind,price:Number(last.y),change:num(last.equityReturn),time:new Date(last.x!).toISOString(),source:"东方财富·历史公布净值备用源"};
                return NextResponse.json(result,{headers:{"Cache-Control":"public, s-maxage=30, stale-while-revalidate=90"}});
              }
            }
          }
        }catch{/* Never fabricate an NAV. */}
      }
      if (!data) throw new Error("Fund not found");
      result = { code, name: String(data.SHORTNAME || code), kind, price: num(data.DWJZ) !== null && num(data.DWJZ)! > 0 ? num(data.DWJZ) : null, change: num(data.JZZZL), time: String(data.FSRQ || data.JZRQ || "") || null, source: "东方财富·最新公布净值" };
    } else {
      const market = /^[569]/.test(code) ? 1 : 0;
      const url = `https://push2.eastmoney.com/api/qt/stock/get?secid=${market}.${code}&fltt=2&fields=f43,f57,f58,f60,f170,f86`;
      const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0", Referer: "https://quote.eastmoney.com/" }, signal: AbortSignal.timeout(8000), cache: "no-store" });
      if (!res.ok) throw new Error("Quote provider error");
      const data = (await res.json())?.data;
      if (String(data?.f57 ?? "") !== code) throw new Error("Symbol not found");
      result = { code, name: String(data.f58 || code), kind, price: num(data.f43) !== null && num(data.f43)! > 0 ? num(data.f43) : null, change: num(data.f170), time: quoteTime(data.f86), source: "东方财富·境内行情（可能延迟）" };
    }
    if (result.price === null || result.price <= 0 || !result.time) throw new Error("Invalid, missing, or undated price");
    return NextResponse.json(result, { headers: { "Cache-Control": "public, s-maxage=30, stale-while-revalidate=90" } });
  } catch {
    return NextResponse.json({ error: "行情暂不可用，请检查代码、市场地区或稍后重试" }, { status: 502 });
  }
}
