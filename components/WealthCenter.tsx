"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import WealthAnalytics from "./WealthAnalytics";
import WealthDataQuality from "./WealthDataQuality";
import { calculateAssetPosition } from "../lib/wealth-calculations";

type AssetType = "cash"|"deposit"|"fund"|"stock"|"etf"|"bond"|"gold"|"overseas"|"crypto"|"liability"|"other";
type Asset = {id:string;name:string;asset_type:AssetType;ticker:string|null;currency:string;fx_to_cny:number;current_price:number;price_source:string;price_as_of:string|null;institution:string|null;notes:string|null;archived:boolean};
type Tx = {id:string;asset_id:string;transaction_type:"BUY"|"SELL"|"INCOME"|"FEE"|"ADJUSTMENT"|"CASH_IN"|"CASH_OUT";trade_date:string;created_at?:string|null;quantity:number;unit_price:number;amount:number;fee:number;fx_rate:number;note:string|null};
type Position = {asset:Asset;quantity:number;cost:number;marketValue:number;unrealized:number;realized:number;returnPct:number|null;lastTrade:string|null};
type AutomationStatus = {service_configured:boolean;job_log_table_ready:boolean;job_log_error:string|null;last_run:{run_date:string;status:"success"|"partial"|"failed";completed_at:string|null;summary:Record<string,unknown>|null}|null;latest_snapshot:{snapshot_date:string;data_status:string;net_worth:number;created_at:string}|null;quote_summary:{supported_assets:number;priced_assets:number;latest_price_as_of:string|null}};
const TYPES:{value:AssetType;label:string}[]=[{value:"cash",label:"现金"},{value:"deposit",label:"存款/理财"},{value:"fund",label:"场外基金"},{value:"stock",label:"股票"},{value:"etf",label:"ETF"},{value:"bond",label:"债券"},{value:"gold",label:"黄金/商品"},{value:"overseas",label:"海外资产"},{value:"crypto",label:"数字资产"},{value:"liability",label:"负债/贷款"},{value:"other",label:"其他资产"}];
const TX_TYPES=[{value:"BUY",label:"买入/申购"},{value:"SELL",label:"卖出/赎回"},{value:"INCOME",label:"分红/利息收入"},{value:"FEE",label:"手续费/费用"},{value:"ADJUSTMENT",label:"份额调整"},{value:"CASH_IN",label:"外部资金转入"},{value:"CASH_OUT",label:"外部资金转出"}] as const;
const n=(v:unknown)=>{const x=Number(v);return Number.isFinite(x)?x:0;};
const money=(v:number)=>"¥"+v.toLocaleString("zh-CN",{minimumFractionDigits:2,maximumFractionDigits:2});
const localMoney=(v:number,currency:string)=>{try{return new Intl.NumberFormat("zh-CN",{style:"currency",currency,maximumFractionDigits:2}).format(v);}catch{return currency+" "+v.toFixed(2);}};
const pct=(v:number|null)=>v===null?"—":(v>0?"+":"")+v.toFixed(2)+"%";
const dateToday=()=>new Date().toLocaleDateString("sv-SE",{timeZone:"Asia/Shanghai"});
const dateTime=(v:string|null)=>v?new Date(v).toLocaleString("zh-CN",{timeZone:"Asia/Shanghai",hour12:false}):"尚无报价时间";
const tone=(v:number)=>v>=0?"text-rose-600":"text-emerald-600";
const input="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none transition focus:border-rose-400 focus:ring-2 focus:ring-rose-100";
const btn="inline-flex items-center justify-center rounded-xl px-4 py-2.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50";
const card="rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_5px_22px_rgba(15,23,42,.035)] sm:p-5";

const SETTLEMENT_MARKER="[[WEIS_SETTLEMENT:";
function settlementMeta(note:string|null){if(!note)return null;const start=note.lastIndexOf(SETTLEMENT_MARKER);if(start<0)return null;const payload=note.slice(start+SETTLEMENT_MARKER.length).split("]]")[0];const [groupId,leg]=payload.split(":");return groupId&&(leg==="PRIMARY"||leg==="CASH")?{groupId,leg}:null;}
function noteWithoutSettlement(note:string|null){if(!note)return "";const start=note.lastIndexOf(SETTLEMENT_MARKER);return (start<0?note:note.slice(0,start)).trim();}
function noteWithSettlement(note:string|null,groupId:string,leg:"PRIMARY"|"CASH"){const clean=noteWithoutSettlement(note);return (clean?clean+String.fromCharCode(10):"")+SETTLEMENT_MARKER+groupId+":"+leg+"]]";}
function isCashSettlementLeg(tx:Tx){return settlementMeta(tx.note)?.leg==="CASH";}

function Stat({label,value,note,positive}:{label:string;value:string;note?:string;positive?:boolean}) {
 return <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_4px_18px_rgba(15,23,42,.03)]"><p className="text-xs font-medium text-slate-500">{label}</p><p className={"mt-2 text-xl font-semibold tracking-tight tabular-nums "+(positive===undefined?"text-slate-900":positive?"text-rose-600":"text-emerald-600")}>{value}</p>{note&&<p className="mt-1 text-[11px] text-slate-400">{note}</p>}</div>;
}

