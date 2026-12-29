import { NextRequest, NextResponse } from "next/server";
import { isMarketRegion, type MarketRegion } from "../../../../lib/wealth-market-scheduler";

export const dynamic = "force-dynamic";
type Result = { code: string; name: string; kind: "stock" | "fund"; price: number | null; change: number | null; time: string | null; source: string; valuation_type?: "intraday" | "estimated_nav" | "official_nav" | "close" };
function num(v: unknown): number | null {
  if (v == null || v === "" || v === "-") return null;
  const n = Number(v); return Number.isFinite(n) ? n : null;
}
function quoteTime(v: unknown): string | null {
  const s=String(v??"").trim();
  if(/^20\\d{2}-\\d{2}-\\d{2} \\d{2}:\\d{2}(?::\\d{2})?$/.test(s)){const d=new Date(s.replace(" ","T")+(s.length===16?":00":"")+"+08:00");return Number.isNaN(d.getTime())?null:d.toISOString();}
  if(s.length===10&&s.startsWith("20")&&s[4]==="-"){const d=new Date(s+"T16:00:00+08:00");return Number.isNaN(d.getTime())?null:d.toISOString();}
  if((s.length===12||s.length===14)&&s.startsWith("20")&&[...s].every(c=>c>="0"&&c<="9")){const d=new Date(s.slice(0,4)+"-"+s.slice(4,6)+"-"+s.slice(6,8)+"T"+s.slice(8,10)+":"+s.slice(10,12)+":00+08:00");return Number.isNaN(d.getTime())?null:d.toISOString();}
  if(s.length===10&&[...s].every(c=>c>="0"&&c<="9")){const d=new Date(Number(s)*1000);return Number.isNaN(d.getTime())?null:d.toISOString();}
  return null;
}

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code")?.trim() || "";
  const kind = request.nextUrl.searchParams.get("kind");
  const rawRegion = request.nextUrl.searchParams.get("region") || "CN";
  const intraday = request.nextUrl.searchParams.get("mode") === "intraday";
  if (!isMarketRegion(rawRegion) || (kind !== "stock" && kind !== "fund"))
    return NextResponse.json({ error: "Invalid market region or asset kind" }, { status: 400 });
  const region: MarketRegion = rawRegion;
  if (region === "CN" ? !/^\d{6}$/.test(code) : !/^[A-Za-z0-9.^=_-]{1,32}$/.test(code))
    return NextResponse.json({ error: "Invalid symbol for selected market" }, { status: 400 });

  try {
    let result: Result | null = null;
    if (region !== "CN") {
      // Yahoo Finance chart endpoint accepts exchange-qualified symbols, e.g. 0700.HK,
      // 7203.T, VOD.L, SAP.DE, D05.SI. Coverage is provider-dependent.
      const interval = intraday && kind === "stock" ? "1m" : "1d";
      const range = interval === "1m" ? "1d" : "10d";
      const url = "https://query1.finance.yahoo.com/v8/finance/chart/" + encodeURIComponent(code) + "?range=" + range + "&interval=" + interval + "&includePrePost=false";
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
      const quoteRows = chart?.indicators?.quote?.[0] ?? {};
      const closes = quoteRows.close ?? [];
      let lastIndex = -1;
      for (let index = Math.min(timestamps.length, closes.length) - 1; index >= 0; index--) {
        if (Number.isFinite(Number(timestamps[index])) && num(closes[index]) !== null && num(closes[index])! > 0) {
          lastIndex = index;
          break;
        }
      }
      const barPrice = lastIndex >= 0 ? num(closes[lastIndex]) : null;
      const barTime = lastIndex >= 0 ? num(timestamps[lastIndex]) : null;
      const metaPrice = num(meta?.regularMarketPrice);
      const metaTime = num(meta?.regularMarketTime);
      const useMeta = metaPrice !== null && metaPrice > 0 && metaTime !== null && (barTime === null || metaTime >= barTime);
      const price = useMeta ? metaPrice : barPrice;
      const timestamp = useMeta ? metaTime : barTime;
      if (price === null || price <= 0 || timestamp === null)
        throw new Error("No intraday or published regional price for symbol");
      result = {
        code,
        name: String(meta?.longName || meta?.shortName || meta?.symbol || code),
        kind,
        price,
        change: null,
        time: new Date(timestamp * 1000).toISOString(),
        source: "Yahoo Finance·" + region + (interval === "1m" ? " 1分钟盘中行情（实时性取决于交易所数据权限）" : kind === "fund" ? " 最新公布净值" : " 最新日线行情"),
        valuation_type: interval === "1m" ? "intraday" : kind === "fund" ? "official_nav" : "close"
      };
    } else if (kind === "fund") {
      const headers = { "User-Agent": "Mozilla/5.0", Referer: "https://fund.eastmoney.com/" };
      if (intraday) {
        const fields = "FCODE,SHORTNAME,GSZZL,GZTIME,GSZ,NAV,PDATE";
        const endpoints = [
          "https://fundcomapi.tiantianfunds.com/mm/newCore/FundValuationLast?FCODES=" + code + "&FIELDS=" + fields,
          "https://fundcomapi.eastmoney.com/mm/newCore/FundValuationLast?FCODES=" + code + "&FIELDS=" + fields
        ];
        for (const endpoint of endpoints) {
          try {
            const valuationResponse = await fetch(endpoint, { headers, signal: AbortSignal.timeout(5500), cache: "no-store" });
            if (!valuationResponse.ok) continue;
            const valuationPayload = await valuationResponse.json();
            const rawRows = valuationPayload?.Datas ?? valuationPayload?.Data ?? valuationPayload?.data ?? [];
            const nestedRows = rawRows?.Datas ?? rawRows?.Data ?? rawRows?.data ?? rawRows?.List ?? rawRows?.list;
            const rows = Array.isArray(nestedRows) ? nestedRows : Array.isArray(rawRows) ? rawRows : rawRows ? [rawRows] : [];
            const item = rows.find((row: Record<string, unknown>) => String(row.FCODE ?? row.fundcode ?? "") === code) ?? rows[0];
            const estimate = num(item?.GSZ ?? item?.gsz);
            const estimateTime = quoteTime(item?.GZTIME ?? item?.gztime);
            if (estimate !== null && estimate > 0 && estimateTime && String(item?.FCODE ?? item?.fundcode ?? code) === code) {
              result = {
                code,
                name: String(item.SHORTNAME ?? item.name ?? code),
                kind,
                price: estimate,
                change: num(item.GSZZL ?? item.gszzl),
                time: estimateTime,
                source: "天天基金·盘中估算净值（非基金公司正式净值）",
                valuation_type: "estimated_nav"
              };
              break;
            }
          } catch { /* try the alternate public valuation host */ }
        }
        if (result) return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
      }
      const url = `https://fundmobapi.eastmoney.com/FundMNewApi/FundMNDetailInformation?FCODE=${code}&deviceid=weis&plat=Iphone&product=EFund&version=6.5.5`;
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
            const found=raw.match(/Data_netWorthTrend\s*=\s*(\[[\s\S]*?\])\s*;/);
            if(found){
              const rows=JSON.parse(found[1]) as {x?:number;y?:number;equityReturn?:number}[];
              const last=rows.at(-1);
              if(last&&num(last.y)!>0&&Number.isFinite(last.x)){
                const named=raw.match(/(?:var\s+)?fS_name\s*=\s*["']([^"']+)["']/);
                result={code,name:String(data?.SHORTNAME||named?.[1]||code),kind,price:Number(last.y),change:num(last.equityReturn),time:new Date(last.x!).toISOString(),source:"东方财富·历史公布净值备用源"};
                return NextResponse.json(result,{headers:{"Cache-Control":"public, s-maxage=30, stale-while-revalidate=90"}});
              }
            }
          }
        }catch{/* Never fabricate an NAV. */}
      }
      if (!data) throw new Error("Fund not found");
      result = { code, name: String(data.SHORTNAME || code), kind, price: num(data.DWJZ) !== null && num(data.DWJZ)! > 0 ? num(data.DWJZ) : null, change: num(data.JZZZL), time: String(data.FSRQ || data.JZRQ || "") || null, source: "东方财富·最新公布净值", valuation_type: "official_nav" };
    } else {
      const market = /^[569]/.test(code) ? 1 : 0;
      const url = `https://push2.eastmoney.com/api/qt/stock/get?secid=${market}.${code}&fltt=2&fields=f43,f57,f58,f60,f170,f86`;
      const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0", Referer: "https://quote.eastmoney.com/" }, signal: AbortSignal.timeout(8000), cache: "no-store" });
      if (!res.ok) throw new Error("Quote provider error");
      const data = (await res.json())?.data;
      if (String(data?.f57 ?? "") !== code) throw new Error("Symbol not found");
      result = { code, name: String(data.f58 || code), kind, price: num(data.f43) !== null && num(data.f43)! > 0 ? num(data.f43) : null, change: num(data.f170), time: quoteTime(data.f86), source: intraday ? "东方财富·境内盘中行情（可能存在数据延迟）" : "东方财富·境内最新行情", valuation_type: intraday ? "intraday" : "close" };
    }
    if (!result) throw new Error("No usable quote or published NAV returned");
    if (result.price === null || result.price <= 0 || !result.time) throw new Error("Invalid, missing, or undated price");
    return NextResponse.json(result, { headers: { "Cache-Control": intraday ? "no-store" : "public, s-maxage=15, stale-while-revalidate=30" } });
  } catch {
    return NextResponse.json({ error: "行情暂不可用，请检查代码、市场地区或稍后重试" }, { status: 502 });
  }
}
