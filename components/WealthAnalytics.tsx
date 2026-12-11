"use client";

import { useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";

type Snapshot = {
  id:string;
  snapshot_date:string;
  total_assets:number|string;
  liabilities:number|string;
  net_worth:number|string;
  total_cost:number|string;
  unrealized_pnl:number|string;
  realized_pnl:number|string;
  cash_balance:number|string;
  data_status:"complete"|"partial"|"stale";
};
const num=(v:number|string|undefined)=>Number.isFinite(Number(v))?Number(v):0;
const cny=(v:number)=>"¥"+v.toLocaleString("zh-CN",{maximumFractionDigits:2});
const dayGap=(date:string)=>Math.floor((Date.now()-new Date(date+"T00:00:00").getTime())/86400000);

export default function WealthAnalytics({userId}:{userId:string}) {
  const [rows,setRows]=useState<Snapshot[]>([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  useEffect(()=>{
    let alive=true;
    (async()=>{
      setLoading(true);
      const {data,error}=await supabase.from("wealth_daily_snapshots").select("id,snapshot_date,total_assets,liabilities,net_worth,total_cost,unrealized_pnl,realized_pnl,cash_balance,data_status").eq("user_id",userId).order("snapshot_date",{ascending:true}).limit(400);
      if(!alive)return;
      if(error){setError("历史快照暂不可读取："+error.message);setRows([]);}
      else {setError("");setRows((data??[]) as Snapshot[]);}
      setLoading(false);
    })();
    return ()=>{alive=false;};
  },[userId]);

  const stats=useMemo(()=>{
    if(!rows.length)return null;
    const first=rows[0],last=rows[rows.length-1];
    const latest=num(last.net_worth),initial=num(first.net_worth);
    const thirty=rows.filter(x=>dayGap(x.snapshot_date)<=30);
    const base=thirty[0]??first;
    let peak=-Infinity,maxDrop=0;
    for(const r of rows){const v=num(r.net_worth);peak=Math.max(peak,v);if(peak>0)maxDrop=Math.max(maxDrop,(peak-v)/peak*100);}
    return {latest,initial,change:latest-initial,changePct:initial!==0?(latest-initial)/Math.abs(initial)*100:null,thirtyChange:latest-num(base.net_worth),maxDrop,firstDate:first.snapshot_date,lastDate:last.snapshot_date,complete:rows.filter(x=>x.data_status==="complete").length};
  },[rows]);

  const chart=useMemo(()=>{
    if(rows.length<2)return null;
    const values=rows.map(r=>num(r.net_worth));
    const min=Math.min(...values),max=Math.max(...values),range=max-min||1;
    const w=760,h=210,p=16;
    const pts=values.map((v,i)=>({x:p+i*(w-2*p)/(values.length-1),y:h-p-(v-min)/range*(h-2*p)}));
    return {w,h,path:pts.map((v,i)=>(i?"L":"M")+v.x.toFixed(1)+","+v.y.toFixed(1)).join(" "),min,max};
  },[rows]);

  return <section className="mt-4 grid gap-4 xl:grid-cols-[1.5fr_1fr]">
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_5px_22px_rgba(15,23,42,.035)] sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><h2 className="font-semibold text-slate-900">净资产历史曲线</h2><p className="mt-1 text-xs text-slate-400">基于手动保存的每日快照；显示家庭净资产变化，不等同于投资组合收益率</p></div>
        <span className="rounded-full bg-slate-50 px-2.5 py-1 text-xs text-slate-500">{rows.length} 条记录</span>
      </div>
      {loading?<p className="py-16 text-center text-sm text-slate-400">正在读取历史快照…</p>:error?<p className="py-12 text-sm text-amber-700">{error}</p>:rows.length<2?<div className="py-14 text-center"><p className="text-sm font-medium text-slate-600">历史数据还不够</p><p className="mt-1 text-xs text-slate-400">至少保存两天的资产快照后，这里才会显示趋势曲线。</p></div>:<>
        <div className="mt-5 flex items-end justify-between gap-3"><div><p className="text-xs text-slate-400">最新净资产</p><p className="mt-1 text-2xl font-semibold tabular-nums text-slate-950">{cny(stats!.latest)}</p></div><div className="text-right"><p className="text-xs text-slate-400">较首条记录变化</p><p className={"mt-1 text-lg font-semibold tabular-nums "+(stats!.change>=0?"text-rose-600":"text-emerald-600")}>{stats!.change>=0?"+":""}{cny(stats!.change)}</p></div></div>
        <div className="mt-4">
          <svg viewBox={"0 0 "+chart!.w+" "+chart!.h} role="img" aria-label="净资产历史变化曲线" className="h-auto w-full overflow-visible">
            <line x1="16" y1="16" x2="744" y2="16" stroke="#e2e8f0" strokeDasharray="4 5"/>
            <line x1="16" y1="105" x2="744" y2="105" stroke="#e2e8f0" strokeDasharray="4 5"/>
            <line x1="16" y1="194" x2="744" y2="194" stroke="#e2e8f0" strokeDasharray="4 5"/>
            <path d={chart!.path} fill="none" stroke="#C45B68" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
          <div className="flex justify-between text-[10px] text-slate-400"><span>{stats!.firstDate}</span><span>{stats!.lastDate}</span></div>
          <div className="mt-2 flex justify-between text-xs text-slate-400"><span>低点 {cny(chart!.min)}</span><span>高点 {cny(chart!.max)}</span></div>
        </div>
      </>}
    </div>
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_5px_22px_rgba(15,23,42,.035)] sm:p-5">
      <h2 className="font-semibold text-slate-900">历史指标与数据状态</h2>
      {loading?<p className="py-10 text-sm text-slate-400">正在计算…</p>:!stats?<p className="py-10 text-sm text-slate-400">保存快照后生成历史指标。</p>:<>
        <div className="mt-4 grid grid-cols-2 gap-3">
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">近30天净资产变化</p><p className={"mt-1 text-lg font-semibold tabular-nums "+(stats.thirtyChange>=0?"text-rose-600":"text-emerald-600")}>{stats.thirtyChange>=0?"+":""}{cny(stats.thirtyChange)}</p></div>
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">记录区间净资产回撤</p><p className="mt-1 text-lg font-semibold tabular-nums text-slate-900">{stats.maxDrop.toFixed(2)}%</p></div>
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">有效快照</p><p className="mt-1 text-lg font-semibold text-slate-900">{rows.length} 天</p></div>
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">完整数据快照</p><p className="mt-1 text-lg font-semibold text-slate-900">{stats.complete}/{rows.length}</p></div>
        </div>
        <div className="mt-4 space-y-2 text-xs text-slate-500"><p>起始日期：{stats.firstDate}</p><p>最新日期：{stats.lastDate}</p><p>区间净资产变化率：{stats.changePct===null?"—":stats.changePct.toFixed(2)+"%"}</p></div>
        <p className="mt-4 rounded-xl border border-amber-100 bg-amber-50 p-3 text-xs leading-5 text-amber-800">注意：净资产变化包含工资储蓄、转入转出、还贷等现金流影响；这里的回撤是净资产曲线回撤，不是基金/证券投资回撤。资金加权收益率（XIRR）和时间加权收益率（TWR）需先完善外部现金流账目。</p>
      </>}
    </div>
  </section>;
}