export default function WealthCenter(){
 const [userId,setUserId]=useState("");
 const [assets,setAssets]=useState<Asset[]>([]);
 const [transactions,setTransactions]=useState<Tx[]>([]);
 const [tab,setTab]=useState<"overview"|"assets"|"ledger"|"analysis">("overview");
 const [analysisView,setAnalysisView]=useState<"portfolio"|"performance"|"quality">("portfolio");
 const [ledgerSearch,setLedgerSearch]=useState("");
 const [ledgerTypeFilter,setLedgerTypeFilter]=useState<Tx["transaction_type"]|"ALL">("ALL");
 const [loading,setLoading]=useState(true);
 const [saving,setSaving]=useState(false);
 const [refreshing,setRefreshing]=useState(false);
 const [message,setMessage]=useState("");
 const [dbReady,setDbReady]=useState(true);
 const [automationStatus,setAutomationStatus]=useState<AutomationStatus|null>(null);
 const [snapshotVersion,setSnapshotVersion]=useState(0);
 const [assetForm,setAssetForm]=useState({name:"",asset_type:"fund" as AssetType,ticker:"",currency:"CNY",fxRate:"1",quantity:"",unitCost:"",currentPrice:"",institution:"",notes:""});
 const [txForm,setTxForm]=useState({asset_id:"",transaction_type:"BUY" as Tx["transaction_type"],trade_date:dateToday(),quantity:"",unit_price:"",amount:"",fee:"0",fx_rate:"1",note:""});
 const [editingTxId,setEditingTxId]=useState<string|null>(null);
 const [settlementAssetId,setSettlementAssetId]=useState("");
 const [settlementFxRate,setSettlementFxRate]=useState("1");
 const [snapshotSaving,setSnapshotSaving]=useState(false);
 const [showAssetForm,setShowAssetForm]=useState(false);
 const [showTxForm,setShowTxForm]=useState(false);
 const [filter,setFilter]=useState("");
 const [priceDrafts,setPriceDrafts]=useState<Record<string,string>>({});
 const [fxDrafts,setFxDrafts]=useState<Record<string,string>>({});

 const load=useCallback(async()=>{
  setLoading(true);setMessage("");
  const {data:{user},error:authError}=await supabase.auth.getUser();
  if(authError||!user){setLoading(false);setMessage("登录状态不可用，请重新登录。");return;}
  setUserId(user.id);
  const {data:{session}}=await supabase.auth.getSession();
  if(session?.access_token){
   try{
    const statusResponse=await fetch("/api/wealth/status",{headers:{Authorization:"Bearer "+session.access_token},cache:"no-store"});
    if(statusResponse.ok)setAutomationStatus(await statusResponse.json() as AutomationStatus);
    else setAutomationStatus(null);
   }catch{setAutomationStatus(null);}
  }else setAutomationStatus(null);
  const [a,t]=await Promise.all([
   supabase.from("wealth_assets").select("*").eq("user_id",user.id).order("created_at",{ascending:false}),
   supabase.from("wealth_transactions").select("*").eq("user_id",user.id).order("trade_date",{ascending:true})
  ]);
  if(a.error||t.error){
   setDbReady(false);setMessage("资产账本尚未初始化或结构未升级。请按顺序在 Supabase SQL Editor 执行仓库中的 202612110001_wealth_core.sql、202612110002_wealth_external_cashflows.sql 和 202612110003_wealth_job_runs.sql，然后刷新本页。");
   setAssets([]);setTransactions([]);
  }else{
   setDbReady(true);setAssets((a.data??[]) as Asset[]);setTransactions((t.data??[]) as Tx[]);
  }
  setLoading(false);
 },[]);
 useEffect(()=>{void load();},[load]);

 const positions=useMemo(()=>assets.filter(a=>!a.archived).map(asset=>({asset,...calculateAssetPosition(asset,transactions)})),[assets,transactions]);
 const total=positions.filter(p=>p.asset.asset_type!=="liability").reduce((s,p)=>s+p.marketValue,0);
 const liabilities=positions.filter(p=>p.asset.asset_type==="liability").reduce((s,p)=>s+p.marketValue,0);
 const netWorth=total-liabilities;
 const cost=positions.filter(p=>p.asset.asset_type!=="liability").reduce((s,p)=>s+p.cost,0);
 const realized=positions.filter(p=>p.asset.asset_type!=="liability").reduce((s,p)=>s+p.realized,0);
 const unrealized=positions.filter(p=>p.asset.asset_type!=="liability").reduce((s,p)=>s+p.unrealized,0);
 const totalPnl=realized+unrealized;
 const returnPct=cost>0?totalPnl/cost*100:null;
 const allocation=useMemo(()=>{
  const groups=new Map<string,number>();
  for(const p of positions.filter(x=>x.asset.asset_type!=="liability"))groups.set(TYPES.find(t=>t.value===p.asset.asset_type)?.label??"其他", (groups.get(TYPES.find(t=>t.value===p.asset.asset_type)?.label??"其他")??0)+p.marketValue);
  return [...groups.entries()].map(([label,value])=>({label,value,weight:total>0?value/total*100:0})).sort((a,b)=>b.value-a.value);
 },[positions,total]);
 const visibleTransactions=useMemo(()=>transactions.filter(tx=>!isCashSettlementLeg(tx)),[transactions]);
 const recent=useMemo(()=>[...visibleTransactions].sort((a,b)=>b.trade_date.localeCompare(a.trade_date)).slice(0,8),[visibleTransactions]);
 const automationLabel=!automationStatus?"状态暂不可用":!automationStatus.service_configured?"待配置服务端密钥":!automationStatus.job_log_table_ready?"待执行日志表迁移":!automationStatus.last_run?"尚无后台执行记录":automationStatus.last_run.status==="success"?"最近一次执行成功":automationStatus.last_run.status==="partial"?"最近一次执行部分成功":"最近一次执行失败";
 const filtered=positions.filter(p=>(p.asset.name+" "+(p.asset.ticker??"")).toLowerCase().includes(filter.toLowerCase()));
 const activeAssets=assets.filter(a=>!a.archived);
 const cashAssets=activeAssets.filter(a=>a.asset_type==="cash");
 const autoQuoteAssets=activeAssets.filter(a=>Boolean(a.ticker)&&["fund","stock","etf"].includes(a.asset_type));
 const pricedAutoQuoteAssets=autoQuoteAssets.filter(a=>Boolean(a.price_as_of)&&n(a.current_price)>0);
 const missingPriceAssets=activeAssets.filter(a=>!a.price_as_of||n(a.current_price)<=0);
 const topPosition=[...positions].filter(p=>p.asset.asset_type!=="liability").sort((a,b)=>b.marketValue-a.marketValue)[0];
 const topPositionWeight=topPosition&&total>0?topPosition.marketValue/total*100:0;
 const filteredTransactions=[...visibleTransactions].sort((a,b)=>b.trade_date.localeCompare(a.trade_date)).filter(t=>{
  const assetName=assets.find(a=>a.id===t.asset_id)?.name??"";
  const text=(assetName+" "+(t.note??"")+" "+(TX_TYPES.find(x=>x.value===t.transaction_type)?.label??"")).toLowerCase();
  return (ledgerTypeFilter==="ALL"||t.transaction_type===ledgerTypeFilter)&&(!ledgerSearch.trim()||text.includes(ledgerSearch.trim().toLowerCase()));
 });
 const externalIn=transactions.filter(t=>t.transaction_type==="CASH_IN").reduce((s,t)=>s+n(t.amount)*(n(t.fx_rate)||1),0);
 const externalOut=transactions.filter(t=>t.transaction_type==="CASH_OUT").reduce((s,t)=>s+n(t.amount)*(n(t.fx_rate)||1),0);
 const incomeTotal=transactions.filter(t=>t.transaction_type==="INCOME").reduce((s,t)=>s+n(t.amount)*(n(t.fx_rate)||1),0);
 const feeTotal=transactions.reduce((s,t)=>s+(t.transaction_type==="FEE"?n(t.amount)+n(t.fee):n(t.fee))*(n(t.fx_rate)||1),0);
 const snapshotPayload=useMemo(()=>{
  const activeAssets=assets.filter(a=>!a.archived);
  const hasMissing=activeAssets.some(a=>{const p=positions.find(x=>x.asset.id===a.id);return Boolean(p&&p.quantity>0&&(!a.price_as_of||n(a.current_price)<=0));});
  const hasStale=activeAssets.some(a=>{
   const p=positions.find(x=>x.asset.id===a.id);
   if(!p||p.quantity<=0||!a.price_as_of)return false;
   const age=(Date.now()-new Date(a.price_as_of).getTime())/86400000;
   const threshold=a.ticker&&["fund","stock","etf"].includes(a.asset_type)?7:30;
   return !Number.isFinite(age)||age>threshold;
  });
  const dataStatus: "complete"|"partial"|"stale" = hasMissing?"partial":hasStale?"stale":"complete";
  return {user_id:userId,snapshot_date:dateToday(),total_assets:total,liabilities,net_worth:netWorth,total_cost:cost,unrealized_pnl:unrealized,realized_pnl:realized,cash_balance:positions.filter(p=>p.asset.asset_type==="cash").reduce((s,p)=>s+p.marketValue,0),holdings:positions.map(p=>({asset_id:p.asset.id,name:p.asset.name,type:p.asset.asset_type,quantity:p.quantity,price:p.asset.current_price,currency:p.asset.currency,fx_to_cny:p.asset.fx_to_cny,market_value:p.marketValue,cost:p.cost})),data_status:dataStatus};
 },[userId,assets,positions,total,liabilities,netWorth,cost,unrealized,realized]);

 async function createAsset(){
  if(!userId||!assetForm.name.trim()){setMessage("请填写资产名称。");return;}
  const quantity=n(assetForm.quantity),unitCost=n(assetForm.unitCost),price=assetForm.asset_type==="cash"?1:(assetForm.currentPrice===""?unitCost:n(assetForm.currentPrice)),fx=n(assetForm.fxRate);
  if(quantity<0||unitCost<0||price<0||fx<=0){setMessage("数量、价格不能为负数，汇率必须大于 0。");return;}
  if(assetForm.currency==="CNY"&&Math.abs(fx-1)>0.001){setMessage("人民币资产的兑人民币汇率必须为 1。");return;}
  setSaving(true);setMessage("");
  const {data:asset,error}=await supabase.from("wealth_assets").insert({user_id:userId,name:assetForm.name.trim(),asset_type:assetForm.asset_type,ticker:assetForm.ticker.trim()||null,currency:assetForm.currency,fx_to_cny:n(assetForm.fxRate)||1,institution:assetForm.institution.trim()||null,notes:assetForm.notes.trim()||null,current_price:price,price_source:"manual",price_as_of:new Date().toISOString()}).select("*").single();
  if(error||!asset){setSaving(false);setMessage("创建资产失败："+(error?.message??"未知错误"));return;}
  if(quantity>0){
   const {error:txError}=await supabase.from("wealth_transactions").insert({user_id:userId,asset_id:asset.id,transaction_type:assetForm.asset_type==="cash"?"CASH_IN":"BUY",trade_date:dateToday(),quantity,unit_price:assetForm.asset_type==="cash"?1:unitCost,amount:assetForm.asset_type==="cash"?quantity:quantity*unitCost,fee:0,fx_rate:fx,note:"期初余额/持仓录入"});
   if(txError){await supabase.from("wealth_assets").delete().eq("id",asset.id).eq("user_id",userId);setSaving(false);setMessage("初始持仓写入失败，已回滚资产记录："+txError.message);return;}
  }
  setAssetForm({name:"",asset_type:"fund",ticker:"",currency:"CNY",fxRate:"1",quantity:"",unitCost:"",currentPrice:"",institution:"",notes:""});
  setShowAssetForm(false);setSaving(false);setMessage("资产已创建，初始持仓已写入交易账本。");await load();
 }

 function beginNewTransaction(){
  setEditingTxId(null);setTxForm({asset_id:"",transaction_type:"BUY",trade_date:dateToday(),quantity:"",unit_price:"",amount:"",fee:"0",fx_rate:"1",note:""});
  const cash=cashAssets[0];setSettlementAssetId(cash?.id??"");setSettlementFxRate(String(cash?.fx_to_cny??1));setShowTxForm(true);
 }
 function startEditTransaction(tx:Tx){
  const meta=settlementMeta(tx.note),pair=meta?transactions.find(x=>{const m=settlementMeta(x.note);return m?.groupId===meta.groupId&&m.leg==="CASH";}):undefined;
  const cash=pair?cashAssets.find(x=>x.id===pair.asset_id):cashAssets[0];
  setEditingTxId(tx.id);setTxForm({asset_id:tx.asset_id,transaction_type:tx.transaction_type,trade_date:tx.trade_date,quantity:String(tx.quantity),unit_price:String(tx.unit_price),amount:String(tx.amount),fee:String(tx.fee),fx_rate:String(tx.fx_rate),note:noteWithoutSettlement(tx.note)});
  setSettlementAssetId(cash?.id??"");setSettlementFxRate(String(pair?.fx_rate??cash?.fx_to_cny??1));setShowTxForm(true);
 }
 async function saveTransaction(){
  if(!userId||!txForm.asset_id){setMessage("请选择资产。");return;}
  const asset=assets.find(x=>x.id===txForm.asset_id&&!x.archived);if(!asset){setMessage("所选资产不存在或已归档，请重新选择。");return;}
  const q=n(txForm.quantity),price=n(txForm.unit_price),amount=txForm.amount.trim()===""?q*price:n(txForm.amount),fee=n(txForm.fee),type=txForm.transaction_type;
  const external=type==="CASH_IN"||type==="CASH_OUT",isCash=asset.asset_type==="cash";
  const existing=editingTxId?transactions.find(x=>x.id===editingTxId):undefined;
  const existingMeta=settlementMeta(existing?.note??null);
  const existingPair=existingMeta?transactions.find(x=>{const m=settlementMeta(x.note);return m?.groupId===existingMeta.groupId&&m.leg==="CASH";}):undefined;
  const balanceBefore=(assetId:string)=>{
   const target=assets.find(x=>x.id===assetId);
   if(!target)return 0;
   const rows=transactions.filter(x=>x.asset_id===assetId&&x.id!==editingTxId&&x.id!==existingPair?.id&&
    (x.trade_date<txForm.trade_date||(x.trade_date===txForm.trade_date&&(!existing?.created_at||(x.created_at??"")<=existing.created_at))));
   return calculateAssetPosition(target,rows).quantity;
  };
  const held=balanceBefore(asset.id);
  if(["BUY","SELL","ADJUSTMENT"].includes(type)&&q<=0){setMessage("该交易类型需要填写大于 0 的数量。");return;}
  if((external||type==="INCOME"||type==="FEE")&&amount<=0){setMessage("资金流水、分红和费用必须填写大于 0 的金额。");return;}
  if(external&&!isCash){setMessage("外部资金转入/转出必须关联“现金”类别账户。");return;}
  if(isCash&&(type==="BUY"||type==="SELL")){setMessage("现金账户不能使用买卖交易改变余额；请使用外部转入/转出，或通过其他资产交易自动结算。");return;}
  if(isCash&&type==="FEE"&&amount+fee>held+1e-8){setMessage("费用超过现金账户可用余额。");return;}
  if(isCash&&type==="INCOME"&&amount<=fee){setMessage("分红/利息扣除费用后必须大于 0。");return;}
  if(type==="SELL"&&q>held+1e-8){setMessage("卖出数量超过当前持仓。");return;}
  if(type==="CASH_OUT"&&amount+fee>held+1e-8){setMessage("转出金额及费用超过现金账户可用余额。");return;}
  if(external&&fee>0){setMessage("外部转入/转出暂不在同一笔中扣费；请将费用单独记为一笔费用。");return;}
  if(amount<0||fee<0||price<0||n(txForm.fx_rate)<=0||!Number.isFinite(n(txForm.fx_rate))||Number.isNaN(new Date(txForm.trade_date+"T00:00:00").getTime())){setMessage("金额、价格、日期或汇率无效，请检查后重试。");return;}
  if((type==="BUY"||type==="SELL")&&amount<=0){setMessage("买入/卖出成交金额必须大于 0。");return;}
  const isOpeningBalance=txForm.note.trim().startsWith("期初");
  const needsSettlement=!isCash&&!isOpeningBalance&&["BUY","SELL","INCOME","FEE"].includes(type),cash=needsSettlement?cashAssets.find(x=>x.id===settlementAssetId):undefined;
  let cashPayload:any=null,groupId:string|null=null;
  if(needsSettlement){
   if(!cash){setMessage(cashAssets.length?"请选择现金结算账户。":"请先创建一个“现金”类别账户，再录入买卖、分红或费用。");return;}
   if(Math.abs(n(cash.current_price)-1)>1e-8){setMessage("现金结算账户单位价格必须为 1，请先修正该账户。");return;}
   const cashFx=n(settlementFxRate);if(cashFx<=0||!Number.isFinite(cashFx)){setMessage("结算账户兑人民币汇率必须大于 0。");return;}
   if(cash.currency==="CNY"&&Math.abs(cashFx-1)>0.001){setMessage("人民币结算账户的汇率必须为 1。");return;}
   let cashCny=0,direction:"in"|"out"="out";
   if(type==="BUY"){cashCny=(amount+fee)*n(txForm.fx_rate);direction=asset.asset_type==="liability"?"in":"out";}
   else if(type==="SELL"){cashCny=(amount-fee)*n(txForm.fx_rate);direction=asset.asset_type==="liability"?"out":"in";}
   else if(type==="INCOME"){cashCny=(amount-fee)*n(txForm.fx_rate);direction="in";}
   else{cashCny=(amount+fee)*n(txForm.fx_rate);direction="out";}
   if(cashCny<=0){setMessage("扣除费用后的结算金额必须大于 0。");return;}
   const cashAmount=cashCny/cashFx,cashBalance=balanceBefore(cash.id);
   if(direction==="out"&&cashAmount>cashBalance+1e-8){setMessage("现金结算账户余额不足：需要 "+cashAmount.toFixed(2)+" "+cash.currency+"，交易日可用余额 "+cashBalance.toFixed(2)+"。");return;}
   groupId=existingMeta?.groupId??crypto.randomUUID();
   cashPayload={id:existingPair?.id??crypto.randomUUID(),user_id:userId,asset_id:cash.id,transaction_type:direction==="in"?"BUY":"SELL",trade_date:txForm.trade_date,quantity:cashAmount,unit_price:1,amount:cashAmount,fee:0,fx_rate:cashFx,note:SETTLEMENT_MARKER+groupId+":CASH]]",...(existingPair?.created_at?{created_at:existingPair.created_at}:{})};
  }
  setSaving(true);setMessage("");
  const primaryNote=groupId?noteWithSettlement(txForm.note,groupId,"PRIMARY"):txForm.note.trim()||null;
  const primary={id:editingTxId??crypto.randomUUID(),user_id:userId,asset_id:asset.id,transaction_type:type,trade_date:txForm.trade_date,quantity:q,unit_price:price,amount,fee,fx_rate:n(txForm.fx_rate),note:primaryNote,...(existing?.created_at?{created_at:existing.created_at}:{})};
  let failure:string|null=null;
  if(cashPayload){const {error}=await supabase.from("wealth_transactions").upsert([primary,cashPayload],{onConflict:"id"});if(error)failure=error.message;}
  else{
   const {error}=await supabase.from("wealth_transactions").upsert(primary,{onConflict:"id"});if(error)failure=error.message;
   if(!error&&existingMeta){const pair=transactions.find(x=>{const m=settlementMeta(x.note);return m?.groupId===existingMeta.groupId&&m.leg==="CASH";});if(pair){const {error:deleteError}=await supabase.from("wealth_transactions").delete().eq("id",pair.id).eq("user_id",userId);if(deleteError)failure="主交易已保存，但旧现金结算记录未能删除："+deleteError.message;}}
  }
  if(failure){setSaving(false);setMessage("交易保存失败："+failure);await load();return;}
  setTxForm({asset_id:"",transaction_type:"BUY",trade_date:dateToday(),quantity:"",unit_price:"",amount:"",fee:"0",fx_rate:"1",note:""});
  setEditingTxId(null);setShowTxForm(false);setSaving(false);
  setMessage(editingTxId?"交易修改已保存，现金结算同步更新。":"交易已保存；系统已同步生成内部现金结算记录（如适用）。");await load();
 }
 async function deleteTransaction(tx:Tx){
  if(!window.confirm("确定删除这笔交易吗？关联的现金结算记录会一并删除，余额和历史绩效将重新计算。"))return;
  const meta=settlementMeta(tx.note),pair=meta?transactions.find(x=>{const m=settlementMeta(x.note);return m?.groupId===meta.groupId&&m.leg==="CASH";}):undefined;
  const ids=[tx.id,...(pair?[pair.id]:[])],{error}=await supabase.from("wealth_transactions").delete().in("id",ids).eq("user_id",userId);
  if(error){setMessage("删除交易失败："+error.message);return;}
  setMessage("交易及关联现金结算记录已删除。");if(editingTxId===tx.id){setEditingTxId(null);setShowTxForm(false);}await load();
 }

 async function refreshQuotes(){
  const targets=assets.filter(a=>!a.archived&&a.ticker&&["fund","stock","etf"].includes(a.asset_type));
  if(!targets.length){setMessage("目前没有可自动查询的基金、股票或 ETF 代码资产；其他资产可手动更新价格。");return;}
  setRefreshing(true);setMessage("");
  let updated=0,failed=0;
  for(let i=0;i<targets.length;i+=5){
   const batch=targets.slice(i,i+5);
   const results=await Promise.all(batch.map(async asset=>{
    try{
     const kind=asset.asset_type==="fund"?"fund":"stock";
     const response=await fetch("/api/finance/quote?kind="+kind+"&code="+encodeURIComponent(asset.ticker!),{cache:"no-store"});
     if(!response.ok)return null;
     const q=await response.json();
     if(q.code!==asset.ticker||!Number.isFinite(Number(q.price))||Number(q.price)<=0)return null;
     return {asset,price:Number(q.price),source:String(q.source??"第三方行情"),asOf:q.time?new Date(q.time).toISOString():null};
    }catch{return null;}
   }));
   for(const result of results){
    if(!result){failed++;continue;}
    const {error}=await supabase.from("wealth_assets").update({current_price:result.price,price_source:result.source,price_as_of:result.asOf,updated_at:new Date().toISOString()}).eq("id",result.asset.id).eq("user_id",userId);
    if(error){failed++;continue;}
    await supabase.from("wealth_price_history").upsert({user_id:userId,asset_id:result.asset.id,price_date:dateToday(),price:result.price,currency:result.asset.currency,fx_to_cny:result.asset.fx_to_cny,source:result.source},{onConflict:"asset_id,price_date,source"});
    updated++;
   }
  }
  setRefreshing(false);setMessage("行情更新完成："+updated+" 项成功，"+failed+" 项失败。未能取得有效报价的资产不会被覆盖。");await load();
 }


 async function updateManualPrice(asset:Asset){
  const raw=priceDrafts[asset.id]??String(asset.current_price);const price=Number(raw);
  if(raw===undefined||raw.trim()===""||!Number.isFinite(price)||price<0){setMessage("请输入有效的非负估值。");return;}
  const fxRaw=fxDrafts[asset.id]??String(asset.fx_to_cny||1);const fx=Number(fxRaw);
  if(!Number.isFinite(fx)||fx<=0){setMessage("人民币汇率必须大于 0。");return;}
  if(asset.asset_type==="cash"&&Math.abs(price-1)>1e-8){setMessage("现金账户单位价格固定为 1，请通过余额流水记录变化。");return;}
  if(asset.currency==="CNY"&&Math.abs(fx-1)>0.001){setMessage("人民币资产的兑人民币汇率必须为 1。");return;}
  const source="manual";const asOf=new Date().toISOString();
  const {error}=await supabase.from("wealth_assets").update({current_price:price,fx_to_cny:fx,price_source:source,price_as_of:asOf,updated_at:asOf}).eq("id",asset.id).eq("user_id",userId);
  if(error){setMessage("估值更新失败："+error.message);return;}
  await supabase.from("wealth_price_history").upsert({user_id:userId,asset_id:asset.id,price_date:dateToday(),price,currency:asset.currency,fx_to_cny:fx,source},{onConflict:"asset_id,price_date,source"});
  setMessage(asset.name+" 的估值已更新。");await load();
 }

 async function saveSnapshot(){
  if(!userId||!dbReady||snapshotSaving)return;
  setSnapshotSaving(true);
  const {error}=await supabase.from("wealth_daily_snapshots").upsert({...snapshotPayload,created_at:new Date().toISOString()},{onConflict:"user_id,snapshot_date"});
  if(!error)setSnapshotVersion(v=>v+1);
  setMessage(error?"快照保存失败："+error.message:"今日资产快照已保存；保存时间将用于核对当日外部资金流水。");
  setSnapshotSaving(false);
 }

 const autoQuoteDay=useRef("");
 const autoQuoteReady=useRef(false);
 const [quoteCycle,setQuoteCycle]=useState(0);
 const autoSnapshotDay=useRef("");
 useEffect(()=>{
  if(loading||!dbReady||!userId||assets.every(a=>a.archived))return;
  const day=dateToday();
  if(autoQuoteDay.current===day)return;
  autoQuoteDay.current=day;
  void (async()=>{
   await refreshQuotes();
   autoQuoteReady.current=true;
   setQuoteCycle(v=>v+1);
  })();
 },[loading,dbReady,userId,assets]);

 useEffect(()=>{
  if(loading||!dbReady||!userId||assets.every(a=>a.archived)||!autoQuoteReady.current)return;
  const day=dateToday();
  if(autoSnapshotDay.current===day)return;
  autoSnapshotDay.current=day;
  let active=true;
  void (async()=>{
   const {data,error}=await supabase.from("wealth_daily_snapshots").select("id").eq("user_id",userId).eq("snapshot_date",day).maybeSingle();
   if(error||data)return;
   const {error:saveError}=await supabase.from("wealth_daily_snapshots").upsert(snapshotPayload,{onConflict:"user_id,snapshot_date"});
   if(active&&!saveError){setSnapshotVersion(v=>v+1);setMessage("已自动保存今日资产快照（数据状态："+snapshotPayload.data_status+"）。");}
  })();
  return ()=>{active=false;};
 },[loading,dbReady,userId,assets,snapshotPayload,quoteCycle]);

 if(loading)return <main className="min-h-screen bg-[#f5f7fb] p-8 text-sm text-slate-500">正在加载个人资产账本…</main>;
 return <main className="min-h-screen bg-[#f5f7fb] text-slate-800">
  <div className="mx-auto max-w-[1500px] px-4 py-6 sm:px-6 lg:px-8">
   <header className="flex flex-wrap items-start justify-between gap-4">
    <div><p className="text-[10px] font-bold tracking-[.24em] text-rose-500">WEIS · PRIVATE WEALTH</p><h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">个人财富管理</h1><p className="mt-2 text-sm text-slate-500">以真实资产、交易流水和可核验估值为基础的投资管理终端</p></div>
    <div className="flex flex-wrap gap-2">
     <button className={btn+" border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"} onClick={()=>{setTab("assets");setShowAssetForm(true);}} disabled={!dbReady}>＋ 添加资产</button>
     <button className={btn+" border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"} onClick={()=>{setTab("ledger");beginNewTransaction();}} disabled={!dbReady}>＋ 记一笔交易</button>
     <button className={btn+" bg-slate-900 text-white hover:bg-slate-700"} onClick={()=>void refreshQuotes()} disabled={refreshing||!dbReady}>{refreshing?"更新行情中…":"更新可用行情"}</button>
     <button className={btn+" border border-slate-200 bg-white text-slate-700"} onClick={()=>void saveSnapshot()} disabled={snapshotSaving||!dbReady}>{snapshotSaving?"保存中…":"保存今日快照"}</button>
    </div>
   </header>
   {!dbReady&&<div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900">{message}</div>}
   {message&&dbReady&&<div role="status" className="mt-4 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">{message}</div>}
   <nav className="mt-6 flex gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1">{([{id:"overview",label:"资产总览"},{id:"assets",label:"资产明细"},{id:"ledger",label:"交易账本"},{id:"analysis",label:"分析中心"}] as const).map(x=><button key={x.id} onClick={()=>setTab(x.id)} className={"whitespace-nowrap rounded-lg px-4 py-2.5 text-sm font-semibold transition "+(tab===x.id?"bg-[#C45B68] text-white":"text-slate-500 hover:bg-slate-50 hover:text-slate-900")}>{x.label}</button>)}</nav>
   {tab==="overview"&&<>
    <section className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Stat label="资产总市值" value={money(total)} note={activeAssets.length+" 项资产记录"}/><Stat label="负债余额" value={money(liabilities)} note="贷款及其他负债"/><Stat label="净资产" value={money(netWorth)} note="总资产减去负债" positive={netWorth>=0}/><Stat label="累计投资损益" value={money(totalPnl)} note={"收益率 "+pct(returnPct)+" · 成本 "+money(cost)} positive={totalPnl>=0}/></section>
    <section className={card+" mt-4"}>
     <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-semibold text-slate-900">每日估值</h2><p className="mt-1 text-xs text-slate-400">后台每天 09:30（北京时间）自动更新支持的行情并生成净资产快照；进入页面也可手动刷新</p></div><span className="rounded-full bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-600">{refreshing?"正在更新行情": "估值日期 "+dateToday()}</span></div>
     <div className="mt-4 grid gap-3 sm:grid-cols-3"><div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">今日总资产估值</p><p className="mt-1 text-xl font-semibold tabular-nums text-slate-900">{money(total)}</p></div><div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">可自动查询的市场资产</p><p className="mt-1 text-xl font-semibold tabular-nums text-slate-900">{assets.filter(a=>!a.archived&&a.ticker&&["fund","stock","etf"].includes(a.asset_type)).length} 项</p></div><div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">有估值时间的资产</p><p className="mt-1 text-xl font-semibold tabular-nums text-slate-900">{assets.filter(a=>!a.archived&&a.price_as_of).length}/{assets.filter(a=>!a.archived).length} 项</p></div></div>
     <details className="mt-3 rounded-xl bg-slate-50 px-3 py-2"><summary className="cursor-pointer text-xs font-semibold text-slate-600">查看自动估值范围与数据口径</summary><p className="mt-2 text-xs leading-5 text-slate-500">自动行情仅覆盖填写了有效代码的场外基金、股票及 ETF；银行存款、现金、债券、黄金、海外及其他资产需手动维护价格/汇率。基金净值以公开披露的最新净值为准，非实时盘中估值。后台任务会写入每日估值和执行日志；基金使用最新公布净值，股票/ETF 行情可能延迟。未配置后台密钥或未执行日志迁移时，定时任务不会正常运行。</p></details>
     <div className="mt-3 grid gap-3 border-t border-slate-100 pt-3 sm:grid-cols-3">
      <div><p className="text-xs text-slate-400">后台任务状态</p><p className="mt-1 text-sm font-semibold text-slate-800">{automationLabel}</p><p className="mt-1 text-[11px] text-slate-400">{automationStatus?.last_run?.completed_at?dateTime(automationStatus.last_run.completed_at):automationStatus?.job_log_error??"尚未读取到执行记录"}</p></div>
      <div><p className="text-xs text-slate-400">最近资产快照</p><p className="mt-1 text-sm font-semibold text-slate-800">{automationStatus?.latest_snapshot?.snapshot_date??"暂无快照"}</p><p className="mt-1 text-[11px] text-slate-400">{automationStatus?.latest_snapshot?.data_status==="complete"?"数据完整":automationStatus?.latest_snapshot?.data_status==="stale"?"存在过期估值":automationStatus?.latest_snapshot?.data_status==="partial"?"部分资产缺少估值":"等待快照"}</p></div>
      <div><p className="text-xs text-slate-400">行情覆盖情况</p><p className="mt-1 text-sm font-semibold text-slate-800">{automationStatus?.quote_summary?.priced_assets??0}/{automationStatus?.quote_summary?.supported_assets??0} 项有有效行情</p><p className="mt-1 text-[11px] text-slate-400">最新报价时间：{dateTime(automationStatus?.quote_summary?.latest_price_as_of??null)}</p></div>
     </div>
    </section>
    <section className="mt-5 grid gap-4 xl:grid-cols-[1.4fr_1fr]"><div className={card}><div className="flex items-center justify-between"><div><h2 className="font-semibold text-slate-900">资产配置</h2><p className="mt-1 text-xs text-slate-400">按当前估值计算；没有报价的资产可能低估总资产</p></div><button className="text-xs font-semibold text-rose-600" onClick={()=>{setTab("analysis");setAnalysisView("portfolio");}}>查看组合分析 →</button></div>{allocation.length? <div className="mt-5 space-y-4">{allocation.map(x=><div key={x.label}><div className="mb-1.5 flex justify-between text-sm"><span className="font-medium text-slate-700">{x.label}</span><span className="tabular-nums text-slate-600">{money(x.value)} · {x.weight.toFixed(1)}%</span></div><div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-[#C45B68]" style={{width:x.weight+"%"}}/></div></div>)}</div>:<div className="py-12 text-center text-sm text-slate-400">还没有资产记录。先添加你的第一项资产。</div>}</div>
     <div className={card}><div className="flex items-start justify-between gap-3"><div><h2 className="font-semibold text-slate-900">最近交易</h2><p className="mt-1 text-xs text-slate-400">所有资产变动都应进入账本</p></div><button className="text-xs font-semibold text-rose-600" onClick={()=>setTab("ledger")}>全部流水 →</button></div><div className="mt-3 divide-y divide-slate-100">{recent.length?recent.map(t=><div key={t.id} className="flex items-center justify-between gap-3 py-3"><div><p className="text-sm font-medium text-slate-800">{assets.find(a=>a.id===t.asset_id)?.name??"资产"}</p><p className="mt-1 text-xs text-slate-400">{TX_TYPES.find(x=>x.value===t.transaction_type)?.label} · {t.trade_date}</p></div><p className="text-sm font-semibold tabular-nums text-slate-700">{money(n(t.amount)*(n(t.fx_rate)||1))}</p></div>):<p className="py-10 text-center text-sm text-slate-400">暂无交易记录</p>}</div><button onClick={()=>{setTab("ledger");beginNewTransaction();}} className="mt-2 w-full rounded-lg bg-slate-50 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-100">记一笔交易</button></div>
    </section>

   </>}
   {tab==="assets"&&<section className={card+" mt-5"}><div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Stat label="有效资产" value={String(activeAssets.length)} note="不含已归档资产"/><Stat label="资产总市值" value={money(total)} note="不含负债"/><Stat label="自动行情覆盖" value={autoQuoteAssets.length?pricedAutoQuoteAssets.length+"/"+autoQuoteAssets.length:"暂无代码资产"} note="有报价时间戳，不代表报价仍然新鲜"/><Stat label="估值待核对" value={String(missingPriceAssets.length)} note="缺少估值时间或当前单价为零"/></div><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-semibold text-slate-900">全部资产</h2><p className="mt-1 text-xs text-slate-400">跨币种资产按手动维护的人民币汇率折算；基金、股票、ETF 支持代码行情查询</p></div><button className={btn+" bg-[#C45B68] text-white"} onClick={()=>setShowAssetForm(v=>!v)}>＋ 添加资产</button></div><div className="mt-4"><input className={input+" max-w-sm"} value={filter} onChange={e=>setFilter(e.target.value)} placeholder="搜索资产名称或代码"/></div>
    {showAssetForm&&<div className="mt-4 rounded-xl border border-rose-100 bg-rose-50/40 p-4"><h3 className="font-semibold text-slate-900">新建资产及期初持仓</h3><div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><label className="text-xs text-slate-500">资产名称<input className={input+" mt-1"} value={assetForm.name} onChange={e=>setAssetForm({...assetForm,name:e.target.value})} placeholder="例如：沪深300ETF"/></label><label className="text-xs text-slate-500">资产类别<select className={input+" mt-1"} value={assetForm.asset_type} onChange={e=>setAssetForm({...assetForm,asset_type:e.target.value as AssetType,currentPrice:e.target.value==="cash"?"1":assetForm.currentPrice,unitCost:e.target.value==="cash"?"1":assetForm.unitCost})}>{TYPES.map(t=><option key={t.value} value={t.value}>{t.label}</option>)}</select></label><label className="text-xs text-slate-500">代码（可选）<input className={input+" mt-1"} value={assetForm.ticker} onChange={e=>setAssetForm({...assetForm,ticker:e.target.value})} placeholder="6位基金/股票代码"/></label><label className="text-xs text-slate-500">币种<select className={input+" mt-1"} value={assetForm.currency} onChange={e=>setAssetForm({...assetForm,currency:e.target.value})}><option>CNY</option><option>USD</option><option>HKD</option><option>JPY</option><option>EUR</option></select></label><label className="text-xs text-slate-500">兑人民币汇率<input className={input+" mt-1"} type="number" min="0.000001" step="any" value={assetForm.fxRate} onChange={e=>setAssetForm({...assetForm,fxRate:e.target.value})}/></label><label className="text-xs text-slate-500">当前持有数量<input className={input+" mt-1"} type="number" min="0" step="any" value={assetForm.quantity} onChange={e=>setAssetForm({...assetForm,quantity:e.target.value})} placeholder="没有持仓可填0"/></label><label className="text-xs text-slate-500">买入均价/单位成本<input className={input+" mt-1"} type="number" min="0" step="any" value={assetForm.unitCost} onChange={e=>setAssetForm({...assetForm,unitCost:e.target.value})} placeholder="初始成本"/></label><label className="text-xs text-slate-500">当前单价<input className={input+" mt-1"} type="number" min="0" step="any" disabled={assetForm.asset_type==="cash"} value={assetForm.asset_type==="cash"?"1":assetForm.currentPrice} onChange={e=>setAssetForm({...assetForm,currentPrice:e.target.value})} placeholder="留空则使用成本价"/></label><label className="text-xs text-slate-500">机构/平台<input className={input+" mt-1"} value={assetForm.institution} onChange={e=>setAssetForm({...assetForm,institution:e.target.value})} placeholder="例如：支付宝/银行"/></label></div><textarea className={input+" mt-3"} value={assetForm.notes} onChange={e=>setAssetForm({...assetForm,notes:e.target.value})} placeholder="备注（可选）"/><div className="mt-3 flex justify-end gap-2"><button className={btn+" border border-slate-200 bg-white"} onClick={()=>setShowAssetForm(false)}>取消</button><button className={btn+" bg-slate-900 text-white"} disabled={saving} onClick={()=>void createAsset()}>{saving?"保存中…":"保存资产"}</button></div></div>}
    <div className="mt-4 grid gap-3 md:hidden">
     {filtered.map(p=><article key={p.asset.id} className="rounded-2xl border border-slate-200 bg-white p-4">
      <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="truncate text-sm font-semibold text-slate-900">{p.asset.name}</p><p className="mt-1 text-xs text-slate-400">{TYPES.find(t=>t.value===p.asset.asset_type)?.label} · {p.asset.ticker??p.asset.institution??"—"} · {p.asset.currency}</p></div><div className="text-right"><p className="text-[10px] text-slate-400">当前市值</p><p className="mt-1 text-base font-semibold tabular-nums text-slate-900">{money(p.marketValue)}</p></div></div>
      <div className="mt-3 grid grid-cols-2 gap-2"><label className="text-[11px] text-slate-500">当前单价<input aria-label={p.asset.name+"当前单价"} className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-2 text-xs" type="number" min="0" step="any" disabled={p.asset.asset_type==="cash"} value={p.asset.asset_type==="cash"?"1":priceDrafts[p.asset.id]??String(p.asset.current_price)} onChange={e=>setPriceDrafts(old=>({...old,[p.asset.id]:e.target.value}))}/></label><label className="text-[11px] text-slate-500">兑人民币汇率<input aria-label={p.asset.name+"人民币汇率"} className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-2 text-xs" type="number" min="0.000001" step="any" value={fxDrafts[p.asset.id]??String(p.asset.fx_to_cny||1)} onChange={e=>setFxDrafts(old=>({...old,[p.asset.id]:e.target.value}))}/></label></div>
      <div className="mt-3 grid grid-cols-3 gap-2 border-t border-slate-100 pt-3 text-xs"><div><p className="text-[10px] text-slate-400">持有数量</p><p className="mt-1 font-medium tabular-nums">{p.quantity.toLocaleString("zh-CN",{maximumFractionDigits:6})}</p></div><div><p className="text-[10px] text-slate-400">累计成本</p><p className="mt-1 font-medium tabular-nums">{money(p.cost)}</p></div><div><p className="text-[10px] text-slate-400">浮动盈亏</p><p className={"mt-1 font-semibold tabular-nums "+tone(p.unrealized)}>{money(p.unrealized)}</p></div></div>
      <div className="mt-3 flex items-center justify-between gap-2"><p className="min-w-0 text-[10px] text-slate-400">{p.asset.price_source} · {dateTime(p.asset.price_as_of)}</p><button className="shrink-0 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white" onClick={()=>void updateManualPrice(p.asset)}>保存估值</button></div>
     </article>)}
     {filtered.length===0&&<p className="rounded-xl bg-slate-50 py-10 text-center text-sm text-slate-400">没有匹配资产</p>}
    </div>
    <div className="mt-4 hidden overflow-x-auto md:block"><table className="w-full min-w-[850px] text-left text-sm"><thead><tr className="border-b border-slate-200 text-xs text-slate-400"><th className="py-3">资产</th><th>类别</th><th>持有数量</th><th>当前单价</th><th>市值</th><th>累计成本</th><th>浮动盈亏</th><th>报价来源/时间</th></tr></thead><tbody>{filtered.map(p=><tr key={p.asset.id} className="border-b border-slate-100"><td className="py-3"><p className="font-semibold text-slate-800">{p.asset.name}</p><p className="text-xs text-slate-400">{p.asset.ticker??p.asset.institution??"—"} · {p.asset.currency}</p></td><td>{TYPES.find(t=>t.value===p.asset.asset_type)?.label}</td><td className="tabular-nums">{p.quantity.toLocaleString("zh-CN",{maximumFractionDigits:6})}</td><td><div className="flex items-center gap-1"><input aria-label={p.asset.name+"当前单价"} className="w-24 rounded-lg border border-slate-200 px-2 py-1 text-xs" type="number" min="0" step="any" disabled={p.asset.asset_type==="cash"} value={p.asset.asset_type==="cash"?"1":priceDrafts[p.asset.id]??String(p.asset.current_price)} onChange={e=>setPriceDrafts(old=>({...old,[p.asset.id]:e.target.value}))}/><input aria-label={p.asset.name+"人民币汇率"} title="兑人民币汇率" className="w-20 rounded-lg border border-slate-200 px-2 py-1 text-xs" type="number" min="0.000001" step="any" value={fxDrafts[p.asset.id]??String(p.asset.fx_to_cny||1)} onChange={e=>setFxDrafts(old=>({...old,[p.asset.id]:e.target.value}))}/><button className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50" onClick={()=>void updateManualPrice(p.asset)}>保存</button></div></td><td className="font-medium">{money(p.marketValue)}</td><td>{money(p.cost)}</td><td className={tone(p.unrealized)}>{money(p.unrealized)}</td><td><p className="text-xs text-slate-600">{p.asset.price_source}</p><p className="text-[10px] text-slate-400">{dateTime(p.asset.price_as_of)}</p></td></tr>)}</tbody></table>{filtered.length===0&&<p className="py-12 text-center text-sm text-slate-400">没有匹配资产</p>}</div>
   </section>}
   {tab==="ledger"&&<section className={card+" mt-5"}><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-semibold text-slate-900">交易账本</h2><p className="mt-1 text-xs text-slate-400">记录申赎、买卖、分红、费用，以及外部资金转入/转出；外部流水请关联现金资产</p></div><button className={btn+" bg-[#C45B68] text-white"} onClick={()=>beginNewTransaction()}>＋ 记一笔交易</button></div>
    <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Stat label="交易笔数" value={String(visibleTransactions.length)} note="不含自动现金结算分录"/><Stat label="累计外部净流入" value={money(externalIn-externalOut)} note={"转入 "+money(externalIn)+" · 转出 "+money(externalOut)}/><Stat label="分红及利息" value={money(incomeTotal)} note="按交易日汇率折算"/><Stat label="费用支出" value={money(feeTotal)} note="含单笔手续费"/></div>
    <div className="mt-4 grid gap-2 sm:grid-cols-[1fr_220px]"><input className={input} value={ledgerSearch} onChange={e=>setLedgerSearch(e.target.value)} placeholder="搜索资产名称、备注或交易类型"/><select className={input} value={ledgerTypeFilter} onChange={e=>setLedgerTypeFilter(e.target.value as Tx["transaction_type"]|"ALL")}><option value="ALL">全部交易类型</option>{TX_TYPES.map(t=><option key={t.value} value={t.value}>{t.label}</option>)}</select></div>
    {showTxForm&&<div className="mt-4 rounded-xl border border-rose-100 bg-rose-50/40 p-4"><h3 className="font-semibold">{editingTxId?"编辑交易记录":"新增交易记录"}</h3><p className="mt-1 text-xs text-slate-500">买卖、分红和费用会自动同步现金账户结算；外部资金转入/转出只用于真实的账户外资金流。</p><div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3"><label className="text-xs text-slate-500">所属资产<select className={input+" mt-1"} value={txForm.asset_id} onChange={e=>{const selected=assets.find(a=>a.id===e.target.value);setTxForm({...txForm,asset_id:e.target.value,fx_rate:String(selected?.fx_to_cny??1)});}}><option value="">选择资产</option>{assets.filter(a=>!a.archived).map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label><label className="text-xs text-slate-500">交易类型<select className={input+" mt-1"} value={txForm.transaction_type} onChange={e=>setTxForm({...txForm,transaction_type:e.target.value as Tx["transaction_type"]})}>{TX_TYPES.map(t=><option key={t.value} value={t.value}>{t.label}</option>)}</select></label><label className="text-xs text-slate-500">交易日期<input className={input+" mt-1"} type="date" value={txForm.trade_date} onChange={e=>setTxForm({...txForm,trade_date:e.target.value})}/></label><label className="text-xs text-slate-500">数量<input className={input+" mt-1"} type="number" min="0" step="any" value={txForm.quantity} onChange={e=>setTxForm({...txForm,quantity:e.target.value})}/></label><label className="text-xs text-slate-500">成交单价<input className={input+" mt-1"} type="number" min="0" step="any" value={txForm.unit_price} onChange={e=>setTxForm({...txForm,unit_price:e.target.value})}/></label><label className="text-xs text-slate-500">成交金额（留空自动计算）<input className={input+" mt-1"} type="number" min="0" step="any" value={txForm.amount} onChange={e=>setTxForm({...txForm,amount:e.target.value})}/></label><label className="text-xs text-slate-500">手续费/费用<input className={input+" mt-1"} type="number" min="0" step="any" value={txForm.fee} onChange={e=>setTxForm({...txForm,fee:e.target.value})}/></label><label className="text-xs text-slate-500">交易日兑人民币汇率<input className={input+" mt-1"} type="number" min="0.000001" step="any" value={txForm.fx_rate} onChange={e=>setTxForm({...txForm,fx_rate:e.target.value})}/></label></div>{!["CASH_IN","CASH_OUT","ADJUSTMENT"].includes(txForm.transaction_type)&&assets.find(a=>a.id===txForm.asset_id)?.asset_type!=="cash"&&<div className="mt-3 grid gap-3 rounded-xl border border-slate-200 bg-white p-3 sm:grid-cols-2"><label className="text-xs text-slate-500">现金结算账户<select className={input+" mt-1"} value={settlementAssetId} onChange={e=>{const selected=cashAssets.find(a=>a.id===e.target.value);setSettlementAssetId(e.target.value);setSettlementFxRate(String(selected?.fx_to_cny??1));}}><option value="">选择现金账户</option>{cashAssets.map(a=><option key={a.id} value={a.id}>{a.name}（{a.currency}）</option>)}</select></label><label className="text-xs text-slate-500">结算日兑人民币汇率<input className={input+" mt-1"} type="number" min="0.000001" step="any" value={settlementFxRate} onChange={e=>setSettlementFxRate(e.target.value)}/></label><p className="text-[11px] leading-5 text-slate-500 sm:col-span-2">买入/卖出、分红和费用会自动生成对应现金账户分录；内部结算不计入外部资金流。结算账户余额不足时会阻止保存。</p></div>}{(txForm.transaction_type==="CASH_IN"||txForm.transaction_type==="CASH_OUT")&&<p className="mt-2 text-xs text-amber-700">外部资金流水必须选择现金账户；请勿用它记录基金卖出或账户内部调仓。</p>}{!cashAssets.length&&["BUY","SELL","INCOME","FEE"].includes(txForm.transaction_type)&&assets.find(a=>a.id===txForm.asset_id)?.asset_type!=="cash"&&<p className="mt-2 text-xs text-amber-700">尚无现金结算账户。请先创建一个现金账户（单位价格固定为 1）。</p>}<input className={input+" mt-3"} value={txForm.note} onChange={e=>setTxForm({...txForm,note:e.target.value})} placeholder="交易备注"/><div className="mt-3 flex justify-end gap-2"><button className={btn+" border border-slate-200 bg-white"} onClick={()=>{setShowTxForm(false);setEditingTxId(null);}}>取消</button><button className={btn+" bg-slate-900 text-white"} disabled={saving} onClick={()=>void saveTransaction()}>{saving?"保存中…":editingTxId?"保存修改":"保存交易"}</button></div></div>}
    <div className="mt-4 grid gap-2 md:hidden">
     {filteredTransactions.map(t=><article key={t.id} className="rounded-xl border border-slate-200 bg-white p-3"><div className="flex items-start justify-between gap-3"><div><p className="text-sm font-semibold text-slate-800">{assets.find(a=>a.id===t.asset_id)?.name??"—"}</p><p className="mt-1 text-xs text-slate-400">{TX_TYPES.find(x=>x.value===t.transaction_type)?.label} · {t.trade_date}</p></div><p className="text-sm font-semibold tabular-nums text-slate-900">{money(n(t.amount)*(n(t.fx_rate)||1))}</p></div><div className="mt-3 flex flex-wrap justify-between gap-2 border-t border-slate-100 pt-2 text-[11px] text-slate-500"><span>数量 {n(t.quantity).toLocaleString("zh-CN",{maximumFractionDigits:6})}</span><span>单价 {localMoney(n(t.unit_price),assets.find(a=>a.id===t.asset_id)?.currency??"CNY")}</span><span>费用 {localMoney(n(t.fee),assets.find(a=>a.id===t.asset_id)?.currency??"CNY")}</span></div>{noteWithoutSettlement(t.note)&&<p className="mt-2 text-xs text-slate-400">{noteWithoutSettlement(t.note)}</p>}<div className="mt-3 flex justify-end gap-2"><button className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600" onClick={()=>startEditTransaction(t)}>编辑</button><button className="rounded-lg border border-rose-100 px-3 py-1.5 text-xs font-semibold text-rose-600" onClick={()=>void deleteTransaction(t)}>删除</button></div></article>)}
     {filteredTransactions.length===0&&<p className="rounded-xl bg-slate-50 py-10 text-center text-sm text-slate-400">{transactions.length===0?"暂无交易流水。添加资产时可同时录入期初持仓。":"没有匹配的交易记录。"}</p>}
    </div>
    <div className="mt-4 hidden overflow-x-auto md:block"><table className="w-full min-w-[780px] text-left text-sm"><thead><tr className="border-b border-slate-200 text-xs text-slate-400"><th className="py-3">日期</th><th>资产</th><th>类型</th><th>数量</th><th>单价</th><th>金额</th><th>费用</th><th>备注</th><th>操作</th></tr></thead><tbody>{filteredTransactions.map(t=><tr key={t.id} className="border-b border-slate-100"><td className="py-3">{t.trade_date}</td><td>{assets.find(a=>a.id===t.asset_id)?.name??"—"}</td><td>{TX_TYPES.find(x=>x.value===t.transaction_type)?.label}</td><td>{n(t.quantity).toLocaleString("zh-CN",{maximumFractionDigits:6})}</td><td>{localMoney(n(t.unit_price),assets.find(a=>a.id===t.asset_id)?.currency??"CNY")}</td><td>{localMoney(n(t.amount),assets.find(a=>a.id===t.asset_id)?.currency??"CNY")}</td><td>{localMoney(n(t.fee),assets.find(a=>a.id===t.asset_id)?.currency??"CNY")}</td><td className="max-w-[160px] truncate text-xs text-slate-500">{noteWithoutSettlement(t.note)||"—"}</td><td><div className="flex gap-2"><button className="text-xs font-semibold text-slate-600" onClick={()=>startEditTransaction(t)}>编辑</button><button className="text-xs font-semibold text-rose-600" onClick={()=>void deleteTransaction(t)}>删除</button></div></td></tr>)}</tbody></table>{filteredTransactions.length===0&&<p className="py-12 text-center text-sm text-slate-400">{transactions.length===0?"暂无交易流水。添加资产时可同时录入期初持仓。":"没有匹配的交易记录。"}</p>}</div>
   </section>}
   {tab==="analysis"&&<>
    <nav className="mt-5 flex gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1">
     {([{id:"portfolio",label:"组合结构与风险"},{id:"performance",label:"历史绩效"},{id:"quality",label:"数据质量"}] as const).map(x=><button type="button" key={x.id} onClick={()=>setAnalysisView(x.id)} aria-pressed={analysisView===x.id} className={"whitespace-nowrap rounded-lg px-4 py-2.5 text-sm font-semibold transition "+(analysisView===x.id?"bg-[#C45B68] text-white":"text-slate-500 hover:bg-slate-50 hover:text-slate-900")}>{x.label}</button>)}
    </nav>
    {analysisView==="portfolio"&&<>
     <section className="mt-5 grid gap-3 sm:grid-cols-3"><Stat label="最大单项资产占比" value={total>0?topPositionWeight.toFixed(1)+"%":"—"} note={topPosition?.asset.name??"暂无有效资产"}/><Stat label="自动行情覆盖" value={autoQuoteAssets.length?pricedAutoQuoteAssets.length+"/"+autoQuoteAssets.length:"暂无代码资产"} note="基金、股票及 ETF"/><Stat label="估值待核对" value={String(missingPriceAssets.length)} note="缺少时间戳或单价为零"/></section>
     <section className="mt-5 grid gap-4 xl:grid-cols-2"><div className={card}><h2 className="font-semibold text-slate-900">资产配置与集中度</h2><p className="mt-1 text-xs text-slate-400">根据当前市值计算，现金及投资资产纳入总资产，负债单独核算</p><div className="mt-4 space-y-4">{allocation.map(x=><div key={x.label}><div className="flex justify-between text-sm"><span>{x.label}</span><b>{x.weight.toFixed(2)}%</b></div><div className="mt-1 h-2 rounded-full bg-slate-100"><div className="h-2 rounded-full bg-[#C45B68]" style={{width:x.weight+"%"}}/></div></div>)}</div></div><div className={card}><h2 className="font-semibold text-slate-900">风险提示</h2><div className="mt-4 space-y-3 text-sm">{(total<=0?["尚无有效资产估值，无法计算组合风险。"]: [Math.max(0,...positions.filter(p=>p.asset.asset_type!=="liability").map(p=>p.marketValue))/total>0.5?"单项资产占比超过50%，存在明显集中度风险。":"单项资产集中度未超过50%。",(allocation.find(x=>x.label==="场外基金")?.weight??0)>0?"基金资产需要进一步穿透底层行业与个股暴露。":"当前未识别到场外基金配置。",positions.some(p=>!p.asset.price_as_of)?"部分资产缺少报价时间戳，组合市值可能不完整。":"所有资产均有报价时间戳；仍需关注来源时效。",positions.some(p=>p.quantity<0)?"存在负持仓，请核对交易流水。":"未发现负持仓数量。"]).map((x,i)=><p key={i} className="rounded-xl bg-slate-50 p-3 text-slate-600">{x}</p>)}</div><p className="mt-4 text-xs leading-5 text-slate-400">本页为账本核算和规则型风险提示，不构成收益保证或自动交易指令。夏普、波动率、最大回撤和资金加权收益率需要连续历史估值及完整外部现金流数据后再计算。</p></div></section>
    </>}
    {analysisView==="performance"&&<WealthAnalytics userId={userId}/>}
    {analysisView==="quality"&&<WealthDataQuality userId={userId} assets={assets} transactions={transactions} refreshKey={snapshotVersion}/>}
   </>}
   <footer className="mt-6 flex flex-wrap justify-between gap-2 text-[11px] text-slate-400"><span>WeiS Private Wealth · Ledger v1.1</span><span>跨币种折算使用手动汇率；请在交易日录入当日汇率，避免收益核算失真。</span></footer>
  </div>
 </main>;
}
