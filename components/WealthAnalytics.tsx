"use client";

import { useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";

type Snapshot={id:string;snapshot_date:string;total_assets:number|string;liabilities:number|string;net_worth:number|string;total_cost:number|string;unrealized_pnl:number|string;realized_pnl:number|string;cash_balance:number|string;data_status:"complete"|"partial"|"stale"};
type CashFlow={transaction_type:"CASH_IN"|"CASH_OUT";trade_date:string;amount:number|string;fx_rate:number|string};
const num=(v:number|string|undefined)=>Number.isFinite(Number(v))?Number(v):0;
const cny=(v:number)=>"¥"+v.toLocaleString("zh-CN",{maximumFractionDigits:2});
const dayGap=(date:string)=>Math.floor((Date.now()-new Date(date+"T00:00:00").getTime())/86400000);
const yearFraction=(a:string,b:string)=>(new Date(b+"T00:00:00").getTime()-new Date(a+"T00:00:00").getTime())/(365*86400000);

function xirr(flows:{date:string;value:number}[]):number|null{
 if(flows.length<2||!flows.some(x=>x.value<0)||!flows.some(x=>x.value>0))return null;
 const origin=Math.min(...flows.map(x=>new Date(x.date+"T00:00:00").getTime()));
 const npv=(rate:number)=>flows.reduce((sum,f)=>sum+f.value/Math.pow(1+rate,(new Date(f.date+"T00:00:00").getTime()-origin)/(365*86400000)),0);
 let rate=0.1;
 for(let i=0;i<100;i++){
  const value=npv(rate);
  const derivative=flows.reduce((sum,f)=>{const t=(new Date(f.date+"T00:00:00").getTime()-origin)/(365*86400000);return sum-(t*f.value)/Math.pow(1+rate,t+1);},0);
  if(!Number.isFinite(value)||!Number.isFinite(derivative)||Math.abs(derivative)<1e-12)break;
  const next=rate-value/derivative;
  if(!Number.isFinite(next)||next<=-0.9999||next>1000)break;
  if(Math.abs(next-rate)<1e-8)return next;
  rate=next;
 }
 return Math.abs(npv(rate))<0.01?rate:null;
}

export default function WealthAnalytics({userId}:{userId:string}){
 const [rows,setRows]=useState<Snapshot[]>([]);
 const [flows,setFlows]=useState<CashFlow[]>([]);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState("");
 useEffect(()=>{
  let alive=true;
  (async()=>{
   setLoading(true);
   const [snapshotResult,flowResult]=await Promise.all([
    supabase.from("wealth_daily_snapshots").select("id,snapshot_date,total_assets,liabilities,net_worth,total_cost,unrealized_pnl,realized_pnl,cash_balance,data_status").eq("user_id",userId).order("snapshot_date",{ascending:true}).limit(400),
    supabase.from("wealth_transactions").select("transaction_type,trade_date,amount,fx_rate").eq("user_id",userId).in("transaction_type",["CASH_IN","CASH_OUT"]).order("trade_date",{ascending:true}).limit(2000)
   ]);
   if(!alive)return;
   if(snapshotResult.error){setError("历史快照暂不可读取："+snapshotResult.error.message);setRows([]);setFlows([]);}
   else if(flowResult.error){setError("外部资金流水暂不可读取："+flowResult.error.message);setRows((snapshotResult.data??[]) as Snapshot[]);setFlows([]);}
   else{setError("");setRows((snapshotResult.data??[]) as Snapshot[]);setFlows((flowResult.data??[]) as CashFlow[]);}
   setLoading(false);
  })();
  return ()=>{alive=false;};
 },[userId]);

 const stats=useMemo(()=>{
  if(!rows.length)return null;
  const first=rows[0],last=rows[rows.length-1];
  const latest=num(last.net_worth),initial=num(first.net_worth);
  const thirty=rows.filter(x=>dayGap(x.snapshot_date)<=30),base=thirty[0]??first;
  let peak=-Infinity,maxDrop=0;
  for(const r of rows){const v=num(r.net_worth);peak=Math.max(peak,v);if(peak>0)maxDrop=Math.max(maxDrop,(peak-v)/peak*100);}
  const flowsByDate=new Map<string,number>();
  for(const f of flows){const value=num(f.amount)*num(f.fx_rate||1)*(f.transaction_type==="CASH_IN"?1:-1);flowsByDate.set(f.trade_date,(flowsByDate.get(f.trade_date)??0)+value);}
  const xirrFlows=flows.filter(f=>f.trade_date<=last.snapshot_date).map(f=>({date:f.trade_date,value:num(f.amount)*num(f.fx_rate||1)*(f.transaction_type==="CASH_IN"?-1:1)}));
  xirrFlows.push({date:last.snapshot_date,value:latest});
  const annualXirr=xirr(xirrFlows);
  const dateSet=new Set(rows.map(r=>r.snapshot_date));
  const relevantFlows=flows.filter(f=>f.trade_date>first.snapshot_date&&f.trade_date<=last.snapshot_date);
  const twrCovered=relevantFlows.every(f=>dateSet.has(f.trade_date));
  let twrIndex=1;
  if(rows.length>1&&twrCovered){
   for(let i=1;i<rows.length;i++){
    const previous=num(rows[i-1].net_worth),current=num(rows[i].net_worth);
    const flow=flowsByDate.get(rows[i].snapshot_date)??0;
    if(previous<=0){twrIndex=NaN;break;}
    twrIndex*=1+(current-flow-previous)/previous;
   }
  }else twrIndex=NaN;
  const days=Math.max(1,(new Date(last.snapshot_date+"T00:00:00").getTime()-new Date(first.snapshot_date+"T00:00:00").getTime())/86400000);
  const twrAnnual=Number.isFinite(twrIndex)?Math.pow(twrIndex,365/days)-1:null;
  return {latest,initial,change:latest-initial,changePct:initial!==0?(latest-initial)/Math.abs(initial)*100:null,thirtyChange:latest-num(base.net_worth),maxDrop,firstDate:first.snapshot_date,lastDate:last.snapshot_date,complete:rows.filter(x=>x.data_status==="complete").length,annualXirr,twrAnnual,twrCovered,flowCount:flows.length};
 },[rows,flows]);

 const chart=useMemo(()=>{
  if(rows.length<2)return null;
  const values=rows.map(r=>num(r.net_worth)),min=Math.min(...values),max=Math.max(...values),range=max-min||1,w=760,h=210,p=16;
  const pts=values.map((v,i)=>({x:p+i*(w-2*p)/(values.length-1),y:h-p-(v-min)/range*(h-2*p)}));
  return {w,h,path:pts.map((v,i)=>(i?"L":"M")+v.x.toFixed(1)+","+v.y.toFixed(1)).join(" "),min,max};
 },[rows]);

 return <section className="mt-4 grid gap-4 xl:grid-cols-[1.5fr_1fr]">
  <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_5px_22px_rgba(15,23,42,.035)] sm:p-5">
   <div className="flex flex-wrap items-start justify-between gap-2"><div><h2 className="font-semibold text-slate-900">净资产历史曲线</h2><p className="mt-1 text-xs text-slate-400">基于手动保存的每日快照；展示家庭净资产变化</p></div><span className="rounded-full bg-slate-50 px-2.5 py-1 text-xs text-slate-500">{rows.length} 条记录</span></div>
   {loading?<p className="py-16 text-center text-sm text-slate-400">正在读取历史快照…</p>:error?<p className="py-12 text-sm text-amber-700">{error}</p>:rows.length<2?<div className="py-14 text-center"><p className="text-sm font-medium text-slate-600">历史数据还不够</p><p className="mt-1 text-xs text-slate-400">至少保存两天的资产快照后，这里才会显示趋势曲线。</p></div>:<>
    <div className="mt-5 flex items-end justify-between gap-3"><div><p className="text-xs text-slate-400">最新净资产</p><p className="mt-1 text-2xl font-semibold tabular-nums text-slate-950">{cny(stats!.latest)}</p></div><div className="text-right"><p className="text-xs text-slate-400">较首条记录变化</p><p className={"mt-1 text-lg font-semibold tabular-nums "+(stats!.change>=0?"text-rose-600":"text-emerald-600")}>{stats!.change>=0?"+":""}{cny(stats!.change)}</p></div></div>
    <div className="mt-4"><svg viewBox={"0 0 "+chart!.w+" "+chart!.h} role="img" aria-label="净资产历史变化曲线" className="h-auto w-full overflow-visible"><line x1="16" y1="16" x2="744" y2="16" stroke="#e2e8f0" strokeDasharray="4 5"/><line x1="16" y1="105" x2="744" y2="105" stroke="#e2e8f0" strokeDasharray="4 5"/><line x1="16" y1="194" x2="744" y2="194" stroke="#e2e8f0" strokeDasharray="4 5"/><path d={chart!.path} fill="none" stroke="#C45B68" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/></svg><div className="flex justify-between text-[10px] text-slate-400"><span>{stats!.firstDate}</span><span>{stats!.lastDate}</span></div><div className="mt-2 flex justify-between text-xs text-slate-400"><span>低点 {cny(chart!.min)}</span><span>高点 {cny(chart!.max)}</span></div></div>
   </>}
  </div>
  <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_5px_22px_rgba(15,23,42,.035)] sm:p-5">
   <h2 className="font-semibold text-slate-900">收益绩效与数据质量</h2>
   {loading?<p className="py-10 text-sm text-slate-400">正在计算…</p>:!stats?<p className="py-10 text-sm text-slate-400">保存快照后生成历史指标。</p>:<>
    <div className="mt-4 grid grid-cols-2 gap-3">
     <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">资金加权年化收益率 XIRR</p><p className="mt-1 text-lg font-semibold tabular-nums text-slate-900">{stats.annualXirr===null?"数据不足":(stats.annualXirr*100).toFixed(2)+"%"}</p></div>
     <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">时间加权年化收益率 TWR</p><p className="mt-1 text-lg font-semibold tabular-nums text-slate-900">{stats.twrAnnual===null?"数据不足":(stats.twrAnnual*100).toFixed(2)+"%"}</p></div>
     <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">近30天净资产变化</p><p className={"mt-1 text-lg font-semibold tabular-nums "+(stats.thirtyChange>=0?"text-rose-600":"text-emerald-600")}>{stats.thirtyChange>=0?"+":""}{cny(stats.thirtyChange)}</p></div>
     <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">净资产曲线最大回撤</p><p className="mt-1 text-lg font-semibold tabular-nums text-slate-900">{stats.maxDrop.toFixed(2)}%</p></div>
    </div>
    <div className="mt-4 space-y-2 text-xs text-slate-500"><p>快照：{rows.length} 条，其中完整 {stats.complete} 条</p><p>外部资金流水：{stats.flowCount} 笔</p><p>统计区间：{stats.firstDate} 至 {stats.lastDate}</p><p>区间净资产变化率：{stats.changePct===null?"—":stats.changePct.toFixed(2)+"%"}</p></div>
    <p className="mt-4 rounded-xl border border-amber-100 bg-amber-50 p-3 text-xs leading-5 text-amber-800">XIRR 只使用已登记的外部转入/转出和期末净资产；TWR 要求每笔外部资金流水当天都有资产快照，否则暂不计算。净资产最大回撤不是证券组合回撤。快照请尽量在每日估值更新后保存。</p>
   </>}
  </div>
 </section>;
}
