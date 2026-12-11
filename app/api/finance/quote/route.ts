import { NextRequest, NextResponse } from "next/server";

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
  if (!/^\d{6}$/.test(code) || (kind !== "stock" && kind !== "fund"))
    return NextResponse.json({ error: "Invalid code or kind" }, { status: 400 });
  try {
    let result: Result;
    if (kind === "fund") {
      const url = `https://fundmobapi.eastmoney.com/FundMNewApi/FundMNDetailInformation?FCODE=${code}&deviceid=weis&plat=Iphone&product=EFund&version=6.5.5`;
      const headers = { "User-Agent": "Mozilla/5.0", Referer: "https://fund.eastmoney.com/" };
      const urls = [url,`https://fundmobapi.eastmoney.com/FundMNewApi/FundMNBasicInformation?FCODE=${code}&deviceid=weis&plat=Android&product=EFund&version=6.2.8`];
      let data: Record<string, unknown> | null = null;
      for (const candidate of urls) {
        try {
          const res = await fetch(candidate, {headers, signal: AbortSignal.timeout(5000), cache:"no-store"});
          if (!res.ok) continue;
          const json = await res.json();
          const value = json?.Datas;
          if (value && String(value.FCODE??"")===code) {data=value;break;}
        }catch { /* another domestic endpoint */ }
      }
      if (!data || !(num(data.DWJZ)!>0)) {
        // A published historical NAV is enough for portfolio valuation, even when the
        // domestic mobile detail API is temporarily blocked or omits DWJZ.
        try {
          const backup=await fetch("https://fund.eastmoney.com/pingzhongdata/"+code+".js",{
            headers,signal:AbortSignal.timeout(5500),next:{revalidate:300}
          });
          if(backup.ok){
            const raw=await backup.text();
            const found=raw.match(/Data_netWorthTrend\s*=\s*(\[[\s\S]*?\])\s*;/);
            if(found){
              const rows=JSON.parse(found[1]) as {x?:number;y?:number;equityReturn?:number}[];
              const last=rows.at(-1);
              if(last&&num(last.y)!>0&&Number.isFinite(last.x)){
                const date=new Date(last.x!).toLocaleDateString("sv-SE",{timeZone:"Asia/Shanghai"});
                const named=raw.match(/(?:var\s+)?fS_name\s*=\s*["']([^"']+)["']/);
                result={code,name:String(data?.SHORTNAME||named?.[1]||code),kind,price:Number(last.y),change:num(last.equityReturn),time:date,source:"最新公布净值（公开净值历史备用源）"};
                return NextResponse.json(result,{headers:{"Cache-Control":"public, s-maxage=30, stale-while-revalidate=90"}});
              }
            }
          }
        }catch{/* Do not fabricate an NAV on source failure. */}
      }
      if (!data) throw new Error("Fund not found");
      result = { code, name: String(data.SHORTNAME || code), kind, price: num(data.DWJZ) !== null && num(data.DWJZ)! > 0 ? num(data.DWJZ) : null, change: num(data.JZZZL), time: String(data.FSRQ || data.JZRQ || "") || null, source: "最新公布净值" };
    } else {
      const market = /^[569]/.test(code) ? 1 : 0;
      const url = `https://push2.eastmoney.com/api/qt/stock/get?secid=${market}.${code}&fltt=2&fields=f43,f57,f58,f60,f170,f86`;
      const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0", Referer: "https://quote.eastmoney.com/" }, signal: AbortSignal.timeout(8000), cache: "no-store" });
      if (!res.ok) throw new Error("Quote provider error");
      const data = (await res.json())?.data;
      if (String(data?.f57 ?? "") !== code) throw new Error("Symbol not found");
      result = { code, name: String(data.f58 || code), kind, price: num(data.f43) !== null && num(data.f43)! > 0 ? num(data.f43) : null, change: num(data.f170), time: quoteTime(data.f86), source: "第三方行情（可能延迟）" };
    }
    if (result.price === null) throw new Error("Invalid or missing price");
    return NextResponse.json(result, { headers: { "Cache-Control": "public, s-maxage=30, stale-while-revalidate=90" } });
  } catch {
    return NextResponse.json({ error: "行情暂不可用，请稍后重试" }, { status: 502 });
  }
}
