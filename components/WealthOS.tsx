"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "../lib/supabase";
import WealthAnalytics from "./WealthAnalytics";
import MarketRotation from "./MarketRotation";
import WealthDataQuality from "./WealthDataQuality";
import WealthAutomationStatus from "./WealthAutomationStatus";
import { calculateAssetPosition } from "../lib/wealth-calculations";
import { formatMarketTime, inferMarketRegionFromCurrency, isMarketTradingNow, marketLocalDate, MARKET_SCHEDULES, type MarketRegion } from "../lib/wealth-market-scheduler";
import { calculateConcentration, calculateStressTest, STRESS_SCENARIOS, type StressShockSet } from "../lib/wealth-risk";
import { buildGoalFundingPlan } from "../lib/wealth-goals";
import { buildGoalAssetFunding } from "../lib/wealth-goal-assets";
import { buildGoalContributionSummary, calculateGoalCurrentAmount } from "../lib/wealth-goal-contributions";
import { buildCashflowSummary, CASHFLOW_EXPENSE_CATEGORIES, CASHFLOW_INCOME_CATEGORIES } from "../lib/wealth-cashflow";
import {
  ALLOCATION_CLASSES, ALLOCATION_PRESETS, buildNewMoneyAllocationPlan, calculateAllocation, compoundValue,
  emergencyCoverageMonths, inferAllocationClass, normalizeTargets, portfolioHealth,
  type AllocationClass
} from "../lib/wealth-os";

type View = "overview" | "portfolio" | "planning" | "assets" | "ledger" | "cashflow" | "research" | "performance" | "risk" | "rotation";
type AssetType = "cash" | "deposit" | "fund" | "stock" | "etf" | "bond" | "gold" | "overseas" | "crypto" | "liability" | "other";
type Asset = { id:string; name:string; asset_type:AssetType; allocation_class?:AllocationClass; market_region?:MarketRegion; ticker:string|null; currency:string; fx_to_cny:number; current_price:number; price_source:string; price_as_of:string|null; institution:string|null; notes:string|null; archived:boolean };
type TxType = "BUY" | "SELL" | "INCOME" | "FEE" | "ADJUSTMENT" | "CASH_IN" | "CASH_OUT";
type Tx = { id:string; asset_id:string; transaction_type:TxType; trade_date:string; created_at?:string|null; quantity:number; unit_price:number; amount:number; fee:number; fx_rate:number; note:string|null };
type CashflowType = "income" | "expense";
type Cashflow = { id:string; flow_type:CashflowType; category:string; amount:number; currency:string; fx_to_cny:number; flow_date:string; note:string|null; created_at?:string|null };
type CashflowReview = { month_start:string; reviewed_at:string };
type Position = { asset:Asset; quantity:number; cost:number; marketValue:number; unrealized:number; realized:number; returnPct:number|null; lastTrade:string|null };
type RiskLevel = "cautious" | "balanced" | "growth" | "aggressive";
type Profile = { risk_level:RiskLevel; investment_horizon_years:number; monthly_income:number; monthly_expenses:number; monthly_contribution:number; contribution_source:"manual"|"cashflow_3m"; cashflow_buffer_pct:number; emergency_months:number; expected_annual_return:number; inflation_rate:number; target_allocation:Record<AllocationClass,number> };
type Goal = { id:string; name:string; category:string; target_amount:number; current_amount:number; monthly_contribution:number; target_date:string; priority:number; status:string; funding_mode:"manual"|"linked_assets"; settled_amount?:number|string|null; completed_at?:string|null };
type GoalContribution = { id:string; user_id:string; goal_id:string; flow_type:"contribution"|"withdrawal"; contribution_date:string; amount_cny:number|string; asset_id:string|null; transaction_id:string|null; note:string|null; created_at?:string };
type GoalAssetLink = { id:string; user_id:string; goal_id:string; asset_id:string; allocation_pct:number; created_at?:string; updated_at?:string };
type SavedPlan = { id:string; title:string; status:string; portfolio_value:number; recommendations:any[]; created_at:string };
type SearchResult = { code:string; name:string; kind:"stock"|"fund" };
type Quote = { code:string; name:string; kind:"stock"|"fund"; price:number|null; change:number|null; time:string|null; source:string; valuation_type?:"intraday"|"estimated_nav"|"official_nav"|"close" };
type HistoryPoint = { date:string; close:number };
const today = () => new Date().toLocaleDateString("sv-SE",{timeZone:"Asia/Shanghai"});
const num = (value:unknown) => Number.isFinite(Number(value)) ? Number(value) : 0;
const money = (value:number) => "¥" + value.toLocaleString("zh-CN",{minimumFractionDigits:2,maximumFractionDigits:2});
const percent = (value:number|null|undefined) => value == null || !Number.isFinite(value) ? "—" : (value > 0 ? "+" : "") + value.toFixed(2) + "%";
const dateLabel = (value:string|null|undefined) => value ? new Date(value).toLocaleDateString("zh-CN",{timeZone:"Asia/Shanghai"}) : "时间未提供";
const input = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none transition focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100";
const button = "inline-flex items-center justify-center rounded-xl px-4 py-2.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50";
const card = "rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_8px_28px_rgba(15,23,42,.035)]";
const assetTypes:{value:AssetType;label:string}[] = [
 {value:"cash",label:"现金"}, {value:"deposit",label:"存款/理财"}, {value:"fund",label:"场外基金"},
 {value:"stock",label:"股票"}, {value:"etf",label:"ETF"}, {value:"bond",label:"债券"},
 {value:"gold",label:"黄金/商品"}, {value:"overseas",label:"海外资产"}, {value:"crypto",label:"数字资产"},
 {value:"liability",label:"负债/贷款"}, {value:"other",label:"其他"}
];
const transactionTypes:{value:TxType;label:string}[] = [
 {value:"BUY",label:"买入/申购"}, {value:"SELL",label:"卖出/赎回"}, {value:"INCOME",label:"分红/利息"},
 {value:"FEE",label:"手续费/费用"}, {value:"CASH_IN",label:"外部资金转入"}, {value:"CASH_OUT",label:"外部资金转出"},
 {value:"ADJUSTMENT",label:"份额/余额调整"}
];
const defaultProfile = ():Profile => ({
 risk_level:"balanced", investment_horizon_years:10, monthly_income:0, monthly_expenses:0,
 monthly_contribution:0, contribution_source:"manual", cashflow_buffer_pct:20, emergency_months:6, expected_annual_return:0.06, inflation_rate:0.02,
 target_allocation:{...ALLOCATION_PRESETS.balanced}
});
const SETTLEMENT_MARKER = "[[WEIS_SETTLEMENT:";
function settlementMeta(note:string|null) {
 if(!note)return null;
 const start=note.lastIndexOf(SETTLEMENT_MARKER);
 if(start<0)return null;
 const [groupId,leg]=note.slice(start+SETTLEMENT_MARKER.length).split("]]")[0].split(":");
 return groupId && (leg==="PRIMARY"||leg==="CASH") ? {groupId,leg} : null;
}
function cleanNote(note:string|null) {
 if(!note)return "";
 const start=note.lastIndexOf(SETTLEMENT_MARKER);
 return (start<0?note:note.slice(0,start)).trim();
}
function Metric({label,value,detail,accent}:{label:string;value:string;detail?:string;accent?:string}) {
 return <div className="rounded-2xl border border-slate-200 bg-white p-4">
  <p className="text-xs font-medium text-slate-500">{label}</p>
  <p className={"mt-2 text-2xl font-semibold tracking-tight tabular-nums "+(accent||"text-slate-950")}>{value}</p>
  {detail&&<p className="mt-1 text-[11px] leading-5 text-slate-400">{detail}</p>}
 </div>;
}
function SectionTitle({eyebrow,title,description,action}:{eyebrow?:string;title:string;description?:string;action?:ReactNode}) {
 return <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
  <div>{eyebrow&&<p className="text-[10px] font-bold uppercase tracking-[.18em] text-indigo-500">{eyebrow}</p>}
   <h2 className="mt-1 text-lg font-semibold tracking-tight text-slate-950">{title}</h2>
   {description&&<p className="mt-1 text-xs leading-5 text-slate-500">{description}</p>}
  </div>{action}
 </div>;
}
function EmptyState({title,detail,action}:{title:string;detail:string;action?:React.ReactNode}) {
 return <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 px-6 py-10 text-center">
  <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-white text-xl text-indigo-500 shadow-sm">＋</div>
  <p className="mt-3 text-sm font-semibold text-slate-800">{title}</p>
  <p className="mx-auto mt-2 max-w-lg text-xs leading-6 text-slate-500">{detail}</p>
  {action&&<div className="mt-4">{action}</div>}
 </div>;
}
function MiniLine({values}:{values:number[]}) {
 if(values.length<2)return <div className="flex h-36 items-center justify-center rounded-xl bg-slate-50 text-xs text-slate-400">保存至少两期资产快照后显示净资产趋势</div>;
 const min=Math.min(...values),max=Math.max(...values),range=max-min||1;
 const points=values.map((value,index)=>(index/(values.length-1)*100)+","+(94-(value-min)/range*78)).join(" ");
 return <svg viewBox="0 0 100 100" className="h-36 w-full overflow-visible" preserveAspectRatio="none" role="img" aria-label="净资产历史趋势">
  <defs><linearGradient id="wealthArea" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#6366f1" stopOpacity=".20"/><stop offset="100%" stopColor="#6366f1" stopOpacity="0"/></linearGradient></defs>
  <polygon points={"0,100 "+points+" 100,100"} fill="url(#wealthArea)"/>
  <polyline points={points} fill="none" stroke="#6366f1" strokeWidth="1.8" vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round"/>
 </svg>;
}
function allocationLabel(key:string) {
 return ALLOCATION_CLASSES.find((item)=>item.key===key)?.label || key;
}
async function fetchAllPages<T>(queryPage: (from: number, to: number) => any): Promise<{ data: T[] | null; error: any }> {
 const rows: T[] = [];
 const pageSize = 500;
 for (let offset = 0; offset < 1000000; offset += pageSize) {
  const { data, error } = await queryPage(offset, offset + pageSize - 1);
  if (error) return { data: null, error };
  const page = (data ?? []) as T[];
  rows.push(...page);
  if (page.length < pageSize) break;
 }
 return { data: rows, error: null };
}

export default function WealthOS() {
 const router=useRouter();
 const [view,setView]=useState<View>("overview");
 const [userId,setUserId]=useState("");
 const [loading,setLoading]=useState(true);
 const [saving,setSaving]=useState(false);
 const [refreshing,setRefreshing]=useState(false);
 const [legacyImporting,setLegacyImporting]=useState(false);
 const [coreReady,setCoreReady]=useState(false);
 const [extensionsReady,setExtensionsReady]=useState(false);
 const [message,setMessage]=useState("");
 const [qualityRefreshKey,setQualityRefreshKey]=useState(0);
 const [assets,setAssets]=useState<Asset[]>([]);
 const [transactions,setTransactions]=useState<Tx[]>([]);
 const [cashflows,setCashflows]=useState<Cashflow[]>([]);
 const [cashflowReviews,setCashflowReviews]=useState<CashflowReview[]>([]);
 const [cashflowReady,setCashflowReady]=useState(false);
 const [snapshots,setSnapshots]=useState<{snapshot_date:string;net_worth:number;data_status:string}[]>([]);
 const [profile,setProfile]=useState<Profile>(defaultProfile());
 const [goals,setGoals]=useState<Goal[]>([]);
 const [goalAssetLinks,setGoalAssetLinks]=useState<GoalAssetLink[]>([]);
 const [goalContributions,setGoalContributions]=useState<GoalContribution[]>([]);
 const [goalLedgerReady,setGoalLedgerReady]=useState(false);
 const [goalContributionOpenFor,setGoalContributionOpenFor]=useState<string|null>(null);
 const [goalContributionDraft,setGoalContributionDraft]=useState({flow_type:"contribution" as "contribution"|"withdrawal",contribution_date:today(),amount_cny:"",asset_id:"",transaction_id:"",note:""});
 const [goalLinksReady,setGoalLinksReady]=useState(false);
 const [goalLinkOpenFor,setGoalLinkOpenFor]=useState<string|null>(null);
 const [goalLinkDraft,setGoalLinkDraft]=useState({asset_id:"",allocation_pct:"100"});
 const [savedPlans,setSavedPlans]=useState<SavedPlan[]>([]);
 const [showAssetForm,setShowAssetForm]=useState(false);
 const [showTransactionForm,setShowTransactionForm]=useState(false);
 const [showGoalForm,setShowGoalForm]=useState(false);
 const [showCashflowForm,setShowCashflowForm]=useState(false);
 const [assetFilter,setAssetFilter]=useState("");
 const [ledgerFilter,setLedgerFilter]=useState("ALL");
 const [cashflowFilter,setCashflowFilter]=useState("ALL");
 const [assetForm,setAssetForm]=useState({name:"",asset_type:"fund" as AssetType,allocation_class:"domestic_equity" as AllocationClass,market_region:"CN" as MarketRegion,ticker:"",currency:"CNY",fx_to_cny:"1",quantity:"",unit_cost:"",current_price:"",institution:"",notes:""});
 const [txForm,setTxForm]=useState({asset_id:"",transaction_type:"BUY" as TxType,trade_date:today(),quantity:"",unit_price:"",amount:"",fee:"0",fx_rate:"1",cash_asset_id:"",cash_fx_rate:"1",note:""});
 const [goalForm,setGoalForm]=useState({name:"",category:"general",target_amount:"",current_amount:"0",monthly_contribution:"0",target_date:"",priority:"2"});
 const [cashflowForm,setCashflowForm]=useState({flow_type:"expense" as CashflowType,category:"housing",flow_date:today(),amount:"",currency:"CNY",fx_to_cny:"1",note:""});
 const [searchQuery,setSearchQuery]=useState("");
 const [searchResults,setSearchResults]=useState<SearchResult[]>([]);
 const [searching,setSearching]=useState(false);
 const [selectedInstrument,setSelectedInstrument]=useState<SearchResult|null>(null);
 const [instrumentQuote,setInstrumentQuote]=useState<Quote|null>(null);
 const [instrumentHistory,setInstrumentHistory]=useState<HistoryPoint[]>([]);
 const [researchError,setResearchError]=useState("");
 const [historyLoading,setHistoryLoading]=useState(false);
 const [stressScenarioId,setStressScenarioId]=useState(STRESS_SCENARIOS[0].id);
 const [stressShockInputs,setStressShockInputs]=useState<Record<AllocationClass,string>>(Object.fromEntries(ALLOCATION_CLASSES.map(({key})=>[key,String(STRESS_SCENARIOS[0].shocks[key])])) as Record<AllocationClass,string>);

 const load=useCallback(async()=>{
  setLoading(true);
  const {data:{user},error:authError}=await supabase.auth.getUser();
  if(authError||!user){router.replace("/login");return;}
  setUserId(user.id);
const [assetResult,txResult,snapshotResult,profileResult,goalResult,planResult,cashflowResult,cashflowReviewResult,goalLinkResult,goalContributionResult]=await Promise.all([
   fetchAllPages<Asset>((from,to)=>supabase.from("wealth_assets").select("*").eq("user_id",user.id).order("created_at",{ascending:false}).order("id",{ascending:false}).range(from,to)),
   fetchAllPages<Tx>((from,to)=>supabase.from("wealth_transactions").select("*").eq("user_id",user.id).order("trade_date",{ascending:true}).order("created_at",{ascending:true}).order("id",{ascending:true}).range(from,to)),
   supabase.from("wealth_daily_snapshots").select("snapshot_date,net_worth,data_status").eq("user_id",user.id).order("snapshot_date",{ascending:true}).limit(180),
   supabase.from("wealth_strategy_profiles").select("*").eq("user_id",user.id).maybeSingle(),
   fetchAllPages<Goal>((from,to)=>supabase.from("wealth_goals").select("*").eq("user_id",user.id).order("target_date",{ascending:true}).order("id",{ascending:true}).range(from,to)),
   supabase.from("wealth_rebalance_plans").select("id,title,status,portfolio_value,recommendations,created_at").eq("user_id",user.id).order("created_at",{ascending:false}).limit(5),
   fetchAllPages<Cashflow>((from,to)=>supabase.from("wealth_cashflows").select("*").eq("user_id",user.id).order("flow_date",{ascending:false}).order("created_at",{ascending:false}).order("id",{ascending:false}).range(from,to)),
   fetchAllPages<CashflowReview>((from,to)=>supabase.from("wealth_cashflow_monthly_reviews").select("month_start,reviewed_at").eq("user_id",user.id).order("month_start",{ascending:false}).range(from,to)),
   fetchAllPages<GoalAssetLink>((from,to)=>supabase.from("wealth_goal_asset_links").select("*").eq("user_id",user.id).order("created_at",{ascending:true}).order("id",{ascending:true}).range(from,to)),
   fetchAllPages<GoalContribution>((from,to)=>supabase.from("wealth_goal_contributions").select("*").eq("user_id",user.id).order("contribution_date",{ascending:false}).order("created_at",{ascending:false}).order("id",{ascending:false}).range(from,to))
  ]);
  if(assetResult.error||txResult.error){
   setCoreReady(false);
   setMessage("核心资产账本尚未初始化。请先执行仓库中的 wealth core 数据库迁移，再刷新页面。");
   setAssets([]);setTransactions([]);
  }else{
   setCoreReady(true);
   setAssets((assetResult.data??[]) as Asset[]);
   setTransactions((txResult.data??[]) as Tx[]);
  }
  setSnapshots(snapshotResult.error?[]:(snapshotResult.data??[]) as {snapshot_date:string;net_worth:number;data_status:string}[]);
  const cashflowTablesReady=!cashflowResult.error&&!cashflowReviewResult.error;
  setCashflowReady(cashflowTablesReady);
  setCashflows(cashflowResult.error?[]:(cashflowResult.data??[]) as Cashflow[]);
  setCashflowReviews(cashflowReviewResult.error?[]:(cashflowReviewResult.data??[]) as CashflowReview[]);
   setGoalLinksReady(!goalLinkResult.error);
   setGoalAssetLinks(goalLinkResult.error?[]:(goalLinkResult.data??[]) as GoalAssetLink[]);
    setGoalLedgerReady(!goalContributionResult.error);
    setGoalContributions(goalContributionResult.error?[]:(goalContributionResult.data??[]) as GoalContribution[]);
  const extrasOk=!profileResult.error&&!goalResult.error&&!planResult.error;
  setExtensionsReady(extrasOk);
  if(!extrasOk)setMessage("财富规划数据库尚未升级。资产账本可查看，但规划、目标和再平衡方案需要执行 202612170001_wealth_os.sql。");
  if(profileResult.data){
   const row=profileResult.data as any;
   setProfile({...defaultProfile(),...row,investment_horizon_years:num(row.investment_horizon_years),monthly_income:num(row.monthly_income),monthly_expenses:num(row.monthly_expenses),monthly_contribution:num(row.monthly_contribution),contribution_source:row.contribution_source==="cashflow_3m"?"cashflow_3m":"manual",cashflow_buffer_pct:Math.max(0,Math.min(50,num(row.cashflow_buffer_pct??20))),emergency_months:num(row.emergency_months),expected_annual_return:num(row.expected_annual_return),inflation_rate:num(row.inflation_rate),target_allocation:normalizeTargets(row.target_allocation||ALLOCATION_PRESETS.balanced)});
  }else setProfile(defaultProfile());
  setGoals(((goalResult.data??[]) as any[]).map((row)=>({...row,target_amount:num(row.target_amount),current_amount:num(row.current_amount),monthly_contribution:num(row.monthly_contribution),priority:num(row.priority),funding_mode:row.funding_mode==="linked_assets"?"linked_assets":"manual"})) as Goal[]);
  setSavedPlans(((planResult.data??[]) as any[]).map((row)=>({...row,portfolio_value:num(row.portfolio_value),recommendations:Array.isArray(row.recommendations)?row.recommendations:[]})) as SavedPlan[]);
  setQualityRefreshKey((value)=>value+1);
  setLoading(false);
 },[router]);
 useEffect(()=>{void load();},[load]);

 const positions=useMemo<Position[]>(()=>assets.filter((asset)=>!asset.archived).map((asset)=>({asset,...calculateAssetPosition(asset,transactions)})),[assets,transactions]);
  const asOfDate=today();
  const goalAssetFunding=useMemo(()=>buildGoalAssetFunding(goals,goalAssetLinks,positions.map((position)=>({id:position.asset.id,name:position.asset.name,asset_type:position.asset.asset_type,archived:position.asset.archived,market_value:position.marketValue}))),[goals,goalAssetLinks,positions]);
    const goalContributionSummaries=useMemo(()=>buildGoalContributionSummary(goals,goalContributions,asOfDate),[goals,goalContributions,asOfDate]);
    const goalContributionById=useMemo(()=>new Map(goalContributionSummaries.map((item)=>[item.goalId,item] as const)),[goalContributionSummaries]);
    const goalBalanceById=useMemo(()=>new Map(goalAssetFunding.goalBalances.map((item)=>{
     const goal=goals.find((row)=>row.id===item.goalId),summary=goalContributionById.get(item.goalId);
     const currentAmount=calculateGoalCurrentAmount({fundingMode:item.fundingMode,manualAmount:item.manualAmount,linkedAmount:item.linkedAmount,netContributions:summary?.netContributions??0,settledAmount:goal?.status==="completed"?goal.settled_amount:null});
     return [item.goalId,{...item,currentAmount}] as const;
    })),[goalAssetFunding,goalContributionById,goals]);
   const goalEligiblePositions=positions.filter((position)=>position.asset.asset_type!=="liability"&&position.marketValue>0&&num(position.asset.current_price)>0&&!!position.asset.price_as_of);
   const goalAssetAvailablePct=(assetId:string,goalId:string)=>Math.max(0,100-goalAssetLinks.filter((link)=>link.asset_id===assetId&&link.goal_id!==goalId).reduce((sum,link)=>sum+num(link.allocation_pct),0));
   const cashflowSummary=useMemo(()=>buildCashflowSummary(cashflows,cashflowReviews.map((item)=>item.month_start),asOfDate,profile.cashflow_buffer_pct),[cashflows,cashflowReviews,profile.cashflow_buffer_pct,asOfDate]);
  const cashflowAutoReady=cashflowReady&&cashflowSummary.autoSourceReady;
  const cashflowSourceActive=profile.contribution_source==="cashflow_3m";
  const effectiveMonthlyContribution=cashflowSourceActive?(cashflowAutoReady?cashflowSummary.safeMonthlyContribution:0):profile.monthly_contribution;
  const effectiveMonthlyIncome=cashflowSourceActive&&cashflowAutoReady?(cashflowSummary.averageMonthlyIncome??0):profile.monthly_income;
  const effectiveMonthlyExpenses=cashflowSourceActive&&cashflowAutoReady?(cashflowSummary.averageMonthlyExpense??0):profile.monthly_expenses;
 const totalAssets=positions.filter((p)=>p.asset.asset_type!=="liability").reduce((sum,p)=>sum+p.marketValue,0);
 const liabilities=positions.filter((p)=>p.asset.asset_type==="liability").reduce((sum,p)=>sum+p.marketValue,0);
 const netWorth=totalAssets-liabilities;
 const unpricedPositions=positions.filter((p)=>p.quantity>0&&(!p.asset.price_as_of||num(p.asset.current_price)<=0));
 const unpricedInvestments=unpricedPositions.filter((p)=>p.asset.asset_type!=="liability");
 const totalCost=positions.filter((p)=>p.asset.asset_type!=="liability").reduce((sum,p)=>sum+p.cost,0);
 const realized=positions.filter((p)=>p.asset.asset_type!=="liability").reduce((sum,p)=>sum+p.realized,0);
 const unrealized=positions.filter((p)=>p.asset.asset_type!=="liability").reduce((sum,p)=>sum+p.unrealized,0);
 const totalReturn=totalCost>0?(realized+unrealized)/totalCost*100:null;
 const cashValue=positions.filter((p)=>p.asset.asset_type==="cash").reduce((sum,p)=>sum+p.marketValue,0);
 const depositValue=positions.filter((p)=>p.asset.asset_type==="deposit").reduce((sum,p)=>sum+p.marketValue,0);
 const liquidValue=cashValue+depositValue;
 const allocationRows=useMemo(()=>calculateAllocation(positions,profile.target_allocation),[positions,profile.target_allocation]);
 const concentration=useMemo(()=>calculateConcentration(positions),[positions]);
 const stressShocks=useMemo(()=>Object.fromEntries(ALLOCATION_CLASSES.map(({key})=>[key,Number(stressShockInputs[key])])) as StressShockSet,[stressShockInputs]);
 const stressResult=useMemo(()=>calculateStressTest(positions,stressShocks),[positions,stressShocks]);
 const goalFundingPlan=useMemo(()=>buildGoalFundingPlan(goals.map((goal)=>({...goal,current_amount:goalBalanceById.get(goal.id)?.currentAmount??goal.current_amount})),effectiveMonthlyContribution,asOfDate),[goals,effectiveMonthlyContribution,goalBalanceById,asOfDate]);
 const committedGoalMonthlyBudget=goalFundingPlan.lines.reduce((sum,line)=>sum+Math.max(line.currentPlannedMonthly,line.recommendedMonthly),0);
 const monthlyInvestmentBudget=Math.max(0,effectiveMonthlyContribution-committedGoalMonthlyBudget);
 const newMoneyPlan=useMemo(()=>buildNewMoneyAllocationPlan(allocationRows,monthlyInvestmentBudget),[allocationRows,monthlyInvestmentBudget]);
 const goalFundingById=useMemo(()=>new Map(goalFundingPlan.lines.map((line)=>[line.id,line])),[goalFundingPlan]);
  const activeGoalMonthlyPlan=goals.filter((goal)=>goal.status==="active").reduce((sum,goal)=>sum+num(goal.monthly_contribution),0);
  const activeGoalMonthlyActual=goals.filter((goal)=>goal.status==="active").reduce((sum,goal)=>sum+(goalContributionById.get(goal.id)?.monthContributed??0),0);
  const activeGoalMonthlyRemaining=goals.filter((goal)=>goal.status==="active").reduce((sum,goal)=>sum+Math.max(0,num(goal.monthly_contribution)-(goalContributionById.get(goal.id)?.monthContributed??0)),0);
 const maxDrift=allocationRows.reduce((max,row)=>Math.max(max,Math.abs(row.differenceWeight)),0);
 const largestWeight=totalAssets>0?Math.max(0,...positions.filter((p)=>p.asset.asset_type!=="liability").map((p)=>p.marketValue/totalAssets)):0;
 const health=portfolioHealth({cash:liquidValue,monthlyExpenses:effectiveMonthlyExpenses,liabilities,assets:totalAssets,largestPosition:largestWeight,allocationDrift:maxDrift});
 const reserveMonths=emergencyCoverageMonths(liquidValue,effectiveMonthlyExpenses);
 const monthlySavingRate=effectiveMonthlyIncome>0?effectiveMonthlyContribution/effectiveMonthlyIncome*100:null;
 const currentMonth=today().slice(0,7);
 const monthIn=transactions.filter((t)=>t.transaction_type==="CASH_IN"&&t.trade_date.startsWith(currentMonth)).reduce((sum,t)=>sum+num(t.amount)*num(t.fx_rate||1),0);
 const monthOut=transactions.filter((t)=>t.transaction_type==="CASH_OUT"&&t.trade_date.startsWith(currentMonth)).reduce((sum,t)=>sum+num(t.amount)*num(t.fx_rate||1),0);
 const activeAssets=assets.filter((asset)=>!asset.archived);
 const cashAccounts=activeAssets.filter((asset)=>asset.asset_type==="cash");
 const visibleTransactions=transactions.filter((tx)=>!settlementMeta(tx.note)||settlementMeta(tx.note)?.leg==="PRIMARY");
 const filteredTransactions=[...visibleTransactions].filter((tx)=>ledgerFilter==="ALL"||tx.transaction_type===ledgerFilter).sort((a,b)=>b.trade_date.localeCompare(a.trade_date)||String(b.created_at??"").localeCompare(String(a.created_at??"")));
  const filteredCashflows=[...cashflows].filter((flow)=>cashflowFilter==="ALL"||flow.flow_type===cashflowFilter).sort((a,b)=>b.flow_date.localeCompare(a.flow_date)||String(b.created_at??"").localeCompare(String(a.created_at??"")));
 const filteredAssets=positions.filter((p)=>(p.asset.name+" "+(p.asset.ticker||"")).toLowerCase().includes(assetFilter.toLowerCase()));
 const recommendations=allocationRows.filter((row)=>Math.abs(row.differenceWeight)>=3&&Math.abs(row.difference)>=500).map((row)=>({...row,action:row.difference>0?"增加配置":"降低配置"}));
 const projectionYears=Math.max(1,profile.investment_horizon_years);
 const baseProjection=compoundValue(netWorth,effectiveMonthlyContribution,profile.expected_annual_return,projectionYears,profile.inflation_rate);
 const conservativeProjection=compoundValue(netWorth,effectiveMonthlyContribution,Math.max(-0.2,profile.expected_annual_return-0.02),projectionYears,profile.inflation_rate);
 const optimisticProjection=compoundValue(netWorth,effectiveMonthlyContribution,Math.min(0.3,profile.expected_annual_return+0.02),projectionYears,profile.inflation_rate);
 const latestSnapshot=snapshots.at(-1);
 const pendingActions=[
  ...(unpricedPositions.length?["有 "+unpricedPositions.length+" 项持仓缺少有效估值或报价时间"]:[]),
  ...(reserveMonths!==null&&reserveMonths<profile.emergency_months?["流动性储备低于个人设定目标"]:[]),
  ...(maxDrift>5?["组合配置偏离目标超过 5 个百分点"]:[]),
  ...(liabilities>0&&totalAssets>0&&liabilities/totalAssets>0.4?["负债比例偏高，建议复核偿债计划"]:[]),
   ...(cashflowSourceActive&&!cashflowAutoReady?["自动预算尚未启用：请补齐并核对最近三个完整月份的收支记录"]:[])
 ];

 function applyStressScenario(id:string) {
  const scenario=STRESS_SCENARIOS.find((item)=>item.id===id);
  if(!scenario)return;
  setStressScenarioId(id);setStressShockInputs(Object.fromEntries(ALLOCATION_CLASSES.map(({key})=>[key,String(scenario.shocks[key])])) as Record<AllocationClass,string>);
 }
 function updateAssetType(type:AssetType) {
  setAssetForm((old)=>({...old,asset_type:type,allocation_class:inferAllocationClass(type),current_price:type==="cash"?"1":old.current_price,unit_cost:type==="cash"?"1":old.unit_cost}));
 }
 async function updateMarketRegion(asset:Asset,region:MarketRegion) {
  if((asset.market_region||"CN")===region)return;
  const {error}=await supabase.from("wealth_assets").update({market_region:region,updated_at:new Date().toISOString()}).eq("id",asset.id).eq("user_id",userId);
  if(error){setMessage("更新资产市场地区失败："+error.message);return;}
  setMessage(asset.name+" 的行情/净值发布地区已调整为 "+(MARKET_SCHEDULES.find(item=>item.region===region)?.label||region)+"。");
  await load();
 }
 async function createAsset() {
  if(!userId||!assetForm.name.trim()){setMessage("请填写资产名称。");return;}
  const quantity=num(assetForm.quantity),unitCost=num(assetForm.unit_cost),price=assetForm.asset_type==="cash"?1:(assetForm.current_price===""?unitCost:num(assetForm.current_price)),fx=num(assetForm.fx_to_cny);
  if(quantity>0&&assetForm.asset_type!=="cash"&&unitCost<=0){setMessage("有持仓数量时必须填写真实单位成本；如暂时无法确认，请先以 0 数量建立观察资产。");return;}
  if(quantity<0||unitCost<0||price<0||fx<=0){setMessage("数量、成本、价格或汇率无效。");return;}
  if(assetForm.currency==="CNY"&&Math.abs(fx-1)>0.0001){setMessage("人民币资产汇率必须为 1。");return;}
  setSaving(true);setMessage("");
  const now=new Date().toISOString();
  const {data:asset,error}=await supabase.from("wealth_assets").insert({
   user_id:userId,name:assetForm.name.trim(),asset_type:assetForm.asset_type,allocation_class:assetForm.allocation_class,
   ticker:assetForm.ticker.trim()||null,market_region:assetForm.market_region,currency:assetForm.currency,fx_to_cny:fx,current_price:price,
   price_source:"manual-entry",price_as_of:assetForm.current_price!==""||assetForm.asset_type==="cash"?now:null,
   institution:assetForm.institution.trim()||null,notes:assetForm.notes.trim()||null
  }).select("*").single();
  if(error||!asset){setSaving(false);setMessage("创建资产失败："+(error?.message||"未知错误")+"。请确认已执行财富中心数据库升级。");return;}
  if(quantity>0){
   const {error:txError}=await supabase.from("wealth_transactions").insert({
    user_id:userId,asset_id:asset.id,transaction_type:"ADJUSTMENT",trade_date:today(),quantity,
    unit_price:assetForm.asset_type==="cash"?1:unitCost,amount:quantity*(assetForm.asset_type==="cash"?1:unitCost),
    fee:0,fx_rate:fx,note:"期初余额/持仓录入（不计作当期外部资金流）"
   });
   if(txError){await supabase.from("wealth_assets").delete().eq("id",asset.id).eq("user_id",userId);setSaving(false);setMessage("初始持仓写入失败，资产记录已回滚："+txError.message);return;}
  }
  setAssetForm({name:"",asset_type:"fund",allocation_class:"domestic_equity",market_region:"CN",ticker:"",currency:"CNY",fx_to_cny:"1",quantity:"",unit_cost:"",current_price:"",institution:"",notes:""});
  setShowAssetForm(false);setSaving(false);setMessage("资产已加入总账。初始余额按期初调整录入，不会被误算为本期新增投资。");await load();
 }
 function openTransaction(assetId?:string) {
  const cash=cashAccounts[0];
  setTxForm({asset_id:assetId||"",transaction_type:"BUY",trade_date:today(),quantity:"",unit_price:"",amount:"",fee:"0",fx_rate:"1",cash_asset_id:cash?.id||"",cash_fx_rate:String(cash?.fx_to_cny||1),note:""});
  setShowTransactionForm(true);
 }
 async function createTransaction() {
  const asset=activeAssets.find((item)=>item.id===txForm.asset_id);
  if(!asset){setMessage("请选择交易资产。");return;}
  const type=txForm.transaction_type,quantity=num(txForm.quantity),unitPrice=num(txForm.unit_price),fee=num(txForm.fee),fx=num(txForm.fx_rate);
  const cashAsset=cashAccounts.find((item)=>item.id===txForm.cash_asset_id);
  const amount=txForm.amount.trim()===""?quantity*unitPrice:num(txForm.amount);
  if(fx<=0||fee<0||amount<0||quantity<0||unitPrice<0){setMessage("交易金额、数量、费用或汇率无效。");return;}
  if(["BUY","SELL","ADJUSTMENT"].includes(type)&&quantity<=0){setMessage("该交易类型需要填写大于 0 的数量。");return;}
  if(["CASH_IN","CASH_OUT","INCOME","FEE"].includes(type)&&amount<=0){setMessage("资金流水、分红和费用金额必须大于 0。");return;}
  if((type==="CASH_IN"||type==="CASH_OUT")&&asset.asset_type!=="cash"){setMessage("外部资金转入/转出必须关联现金账户。");return;}
  if(asset.asset_type==="cash"&&(type==="BUY"||type==="SELL")){setMessage("现金账户请使用外部资金流水；投资买卖应关联具体投资资产。");return;}
  if(asset.currency==="CNY"&&Math.abs(fx-1)>0.0001){setMessage("人民币资产交易汇率必须为 1。");return;}
  const external=type==="CASH_IN"||type==="CASH_OUT";
  const needsSettlement=!external&&asset.asset_type!=="cash"&&["BUY","SELL","INCOME","FEE"].includes(type);
  if(needsSettlement&&!cashAsset){setMessage(cashAccounts.length?"请选择现金结算账户。":"请先添加现金账户，再录入投资交易。");return;}
  const existingBefore=transactions.filter((tx)=>tx.asset_id===asset.id&&tx.trade_date<=txForm.trade_date);
  const holdingBefore=calculateAssetPosition(asset,existingBefore).quantity;
  if((type==="BUY"||type==="SELL")&&amount<=0){setMessage("买入或卖出成交金额必须大于 0。");return;}
  if(type==="SELL"&&quantity>holdingBefore+1e-8){setMessage("卖出数量超过该交易日前的账面持仓。");return;}
  if(type==="CASH_OUT"){
   const available=calculateAssetPosition(asset,transactions.filter((tx)=>tx.asset_id===asset.id&&tx.trade_date<=txForm.trade_date)).quantity;
   if(amount+fee>available+1e-8){setMessage("现金转出金额及费用超过该交易日的可用余额。");return;}
  }
  if(asset.asset_type==="cash"&&type==="FEE"){
   const available=calculateAssetPosition(asset,transactions.filter((tx)=>tx.asset_id===asset.id&&tx.trade_date<=txForm.trade_date)).quantity;
   if(amount+fee>available+1e-8){setMessage("现金费用超过该交易日的可用余额。");return;}
  }
  if(asset.asset_type==="cash"&&type==="INCOME"&&amount<=fee){setMessage("现金利息扣除费用后必须大于 0。");return;}
  if(external&&fee>0){setMessage("外部资金流水暂不支持在同一笔中扣费，请单独记录费用。");return;}
  let cashLeg:any=null;
  if(needsSettlement&&cashAsset){
   const cashFx=num(txForm.cash_fx_rate);
   if(cashFx<=0||(cashAsset.currency==="CNY"&&Math.abs(cashFx-1)>0.0001)){setMessage("现金账户兑人民币汇率无效。");return;}
   let cashCny=0,direction:"in"|"out"="out";
   if(type==="BUY"){cashCny=(amount+fee)*fx;direction=asset.asset_type==="liability"?"in":"out";}
   if(type==="SELL"){cashCny=(amount-fee)*fx;direction=asset.asset_type==="liability"?"out":"in";}
   if(type==="INCOME"){cashCny=(amount-fee)*fx;direction="in";}
   if(type==="FEE"){cashCny=(amount+fee)*fx;direction="out";}
   const cashAmount=cashCny/cashFx;
   if(cashAmount<=0){setMessage("扣除费用后的结算金额必须大于 0。");return;}
   const cashBefore=transactions.filter((tx)=>tx.asset_id===cashAsset.id&&tx.trade_date<=txForm.trade_date);
   const cashBalance=calculateAssetPosition(cashAsset,cashBefore).quantity;
   if(direction==="out"&&cashAmount>cashBalance+1e-8){setMessage("现金账户在该交易日前余额不足，无法完成结算。");return;}
   const groupId=crypto.randomUUID();
   cashLeg={id:crypto.randomUUID(),user_id:userId,asset_id:cashAsset.id,transaction_type:direction==="in"?"BUY":"SELL",trade_date:txForm.trade_date,
    quantity:cashAmount,unit_price:1,amount:cashAmount,fee:0,fx_rate:cashFx,note:SETTLEMENT_MARKER+groupId+":CASH]]"};
  }
  const groupId=cashLeg?cashLeg.note.slice(SETTLEMENT_MARKER.length).split(":")[0]:null;
  const primaryNote=groupId?(txForm.note.trim()?txForm.note.trim()+"\n":"")+SETTLEMENT_MARKER+groupId+":PRIMARY]]":txForm.note.trim()||null;
  const primary={user_id:userId,asset_id:asset.id,transaction_type:type,trade_date:txForm.trade_date,quantity,
   unit_price:unitPrice,amount,fee,fx_rate:fx,note:primaryNote};
  setSaving(true);setMessage("");
  const {error}=await supabase.from("wealth_transactions").insert(cashLeg?[primary,cashLeg]:primary);
  setSaving(false);
  if(error){setMessage("交易保存失败："+error.message);return;}
  setShowTransactionForm(false);setMessage("交易已入账"+(cashLeg?"，现金结算分录已同步生成。":"。"));await load();
 }
 async function deleteTransaction(tx:Tx) {
  if(goalContributions.some((item)=>item.transaction_id===tx.id)){setMessage("这笔交易已被财务目标流水引用。请先删除对应的目标资金归属记录，再删除原交易；原交易不会因删除归属记录而自动删除。");return;}
  if(!window.confirm("确定删除这笔交易？关联的现金结算分录会一并删除，历史核算将重新计算。"))return;
  const meta=settlementMeta(tx.note);
  const pair=meta?transactions.find((row)=>settlementMeta(row.note)?.groupId===meta.groupId&&settlementMeta(row.note)?.leg==="CASH"):undefined;
  const ids=[tx.id,...(pair?[pair.id]:[])];
  const {error}=await supabase.from("wealth_transactions").delete().in("id",ids).eq("user_id",userId);
  if(error){setMessage("删除失败："+error.message);return;}
  setMessage("交易及其关联结算记录已删除。");await load();
 }
 async function createCashflow() {
   if(!cashflowReady){setMessage("请先执行 202612180001_wealth_cashflow.sql 数据库升级。");return;}
   const amount=Math.round(num(cashflowForm.amount)*100)/100,fx=num(cashflowForm.fx_to_cny),categories=cashflowForm.flow_type==="income"?CASHFLOW_INCOME_CATEGORIES:CASHFLOW_EXPENSE_CATEGORIES;
   if(amount<=0||fx<=0||!cashflowForm.flow_date||cashflowForm.flow_date>today()||!categories.some((item)=>item.value===cashflowForm.category)){setMessage("请检查金额、类别、汇率和日期；实际收支日期不能晚于今天。");return;}
   if(cashflowForm.currency==="CNY"&&Math.abs(fx-1)>0.0001){setMessage("人民币收支汇率必须为 1。");return;}
   setSaving(true);setMessage("");
   const {data,error}=await supabase.from("wealth_cashflows").insert({user_id:userId,flow_type:cashflowForm.flow_type,category:cashflowForm.category,amount,currency:cashflowForm.currency,fx_to_cny:fx,flow_date:cashflowForm.flow_date,note:cashflowForm.note.trim()||null}).select("*").single();
   setSaving(false);
   if(error||!data){setMessage("收支流水保存失败："+(error?.message||"未知错误"));return;}
   const monthStart=cashflowForm.flow_date.slice(0,7)+"-01";
   setCashflows((old)=>[data as Cashflow,...old].sort((a,b)=>b.flow_date.localeCompare(a.flow_date)));
   setCashflowReviews((old)=>old.filter((item)=>item.month_start!==monthStart));
   setCashflowForm({flow_type:"expense",category:"housing",flow_date:today(),amount:"",currency:"CNY",fx_to_cny:"1",note:""});
   setShowCashflowForm(false);setMessage("收支流水已保存；对应月份的核对状态已自动重置，请在月底重新核对。");
  }
  async function deleteCashflow(flow:Cashflow) {
   if(!window.confirm("确定删除这笔"+(flow.flow_type==="income"?"收入":"支出")+"记录？"))return;
   const {error}=await supabase.from("wealth_cashflows").delete().eq("id",flow.id).eq("user_id",userId);
   if(error){setMessage("删除收支记录失败："+error.message);return;}
   const monthStart=flow.flow_date.slice(0,7)+"-01";
   setCashflows((old)=>old.filter((item)=>item.id!==flow.id));
   setCashflowReviews((old)=>old.filter((item)=>item.month_start!==monthStart));
   setMessage("收支记录已删除，对应月份已取消核对。");
  }
  async function reviewCashflowMonth(month:string) {
   if(month>=today().slice(0,7)){setMessage("只能核对已经结束的自然月。");return;}
   const monthStart=month+"-01",already=cashflowReviews.some((item)=>item.month_start===monthStart);
   setSaving(true);setMessage("");
   const result=already
    ?await supabase.from("wealth_cashflow_monthly_reviews").delete().eq("user_id",userId).eq("month_start",monthStart)
    :await supabase.from("wealth_cashflow_monthly_reviews").upsert({user_id:userId,month_start:monthStart,reviewed_at:new Date().toISOString()},{onConflict:"user_id,month_start"});
   setSaving(false);
   if(result.error){setMessage("月度核对状态保存失败："+result.error.message);return;}
   setCashflowReviews((old)=>already?old.filter((item)=>item.month_start!==monthStart):[...old.filter((item)=>item.month_start!==monthStart),{month_start:monthStart,reviewed_at:new Date().toISOString()}]);
   setMessage(month+" 月收支"+(already?"已取消核对。":"已标记为核对完成。"));
  }
  async function saveProfile() {
  if(!extensionsReady){setMessage("请先执行 202612170001_wealth_os.sql 数据库升级。");return;}
  const sum=Object.values(profile.target_allocation).reduce((total,value)=>total+num(value),0);
  if(Math.abs(sum-100)>0.05){setMessage("目标配置比例合计必须为 100%，当前为 "+sum.toFixed(1)+"%。");return;}
  if(profile.monthly_income<0||profile.monthly_expenses<0||profile.monthly_contribution<0||profile.cashflow_buffer_pct<0||profile.cashflow_buffer_pct>50||profile.investment_horizon_years<1||profile.investment_horizon_years>60||profile.emergency_months<0||profile.emergency_months>36||profile.expected_annual_return< -0.5||profile.expected_annual_return>1||profile.inflation_rate<0||profile.inflation_rate>0.5){setMessage("财务规划参数无效，请检查输入。");return;}
  setSaving(true);
  const payload:any={...profile,user_id:userId,updated_at:new Date().toISOString()};
   if(!cashflowReady){delete payload.contribution_source;delete payload.cashflow_buffer_pct;}
   const {error}=await supabase.from("wealth_strategy_profiles").upsert(payload,{onConflict:"user_id"});
  setSaving(false);
  setMessage(error?"规划参数保存失败："+error.message:"风险画像、预算来源和目标配置已保存到账户。"+(cashflowSourceActive&&!cashflowAutoReady?" 最近三个完整月份尚未全部核对，当前自动规划月投入为 ¥0.00。":""));
 }
 function applyPreset(level:RiskLevel) {
  setProfile((old)=>({...old,risk_level:level,target_allocation:{...ALLOCATION_PRESETS[level]}}));
 }
 async function createGoal() {
  const target=num(goalForm.target_amount),current=num(goalForm.current_amount),monthly=num(goalForm.monthly_contribution);
  if(!goalForm.name.trim()||target<=0||current<0||monthly<0||!goalForm.target_date||goalForm.target_date<=today()){setMessage("请填写目标名称、有效金额和未来日期。");return;}
  setSaving(true);
  const {data,error}=await supabase.from("wealth_goals").insert({user_id:userId,name:goalForm.name.trim(),category:goalForm.category,target_amount:target,current_amount:current,monthly_contribution:monthly,target_date:goalForm.target_date,priority:Math.max(1,Math.min(3,Math.floor(num(goalForm.priority)||2))),status:"active"}).select("*").single();
  setSaving(false);
  if(error){setMessage("目标创建失败："+error.message);return;}
  setGoals((old)=>[...old,data as Goal].sort((a,b)=>a.target_date.localeCompare(b.target_date)));
  setGoalForm({name:"",category:"general",target_amount:"",current_amount:"0",monthly_contribution:"0",target_date:"",priority:"2"});
  setShowGoalForm(false);setMessage("财务目标已保存。");
 }
   function openGoalContributionForm(goal:Goal) {
   if(!goalLedgerReady){setMessage("请先执行 202612180003_wealth_goal_contributions.sql 数据库升级。");return;}
   setGoalContributionDraft({flow_type:"contribution",contribution_date:today(),amount_cny:"",asset_id:"",transaction_id:"",note:""});
   setGoalContributionOpenFor(goal.id);
  }
  async function saveGoalContribution(goal:Goal) {
   if(!goalLedgerReady){setMessage("请先执行 202612180003_wealth_goal_contributions.sql 数据库升级。");return;}
   if(goal.status!=="active"){setMessage("已结算目标不能新增资金流水，请先重新开启目标。");return;}
   const amount=Math.round(num(goalContributionDraft.amount_cny)*100)/100;
   const linkedTx=transactions.find((tx)=>tx.id===goalContributionDraft.transaction_id);
   const linkedAsset=activeAssets.find((asset)=>asset.id===goalContributionDraft.asset_id);
   if(amount<=0||!goalContributionDraft.contribution_date||goalContributionDraft.contribution_date>today()){setMessage("请填写有效的人民币金额和不晚于今天的日期。");return;}
   if(goalContributionDraft.asset_id&&!linkedAsset){setMessage("所选关联账户不存在或已归档。");return;}
   if(goal.funding_mode==="linked_assets"&&!linkedTx){setMessage("账户联动模式下，投入/提取必须关联一笔真实资产交易，确保账户市值已同步变化。");return;}
   if(goalContributionDraft.flow_type==="withdrawal"&&goal.funding_mode==="manual"&&amount>(goalBalanceById.get(goal.id)?.currentAmount??goal.current_amount)+0.01){setMessage("提取金额超过该目标当前可用积累金额。");return;}
   if(linkedTx){
    const allowed=goalContributionDraft.flow_type==="contribution"?["BUY","CASH_IN","INCOME","ADJUSTMENT"]:["SELL","CASH_OUT","FEE"];
    if(!allowed.includes(linkedTx.transaction_type)){setMessage("该交易类型与投入/提取方向不匹配，请重新选择。");return;}
    if(linkedTx.trade_date!==goalContributionDraft.contribution_date){setMessage("关联交易的日期与资金流水日期必须一致，请重新选择交易或日期。");return;}
    if(goalContributionDraft.asset_id&&goalContributionDraft.asset_id!==linkedTx.asset_id){setMessage("关联账户必须与所选交易对应的资产账户一致。");return;}
    if(amount>num(linkedTx.amount)*num(linkedTx.fx_rate||1)+0.01){setMessage("目标归属金额不能超过关联交易的人民币金额。");return;}
   }
   setSaving(true);setMessage("");
   const {data,error}=await supabase.from("wealth_goal_contributions").insert({user_id:userId,goal_id:goal.id,flow_type:goalContributionDraft.flow_type,contribution_date:goalContributionDraft.contribution_date,amount_cny:amount,asset_id:goalContributionDraft.asset_id||null,transaction_id:goalContributionDraft.transaction_id||null,note:goalContributionDraft.note.trim()||null}).select("*").single();
   setSaving(false);
   if(error||!data){setMessage("目标资金流水保存失败："+(error?.message||"未知错误"));return;}
   setGoalContributions((old)=>[data as GoalContribution,...old].sort((a,b)=>b.contribution_date.localeCompare(a.contribution_date)||String(b.created_at??"").localeCompare(String(a.created_at??""))));
   setGoalContributionOpenFor(null);
   setMessage(goal.funding_mode==="linked_assets"?"资金归属流水已保存。该目标进度仍按关联账户当前市值计算，不会重复叠加这笔流水。":"目标资金流水已保存，目标进度已按投入/提取净额更新。");
  }
  async function deleteGoalContribution(item:GoalContribution) {
   if(!window.confirm("仅删除这条目标资金归属记录？原资产交易不会被删除，手动目标进度会相应重新计算。"))return;
   const {error}=await supabase.from("wealth_goal_contributions").delete().eq("id",item.id).eq("user_id",userId);
   if(error){setMessage("删除目标资金流水失败："+error.message);return;}
   setGoalContributions((old)=>old.filter((row)=>row.id!==item.id));setMessage("目标资金归属记录已删除，原资产交易保持不变。");
  }
  async function settleGoal(goal:Goal) {
   if(!goalLedgerReady){setMessage("请先执行 202612180003_wealth_goal_contributions.sql 数据库升级。");return;}
   const amount=goalBalanceById.get(goal.id)?.currentAmount??goal.current_amount;
   const underTarget=amount+0.005<goal.target_amount;
   const prompt=underTarget?"当前追踪金额 "+money(amount)+" 尚未达到目标金额 "+money(goal.target_amount)+"。仍要结算并释放该目标的账户资金归属吗？":"当前追踪金额为 "+money(amount)+"。结算后会保存最终金额快照，并释放该目标的账户资金归属。继续吗？";
   if(!window.confirm(prompt))return;
   setSaving(true);setMessage("");
   const {error}=await supabase.rpc("settle_wealth_goal",{p_goal_id:goal.id,p_settled_amount:amount});
   setSaving(false);
   if(error){setMessage("目标结算失败："+error.message);return;}
   setGoals((old)=>old.map((item)=>item.id===goal.id?{...item,status:"completed",settled_amount:amount,completed_at:new Date().toISOString()}:item));
   setGoalAssetLinks((old)=>old.filter((item)=>item.goal_id!==goal.id));
   setGoalContributionOpenFor(null);setMessage("目标已结算，最终追踪金额 "+money(amount)+" 已保存，原账户分配比例已释放。结算不会自动转账或消费。");
  }
  async function reopenGoal(goal:Goal) {
   if(!window.confirm("重新开启该目标？历史结算快照将清除，手动目标将恢复按期初金额和资金流水计算；账户联动目标需要重新关联资产账户。"))return;
   setSaving(true);setMessage("");
   const {error}=await supabase.from("wealth_goals").update({status:"active",settled_amount:null,completed_at:null,updated_at:new Date().toISOString()}).eq("id",goal.id).eq("user_id",userId);
   setSaving(false);
   if(error){setMessage("重新开启目标失败："+error.message);return;}
   setGoals((old)=>old.map((item)=>item.id===goal.id?{...item,status:"active",settled_amount:null,completed_at:null}:item));
   setMessage(goal.funding_mode==="linked_assets"?"目标已重新开启。结算时释放的账户关联不会自动恢复，请重新关联资金来源。":"目标已重新开启，原资金流水记录仍保留。");
  }
async function setGoalFundingMode(goal:Goal,mode:"manual"|"linked_assets") {
   if(!goalLinksReady){setMessage("请先执行 202612180002_wealth_goal_asset_links.sql 数据库升级。");return;}
   if(goal.funding_mode===mode)return;
   const warning=mode==="manual"?"切换手动模式后，将使用此前保存的手动积累金额；账户关联记录会保留，但不参与当前进度计算。确定继续？":"启用账户联动后，目标积累将按关联账户当前市值及分配比例自动计算；原手动金额保留但不再参与进度。";
   if(mode==="manual"&&!window.confirm(warning))return;
   setSaving(true);setMessage("");
   const {error}=await supabase.from("wealth_goals").update({funding_mode:mode,updated_at:new Date().toISOString()}).eq("id",goal.id).eq("user_id",userId);
   setSaving(false);
   if(error){setMessage("目标资金追踪方式更新失败："+error.message);return;}
   setGoals((old)=>old.map((item)=>item.id===goal.id?{...item,funding_mode:mode}:item));
   setMessage(mode==="linked_assets"?"已启用账户联动。请将现金、存款或投资账户关联到该目标。":"已切换为手动积累模式；原账户关联仍保留，可再次启用。");
  }
  function openGoalAssetLinkForm(goal:Goal) {
   if(!goalLinksReady){setMessage("请先执行 202612180002_wealth_goal_asset_links.sql 数据库升级。");return;}
   const existing=goalAssetLinks.find((link)=>link.goal_id===goal.id&&link.asset_id===goalLinkDraft.asset_id);
   const assetId=existing?.asset_id||goalEligiblePositions[0]?.asset.id||"";
   const own=goalAssetLinks.find((link)=>link.goal_id===goal.id&&link.asset_id===assetId);
   setGoalLinkDraft({asset_id:assetId,allocation_pct:String(own?.allocation_pct??goalAssetAvailablePct(assetId,goal.id))});
   setGoalLinkOpenFor(goal.id);
  }
  async function saveGoalAssetLink(goal:Goal) {
   if(!goalLinksReady){setMessage("请先执行 202612180002_wealth_goal_asset_links.sql 数据库升级。");return;}
   const asset=goalEligiblePositions.find((position)=>position.asset.id===goalLinkDraft.asset_id);
   const pct=Math.round(num(goalLinkDraft.allocation_pct)*100)/100;
   const available=goalAssetAvailablePct(goalLinkDraft.asset_id,goal.id);
   if(!asset||pct<=0||pct>available+0.0001){setMessage("请选择有效且有可分配额度的资产账户；该账户在其他目标中已占用 "+(100-available).toFixed(2)+"%。");return;}
   setSaving(true);setMessage("");
   const {data,error}=await supabase.from("wealth_goal_asset_links").upsert({user_id:userId,goal_id:goal.id,asset_id:asset.asset.id,allocation_pct:pct,updated_at:new Date().toISOString()},{onConflict:"goal_id,asset_id"}).select("*").single();
   setSaving(false);
   if(error||!data){setMessage("账户关联保存失败："+(error?.message||"未知错误"));return;}
   setGoalAssetLinks((old)=>[...old.filter((item)=>!(item.goal_id===goal.id&&item.asset_id===asset.asset.id)),data as GoalAssetLink]);
   setGoalLinkOpenFor(null);setMessage("已关联 "+asset.asset.name+"，目标积累将按账户当前市值的 "+pct.toFixed(2)+"% 动态计算。");
  }
  async function deleteGoalAssetLink(link:GoalAssetLink) {
   if(!window.confirm("解除该账户与目标的关联？目标当前积累将按剩余关联重新计算。"))return;
   const {error}=await supabase.from("wealth_goal_asset_links").delete().eq("id",link.id).eq("user_id",userId);
   if(error){setMessage("解除账户关联失败："+error.message);return;}
   setGoalAssetLinks((old)=>old.filter((item)=>item.id!==link.id));setMessage("账户关联已解除。");
  }
  async function saveGoalPlan(goal:Goal,monthlyOverride?:number) {
  if(!extensionsReady){setMessage("请先执行财富规划数据库升级。");return;}
  const monthly=Math.max(0,num(monthlyOverride??goal.monthly_contribution));
  const priority=Math.max(1,Math.min(3,Math.floor(num(goal.priority)||2)));
  setSaving(true);setMessage("");
  const {error}=await supabase.from("wealth_goals").update({monthly_contribution:monthly,priority,updated_at:new Date().toISOString()}).eq("id",goal.id).eq("user_id",userId);
  setSaving(false);
  if(error){setMessage("目标资金计划保存失败："+error.message);return;}
  setGoals((old)=>old.map((item)=>item.id===goal.id?{...item,monthly_contribution:monthly,priority}:item));
  setMessage("“"+goal.name+"”的月度投入与优先级已保存。");
 }
 async function applyAllGoalRecommendations() {
  if(!extensionsReady){setMessage("请先执行财富规划数据库升级。");return;}
  const rows=goalFundingPlan.lines.filter((line)=>!line.completed&&!line.overdue);
  if(!rows.length){setMessage("当前没有需要应用的有效目标分配建议。");return;}
  setSaving(true);setMessage("");
  const timestamp=new Date().toISOString();
  const results=await Promise.all(rows.map(async(line)=>{
   const {error}=await supabase.from("wealth_goals").update({monthly_contribution:line.recommendedMonthly,updated_at:timestamp}).eq("id",line.id).eq("user_id",userId);
   return {id:line.id,error};
  }));
  const succeeded=new Set(results.filter((item)=>!item.error).map((item)=>item.id));
  setGoals((old)=>old.map((goal)=>{
   const line=goalFundingPlan.lines.find((item)=>item.id===goal.id);
   return line&&succeeded.has(goal.id)?{...goal,monthly_contribution:line.recommendedMonthly}:goal;
  }));
  setSaving(false);
  const failed=results.length-succeeded.size;
  setMessage(failed?("已应用 "+succeeded.size+"/"+results.length+" 项建议；"+failed+" 项保存失败，请检查后单独重试。"):"已将建议月投入保存到所有有效目标。");
 }
 async function deleteGoal(goal:Goal) {
  if(!window.confirm("确定删除目标“"+goal.name+"”？该操作也会删除其目标资金流水和账户关联记录，但不会删除资产账户及原始交易。"))return;
  const {error}=await supabase.from("wealth_goals").delete().eq("id",goal.id).eq("user_id",userId);
  if(error){setMessage("删除目标失败："+error.message);return;}
  setGoals((old)=>old.filter((item)=>item.id!==goal.id));
   setGoalAssetLinks((old)=>old.filter((item)=>item.goal_id!==goal.id));
   setGoalContributions((old)=>old.filter((item)=>item.goal_id!==goal.id));
 }
 async function updateGoalProgress(goal:Goal) {
  if(goal.funding_mode==="linked_assets"){setMessage("该目标已启用账户联动，积累金额根据关联账户市值自动计算，不能手动覆盖。");return;}
  const raw=window.prompt("输入尚未通过下方流水登记的期初积累金额（人民币）。系统会在此基础上叠加已登记投入/提取。",String(goal.current_amount));
  if(raw===null)return;
  const value=Number(raw);
  if(!Number.isFinite(value)||value<0){setMessage("目标当前金额无效。");return;}
  const {error}=await supabase.from("wealth_goals").update({current_amount:value,updated_at:new Date().toISOString()}).eq("id",goal.id).eq("user_id",userId);
  if(error){setMessage("目标进度更新失败："+error.message);return;}
  setGoals((old)=>old.map((item)=>item.id===goal.id?{...item,current_amount:value}:item));
 }
 async function saveRebalancePlan() {
  if(!extensionsReady){setMessage("请先升级财富规划数据库。");return;}
  if(!totalAssets){setMessage("尚无可用于配置分析的资产，请先录入资产。");return;}
  if(unpricedInvestments.length){setMessage("有 "+unpricedInvestments.length+" 项投资资产缺少有效估值或报价时间。请先刷新行情或更新手动估值，再生成再平衡方案。");return;}
  const targetTotal=Object.values(profile.target_allocation).reduce((sum,value)=>sum+num(value),0);
  if(Math.abs(targetTotal-100)>0.05){setMessage("目标配置比例合计必须为 100% 后才能生成再平衡方案。");return;}
  const rows=allocationRows.map((row)=>({...row}));
  const actions=recommendations.map((row)=>({asset_class:row.key,label:row.label,action:row.action,amount:Math.abs(row.difference),current_weight:row.currentWeight,target_weight:row.targetWeight,difference_weight:row.differenceWeight}));
  const {data,error}=await supabase.from("wealth_rebalance_plans").insert({
   user_id:userId,title:"组合再平衡方案 · "+today(),status:"draft",portfolio_value:totalAssets,
   allocation_snapshot:rows,recommendations:actions,
   assumptions:{target_allocation:profile.target_allocation,threshold_weight_pct:3,threshold_amount_cny:500,generated_at:new Date().toISOString(),execution_mode:"manual_confirmation"}
  }).select("*").single();
  if(error){setMessage("方案保存失败："+error.message);return;}
  setSavedPlans((old)=>[data as SavedPlan,...old].slice(0,5));
  setMessage("再平衡方案已保存为草案。请核对标的、费用和交易规则后，再手动录入实际成交。");
 }
 async function markPlanRecorded(plan:SavedPlan) {
  const {error}=await supabase.from("wealth_rebalance_plans").update({status:"recorded",recorded_at:new Date().toISOString()}).eq("id",plan.id).eq("user_id",userId);
  if(error){setMessage("方案状态更新失败："+error.message);return;}
  setSavedPlans((old)=>old.map((item)=>item.id===plan.id?{...item,status:"recorded"}:item));
 }
 async function saveSnapshot() {
  if(!userId||!coreReady)return;
  const hasMissing=unpricedPositions.length>0;
  const hasStale=positions.some((p)=>p.quantity>0&&p.asset.price_as_of&&(Date.now()-new Date(p.asset.price_as_of).getTime())/86400000>7);
  const payload={user_id:userId,snapshot_date:today(),total_assets:totalAssets,liabilities,net_worth:netWorth,total_cost:totalCost,unrealized_pnl:unrealized,realized_pnl:realized,cash_balance:cashValue,
   holdings:positions.map((p)=>({asset_id:p.asset.id,name:p.asset.name,type:p.asset.asset_type,allocation_class:p.asset.allocation_class,quantity:p.quantity,price:p.asset.current_price,fx_to_cny:p.asset.fx_to_cny,market_value:p.marketValue,cost:p.cost})),
   data_status:hasMissing?"partial":hasStale?"stale":"complete",created_at:new Date().toISOString()};
  const {error}=await supabase.from("wealth_daily_snapshots").upsert(payload,{onConflict:"user_id,snapshot_date"});
  if(error){setMessage("快照保存失败："+error.message);return;}
  setMessage("今日净资产快照已保存，可用于后续绩效和回撤分析。");await load();
 }
 async function updateManualValuation(asset:Asset){
  if(asset.asset_type==="cash"){
   const fxRaw=window.prompt("输入 "+asset.name+" 的 "+asset.currency+" 兑人民币汇率",String(asset.fx_to_cny||1));
   if(fxRaw===null)return;
   const fx=Number(fxRaw);
   if(!Number.isFinite(fx)||fx<=0||(asset.currency==="CNY"&&Math.abs(fx-1)>0.0001)){setMessage("汇率无效；人民币现金账户汇率必须为 1。");return;}
   const asOf=new Date().toISOString();
   const {error}=await supabase.from("wealth_assets").update({current_price:1,fx_to_cny:fx,price_source:"manual-fx",price_as_of:asOf,updated_at:asOf}).eq("id",asset.id).eq("user_id",userId);
   if(error){setMessage("现金汇率更新失败："+error.message);return;}
   await supabase.from("wealth_price_history").upsert({user_id:userId,asset_id:asset.id,price_date:today(),price:1,currency:asset.currency,fx_to_cny:fx,source:"manual-fx"},{onConflict:"asset_id,price_date,source"});
   setMessage(asset.name+" 的汇率已更新，现金单位价格仍固定为 1。");await load();return;
  }
  const priceRaw=window.prompt("输入 "+asset.name+" 的当前单位估值",String(asset.current_price));
  if(priceRaw===null)return;
  const price=Number(priceRaw);
  if(!Number.isFinite(price)||price<0){setMessage("估值必须是有效的非负数字。");return;}
  const fxRaw=window.prompt("输入 "+asset.currency+" 兑人民币汇率",String(asset.fx_to_cny||1));
  if(fxRaw===null)return;
  const fx=Number(fxRaw);
  if(!Number.isFinite(fx)||fx<=0||(asset.currency==="CNY"&&Math.abs(fx-1)>0.0001)){setMessage("汇率无效；人民币资产汇率必须为 1。");return;}
  const asOf=new Date().toISOString();
  const {error}=await supabase.from("wealth_assets").update({current_price:price,fx_to_cny:fx,price_source:"manual-entry",price_as_of:asOf,updated_at:asOf}).eq("id",asset.id).eq("user_id",userId);
  if(error){setMessage("估值更新失败："+error.message);return;}
  await supabase.from("wealth_price_history").upsert({user_id:userId,asset_id:asset.id,price_date:today(),price,currency:asset.currency,fx_to_cny:fx,source:"manual-entry"},{onConflict:"asset_id,price_date,source"});
  setMessage(asset.name+" 的手动估值已更新。");await load();
 }
 async function updateAllocationClass(asset:Asset,nextClass:AllocationClass){
  const {error}=await supabase.from("wealth_assets").update({allocation_class:nextClass,updated_at:new Date().toISOString()}).eq("id",asset.id).eq("user_id",userId);
  if(error){setMessage("配置类别更新失败："+error.message);return;}
  setAssets((old)=>old.map((item)=>item.id===asset.id?{...item,allocation_class:nextClass}:item));
  setMessage(asset.name+" 的配置类别已更新，组合偏离将重新计算。");
 }
 async function archiveAsset(position:Position){
  if(goalAssetLinks.some((link)=>link.asset_id===position.asset.id)){setMessage("该账户仍关联财务目标，请先在目标管理中解除关联后再归档。");return;}
  if(Math.abs(position.quantity)>1e-8){setMessage("该资产仍有未清零余额，不能归档。请先核对并清零持仓。");return;}
  if(!window.confirm("归档 "+position.asset.name+"？历史交易会保留，但该资产将不再计入当前组合。"))return;
  const {error}=await supabase.from("wealth_assets").update({archived:true,updated_at:new Date().toISOString()}).eq("id",position.asset.id).eq("user_id",userId);
  if(error){setMessage("归档失败："+error.message);return;}
  setMessage("资产已归档，历史流水保留。");await load();
 }
 async function importLegacyHoldings(){
  if(!extensionsReady){setMessage("请先执行 Wealth OS 数据库升级，再导入旧版持仓。");return;}
  setLegacyImporting(true);setMessage("");
  try{
   const parse=(key:string)=>{try{return JSON.parse(localStorage.getItem(key)||"null");}catch{return null;}};
   const backup=parse("weis-finance-portfolio-backup-v1");
   const localPortfolio=parse("weis-finance-portfolio-v2")||backup||{};
   const localHoldings=parse("weis-finance-holdings")||backup?.holdings||{};
   const localCodes=Array.isArray(localPortfolio.codes)?localPortfolio.codes:[];
   const {data:remote,error:remoteError}=await supabase.from("finance_portfolios").select("codes,names,holdings").eq("user_id",userId).maybeSingle();
   const remoteCodes=Array.isArray(remote?.codes)?remote.codes:[];
   const remoteHoldings=remote?.holdings&&typeof remote.holdings==="object"?remote.holdings:{};
   const codes=[...new Set([...localCodes,...remoteCodes,...Object.keys(localHoldings||{}),...Object.keys(remoteHoldings)].filter((code)=>typeof code==="string"&&/^\d{6}$/.test(code)))];
   if(!codes.length){setMessage(remoteError?"未找到旧版云端或本机基金持仓；旧版云端表可能尚未初始化。":"没有发现可迁移的旧版基金持仓。");return;}
   const names={...(remote?.names&&typeof remote.names==="object"?remote.names:{}),...(localPortfolio.names&&typeof localPortfolio.names==="object"?localPortfolio.names:{})} as Record<string,string>;
   let imported=0,skipped=0,failed=0;
   for(const code of codes){
    if(assets.some((asset)=>asset.asset_type==="fund"&&asset.ticker===code)){skipped++;continue;}
    const holding=(localHoldings as Record<string,any>)[code]||(remoteHoldings as Record<string,any>)[code]||{};
    const quantity=Math.max(0,num(holding.quantity)),unitCost=Math.max(0,num(holding.cost));
    let price=unitCost,source="旧版单位成本（非最新净值）",asOf:string|null=null,name=names[code]||code;
    try{
     const response=await fetch("/api/finance/quote?kind=fund&code="+code,{cache:"no-store"});
     if(response.ok){
      const quote=await response.json();
      if(quote.code===code&&Number(quote.price)>0){
       price=Number(quote.price);source=String(quote.source||"公开基金净值");name=String(quote.name||name);
       if(quote.time){const parsed=new Date(String(quote.time).length===10?String(quote.time)+"T16:00:00+08:00":String(quote.time));if(Number.isFinite(parsed.getTime()))asOf=parsed.toISOString();}
      }
     }
    }catch{/* keep legacy cost as a clearly labelled fallback */}
    const {data:asset,error}=await supabase.from("wealth_assets").insert({
     user_id:userId,name,asset_type:"fund",allocation_class:"domestic_equity",market_region:"CN",ticker:code,currency:"CNY",fx_to_cny:1,
     current_price:price,price_source:source,price_as_of:asOf,institution:"旧版基金持仓",
     notes:"由旧版基金持仓迁移；请核对持有份额、单位成本和净值日期。"
    }).select("*").single();
    if(error||!asset){failed++;continue;}
    if(quantity>0){
     const {error:txError}=await supabase.from("wealth_transactions").insert({
      user_id:userId,asset_id:asset.id,transaction_type:"ADJUSTMENT",trade_date:today(),quantity,unit_price:unitCost,
      amount:quantity*unitCost,fee:0,fx_rate:1,note:"旧版基金持仓迁移（期初成本，不计作当期外部资金流）"
     });
     if(txError){await supabase.from("wealth_assets").delete().eq("id",asset.id).eq("user_id",userId);failed++;continue;}
    }
    imported++;
   }
   await load();
   setMessage("旧版基金持仓迁移完成：新增 "+imported+" 项，已存在跳过 "+skipped+" 项，失败 "+failed+" 项。旧版本机备份和 finance_portfolios 云端记录均未删除；请抽查份额、成本与估值日期。");
  }catch(error){setMessage(error instanceof Error?"旧版持仓迁移失败："+error.message:"旧版持仓迁移失败，请重试。");}
  finally{setLegacyImporting(false);}
 }
 const refreshQuotes=useCallback(async(options:{silent?:boolean;intradayOnly?:boolean}={})=>{
  const silent=options.silent===true;
  const intradayOnly=options.intradayOnly===true;
  const targets=assets.filter((asset)=>!asset.archived&&asset.ticker&&["fund","stock","etf","overseas"].includes(asset.asset_type)).filter((asset)=>{
   if(!intradayOnly)return true;
   const region=asset.market_region||"CN";
   return isMarketTradingNow(region)&&((asset.asset_type!=="fund")||region==="CN");
  });
  if(!targets.length){if(!silent)setMessage("当前没有处于交易时段且支持盘中估值的资产。");return;}
  if(!silent)setRefreshing(true);
  let updated=0,failed=0,unchanged=0;
  const changed=new Map<string,{price:number;source:string;time:string}>();
  for(let index=0;index<targets.length;index+=5){
   const batch=targets.slice(index,index+5);
   const results=await Promise.all(batch.map(async(asset)=>{
    try{
     const kind=asset.asset_type==="fund"?"fund":"stock";
     const region=asset.market_region||"CN";
     const intraday=isMarketTradingNow(region)&&((asset.asset_type!=="fund")||region==="CN");
     const query="kind="+kind+"&region="+region+"&mode="+(intraday?"intraday":"latest")+"&code="+encodeURIComponent(asset.ticker!);
     const response=await fetch("/api/finance/quote?"+query,{cache:"no-store"});
     if(!response.ok)return null;
     const quote=await response.json() as Quote;
     if(quote.code!==asset.ticker||!Number.isFinite(Number(quote.price))||Number(quote.price)<=0)return null;
     const parsed=quote.time?new Date(quote.time.length===10?quote.time+"T16:00:00+08:00":quote.time):null;
     return {asset,quote,asOf:parsed&&Number.isFinite(parsed.getTime())?parsed.toISOString():null};
    }catch{return null;}
   }));
   for(const result of results){
    if(!result){failed++;continue;}
    const incomingTime=result.asOf?new Date(result.asOf).getTime():NaN;
    const storedTime=result.asset.price_as_of?new Date(result.asset.price_as_of).getTime():NaN;
    if(!Number.isFinite(incomingTime)){failed++;continue;}
    if(Number.isFinite(storedTime)&&(incomingTime<storedTime||(incomingTime===storedTime&&Number(result.asset.current_price)===Number(result.quote.price)))){unchanged++;continue;}
    const {error}=await supabase.from("wealth_assets").update({current_price:Number(result.quote.price),price_source:result.quote.source,price_as_of:result.asOf,updated_at:new Date().toISOString()}).eq("id",result.asset.id).eq("user_id",userId);
    if(error){failed++;continue;}
    changed.set(result.asset.id,{price:Number(result.quote.price),source:result.quote.source,time:result.asOf!});
    updated++;
   }
  }
  if(changed.size){
   setAssets(current=>current.map(asset=>{
    const quote=changed.get(asset.id);
    return quote?{...asset,current_price:quote.price,price_source:quote.source,price_as_of:quote.time}:asset;
   }));
  }
  if(!silent){
   setRefreshing(false);
   setMessage("行情刷新完成："+updated+" 项更新，"+unchanged+" 项数据未变化/时间较旧，"+failed+" 项失败。盘中估算与正式净值已区分显示。");
  }
 },[assets,userId]);

 useEffect(()=>{
  if(!userId||loading)return;
  let running=false;
  const tick=async()=>{
   if(running||document.visibilityState!=="visible")return;
   const hasOpenMarket=assets.some(asset=>!asset.archived&&asset.ticker&&["fund","stock","etf","overseas"].includes(asset.asset_type)&&isMarketTradingNow(asset.market_region||"CN")&&(asset.asset_type!=="fund"||(asset.market_region||"CN")==="CN"));
   if(!hasOpenMarket)return;
   running=true;
   try{await refreshQuotes({silent:true,intradayOnly:true});}finally{running=false;}
  };
  void tick();
  const timer=window.setInterval(()=>{void tick();},60_000);
  const onVisible=()=>{if(document.visibilityState==="visible")void tick();};
  document.addEventListener("visibilitychange",onVisible);
  return()=>{window.clearInterval(timer);document.removeEventListener("visibilitychange",onVisible);};
 },[assets,loading,refreshQuotes,userId]);
 async function searchMarket() {
  const query=searchQuery.trim();
  if(query.length<2){setResearchError("请输入至少两个字符的名称或代码。");return;}
  setSearching(true);setResearchError("");setSelectedInstrument(null);setInstrumentQuote(null);setInstrumentHistory([]);
  try{
   const response=await fetch("/api/finance/search?q="+encodeURIComponent(query),{cache:"no-store"});
   const data=await response.json();
   if(!response.ok)throw new Error(data.error||"搜索服务暂不可用");
   setSearchResults((data.results||[]) as SearchResult[]);
   if(!(data.results||[]).length)setResearchError(data.error||"没有找到匹配的基金或股票。");
  }catch(error){setResearchError(error instanceof Error?error.message:"搜索失败");}
  finally{setSearching(false);}
 }
 async function selectInstrument(item:SearchResult) {
  setSelectedInstrument(item);setInstrumentQuote(null);setInstrumentHistory([]);setResearchError("");setHistoryLoading(true);
  const kind=item.kind==="fund"?"fund":"stock";
  try{
   const quoteResponse=await fetch("/api/finance/quote?kind="+kind+"&code="+item.code,{cache:"no-store"});
   const quoteData=await quoteResponse.json();
   if(quoteResponse.ok)setInstrumentQuote(quoteData as Quote);
   else setResearchError(quoteData.error||"最新报价暂不可用");
   if(item.kind==="fund"){
    const historyResponse=await fetch("/api/finance/fund-history?code="+item.code,{cache:"no-store"});
    const historyData=await historyResponse.json();
    if(historyResponse.ok)setInstrumentHistory((historyData.points||[]) as HistoryPoint[]);
    else setResearchError((old)=>old||historyData.error||"历史净值暂不可用");
   }
  }catch(error){setResearchError(error instanceof Error?error.message:"行情查询失败");}
  finally{setHistoryLoading(false);}
 }
 function addResearchAsset() {
  if(!selectedInstrument)return;
  setAssetForm({name:selectedInstrument.name,asset_type:selectedInstrument.kind==="fund"?"fund":"stock",allocation_class:"domestic_equity",market_region:"CN",ticker:selectedInstrument.code,currency:"CNY",fx_to_cny:"1",quantity:"0",unit_cost:"",current_price:"",institution:"",notes:"从市场研究添加；保存后刷新报价，并补充真实持仓数量和成本。"});
  setShowAssetForm(true);setView("assets");
 }
 const historyStats=useMemo(()=>{
  if(instrumentHistory.length<2)return null;
  const points=[...instrumentHistory].sort((a,b)=>a.date.localeCompare(b.date));
  const latest=points[points.length-1];
  const valueAt=(days:number)=>{const target=new Date(latest.date+"T00:00:00").getTime()-days*86400000;return [...points].reverse().find((item)=>new Date(item.date+"T00:00:00").getTime()<=target)||points[0];};
  const returnFor=(days:number)=>{const base=valueAt(days);return base.close>0?(latest.close/base.close-1)*100:null;};
  let peak=points[0].close,maxDrawdown=0;
  for(const point of points){peak=Math.max(peak,point.close);maxDrawdown=Math.min(maxDrawdown,(point.close/peak-1)*100);}
  const dailyReturns=points.slice(1).map((point,index)=>point.close/points[index].close-1).filter(Number.isFinite);
  const mean=dailyReturns.reduce((sum,value)=>sum+value,0)/Math.max(1,dailyReturns.length);
  const variance=dailyReturns.reduce((sum,value)=>sum+(value-mean)**2,0)/Math.max(1,dailyReturns.length-1);
  return {latest,week:returnFor(7),month:returnFor(30),year:returnFor(365),maxDrawdown,annualVolatility:Math.sqrt(variance*252)*100,observations:points.length};
 },[instrumentHistory]);

 if(loading)return <main className="flex min-h-screen items-center justify-center bg-[#f4f6fb] text-sm text-slate-500">正在初始化财富管理工作台…</main>;
 const navItems:{id:View;label:string;desc:string;icon:string}[]=[
  {id:"overview",label:"财富驾驶舱",desc:"总览与行动",icon:"◫"},
  {id:"portfolio",label:"组合配置",desc:"目标权重与再平衡",icon:"◈"},
  {id:"planning",label:"财务规划",desc:"风险画像与复利目标",icon:"⌁"},
  {id:"assets",label:"资产账户",desc:"持仓与估值管理",icon:"▤"},
  {id:"ledger",label:"交易账本",desc:"投资交易与结算",icon:"⇄"},
   {id:"cashflow",label:"收支管理",desc:"家庭收入、支出与预算",icon:"¥"},
  {id:"research",label:"市场研究",desc:"搜索与标的分析",icon:"⌕"},
  {id:"risk",label:"风险压力测试",desc:"集中度与情景冲击",icon:"⌁"},
  {id:"performance",label:"收益分析",desc:"XIRR / TWR / 回撤",icon:"∿"}
 ];
 const viewTitle=navItems.find((item)=>item.id===view)?.label||"财富驾驶舱";
 return <main className="min-h-screen bg-[#f4f6fb] text-slate-800">
  <div className="mx-auto flex min-h-screen max-w-[1680px]">
   <aside className="hidden w-[250px] shrink-0 flex-col bg-[#111827] px-5 py-6 text-white lg:flex">
    <div className="flex items-center gap-3 px-2"><div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500 text-lg font-bold">W</div><div><p className="text-sm font-semibold tracking-wide">WeiS Wealth</p><p className="mt-0.5 text-[10px] tracking-[.18em] text-slate-400">WEALTH OPERATING SYSTEM</p></div></div>
    <div className="mt-10 px-3 text-[10px] font-semibold uppercase tracking-[.2em] text-slate-500">管理工作台</div>
    <nav className="mt-3 space-y-1">{navItems.map((item)=><button key={item.id} onClick={()=>setView(item.id)} className={"flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition "+(view===item.id?"bg-white/10 text-white shadow-inner":"text-slate-400 hover:bg-white/5 hover:text-white")}><span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/5 text-lg">{item.icon}</span><span className="min-w-0"><span className="block text-sm font-semibold">{item.label}</span><span className="mt-0.5 block text-[10px] text-slate-500">{item.desc}</span></span></button>)}</nav>
    <div className="mt-auto rounded-2xl border border-white/10 bg-white/5 p-4"><p className="text-xs font-semibold text-white">数据原则</p><p className="mt-2 text-[11px] leading-5 text-slate-400">只展示有来源的数据。估值、正式净值和模型推算分开标识；不自动下单，不把预测当成收益承诺。</p><button onClick={()=>router.push("/")} className="mt-3 text-xs font-semibold text-indigo-300 hover:text-white">返回 WeiS 首页 →</button></div>
   </aside>
   <div className="min-w-0 flex-1">
    <header className="sticky top-0 z-20 border-b border-slate-200/80 bg-white/90 px-4 py-4 backdrop-blur-xl sm:px-7">
     <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-[10px] font-bold tracking-[.2em] text-indigo-500">WEIS · PERSONAL WEALTH OS</p><h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-950">{viewTitle}</h1><p className="mt-1 text-[11px] text-slate-400">以真实账本为基础的资产配置、财务规划与投资执行辅助</p></div>
      <div className="flex flex-wrap gap-2"><button className={button+" border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"} onClick={()=>{setView("assets");setShowAssetForm(true);}}>＋ 添加资产</button><button className={button+" bg-indigo-600 text-white hover:bg-indigo-700"} onClick={()=>{setView("ledger");openTransaction();}}>＋ 记交易</button><button className={button+" border border-slate-200 bg-white text-slate-700"} disabled={!cashflowReady} onClick={()=>{setView("cashflow");setShowCashflowForm(true);}}>＋ 记收支</button><button className={button+" border border-slate-200 bg-white text-slate-700"} disabled={refreshing} onClick={()=>void refreshQuotes()}>{refreshing?"更新中…":"刷新行情"}</button><span className="self-center text-[10px] text-slate-400">交易时段每 60 秒自动刷新</span></div>
     </div>
     <nav className="mt-4 flex gap-1 overflow-x-auto lg:hidden">{navItems.map((item)=><button key={item.id} onClick={()=>setView(item.id)} className={"whitespace-nowrap rounded-lg px-3 py-2 text-xs font-semibold "+(view===item.id?"bg-indigo-600 text-white":"bg-slate-100 text-slate-600")}>{item.label}</button>)}</nav>
    </header>
    <div className="space-y-5 px-4 py-5 sm:px-7 sm:py-7">
     {!coreReady&&<div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm leading-6 text-rose-800">{message||"资产账本不可用。请检查 Supabase 登录状态和核心数据库迁移。"}</div>}
     {coreReady&&!extensionsReady&&<div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900"><b>规划引擎尚未启用。</b> 请在 Supabase SQL Editor 执行仓库中的 <code>supabase/migrations/202612170001_wealth_os.sql</code>，启用风险画像、目标管理和再平衡方案持久化。当前资产账本仍可使用。</div>}
      {coreReady&&extensionsReady&&!goalLinksReady&&<div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900"><b>目标账户联动尚未启用。</b> 手动目标管理仍可使用；如需自动追踪账户资金，请执行 <code>supabase/migrations/202612180002_wealth_goal_asset_links.sql</code>。</div>}
      {coreReady&&extensionsReady&&!goalLedgerReady&&<div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900"><b>目标资金流水与结算尚未启用。</b> 请执行 <code>supabase/migrations/202612180003_wealth_goal_contributions.sql</code>，启用投入/提取流水、交易关联及目标结算。</div>}
     {message&&coreReady&&<div role="status" className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">{message}<button className="ml-3 text-xs font-semibold text-indigo-600" onClick={()=>setMessage("")}>关闭</button></div>}

     {view==="overview"&&<div className="space-y-5">
      <section className="overflow-hidden rounded-[26px] bg-gradient-to-br from-[#18243d] via-[#253b63] to-[#394c80] p-6 text-white shadow-[0_20px_55px_rgba(30,48,83,.18)] sm:p-8">
       <div className="flex flex-wrap items-start justify-between gap-4"><div><p className="text-[10px] font-bold tracking-[.22em] text-indigo-200">YOUR FINANCIAL POSITION</p><p className="mt-4 text-xs text-slate-300">当前净资产</p><p className="mt-1 text-4xl font-semibold tracking-tight tabular-nums sm:text-5xl">{money(netWorth)}</p><p className="mt-3 text-xs text-slate-300">资产估值 {money(totalAssets)} · 负债 {money(liabilities)}</p></div><div className="rounded-2xl border border-white/15 bg-white/10 px-4 py-3"><p className="text-[10px] text-indigo-100">账本状态</p><p className="mt-1 text-sm font-semibold">{activeAssets.length} 个资产账户</p><p className="mt-1 text-[10px] text-slate-300">{transactions.length} 笔交易流水</p><p className="mt-1 text-[10px] text-slate-300">估值日期 {today()}</p></div></div>
       <div className="mt-7 grid gap-3 border-t border-white/10 pt-5 sm:grid-cols-3"><div><p className="text-[11px] text-slate-300">累计投资损益</p><p className={"mt-1 text-xl font-semibold tabular-nums "+(realized+unrealized>=0?"text-rose-200":"text-emerald-200")}>{money(realized+unrealized)}</p><p className="mt-1 text-[10px] text-slate-400">账面收益率 {percent(totalReturn)}</p></div><div><p className="text-[11px] text-slate-300">可用流动性</p><p className="mt-1 text-xl font-semibold tabular-nums">{money(liquidValue)}</p><p className="mt-1 text-[10px] text-slate-400">现金 + 存款/理财账户</p></div><div><p className="text-[11px] text-slate-300">本月外部净流入</p><p className="mt-1 text-xl font-semibold tabular-nums">{money(monthIn-monthOut)}</p><p className="mt-1 text-[10px] text-slate-400">转入 {money(monthIn)} · 转出 {money(monthOut)}</p></div></div>
      </section>
      <WealthAutomationStatus refreshKey={qualityRefreshKey}/>
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
       <Metric label="总资产" value={money(totalAssets)} detail={activeAssets.length+" 个账户 / 资产"} />
       <Metric label="负债余额" value={money(liabilities)} detail={totalAssets>0?"资产负债率 "+(liabilities/totalAssets*100).toFixed(1)+"%":"尚无资产数据"} />
       <Metric label="持仓成本" value={money(totalCost)} detail={"已实现 "+money(realized)} />
       <Metric label="流动性覆盖" value={reserveMonths===null?"待填写月支出":reserveMonths.toFixed(1)+" 个月"} detail={"目标 "+profile.emergency_months+" 个月 · 现金及存款 "+money(liquidValue)} />
      </section>
      <section className="grid gap-5 xl:grid-cols-[1.35fr_.85fr]">
       <div className={card}><SectionTitle eyebrow="NET WORTH TREND" title="净资产变化" description="来自每日资产快照，不以当前估值倒推历史。" action={<button className="text-xs font-semibold text-indigo-600" onClick={()=>void saveSnapshot()}>保存今日快照 →</button>}/>
        <MiniLine values={snapshots.map((item)=>num(item.net_worth))}/>
        <div className="mt-2 flex justify-between text-[10px] text-slate-400"><span>{snapshots[0]?.snapshot_date||"尚无历史数据"}</span><span>最近快照 {latestSnapshot?.snapshot_date||"—"}</span></div>
       </div>
       <div className={card}><SectionTitle eyebrow="FINANCIAL HEALTH" title="财务健康检查" description="规则基于你录入的资产、负债和月度预算。"/>
        <div className="flex items-center gap-3"><div className={"flex h-12 w-12 items-center justify-center rounded-2xl text-xl "+(health.level==="good"?"bg-emerald-50 text-emerald-600":health.level==="watch"?"bg-amber-50 text-amber-600":"bg-rose-50 text-rose-600")}>{health.level==="good"?"✓":health.level==="watch"?"!":"↗"}</div><div><p className="text-base font-semibold text-slate-900">{health.label}</p><p className="mt-1 text-[11px] text-slate-400">规则筛查，不替代专业风险评估</p></div></div>
        {health.reasons.length?<ul className="mt-4 space-y-2">{health.reasons.map((reason)=><li key={reason} className="rounded-lg bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-800">• {reason}</li>)}</ul>:<p className="mt-4 rounded-lg bg-emerald-50 px-3 py-3 text-xs leading-5 text-emerald-800">当前已录入数据未触发主要风险阈值。请保持数据完整，并定期复核。</p>}
        <button onClick={()=>setView("planning")} className="mt-4 text-xs font-semibold text-indigo-600">完善财务画像 →</button>
       </div>
      </section>
      <section className="grid gap-5 xl:grid-cols-2">
       <div className={card}><SectionTitle eyebrow="ALLOCATION" title="当前资产配置" description="按资产类别汇总，目标配置在「组合配置」中设定。" action={<button onClick={()=>setView("portfolio")} className="text-xs font-semibold text-indigo-600">管理配置 →</button>}/>
        {allocationRows.some((row)=>row.current>0)?<div className="space-y-4">{allocationRows.filter((row)=>row.current>0).sort((a,b)=>b.current-a.current).map((row)=><div key={row.key}><div className="mb-1.5 flex justify-between gap-3 text-xs"><span className="font-medium text-slate-700">{row.label}</span><span className="tabular-nums text-slate-500">{money(row.current)} · {row.currentWeight.toFixed(1)}%</span></div><div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-indigo-500" style={{width:row.currentWeight+"%"}}/></div></div>)}</div>:<EmptyState title="先建立你的资产底账" detail="录入现金、存款、基金、股票和负债，系统才能计算真实的配置比例与风险敞口。" action={<button onClick={()=>{setView("assets");setShowAssetForm(true);}} className={button+" bg-indigo-600 text-white"}>添加第一项资产</button>}/>}
       </div>
       <div className={card}><SectionTitle eyebrow="NEXT ACTIONS" title="需要关注的事项" description="根据当前账本和规划参数自动生成，不会自动替你交易。"/>
        {pendingActions.length?<div className="space-y-2">{pendingActions.map((item)=><div key={item} className="flex items-start gap-3 rounded-xl bg-amber-50 px-3 py-3"><span className="mt-0.5 text-amber-600">!</span><p className="text-xs leading-5 text-amber-900">{item}</p></div>)}</div>:<div className="rounded-xl bg-emerald-50 p-4 text-xs leading-6 text-emerald-800">当前没有触发配置或流动性预警。随着资产数据和目标参数完善，系统会自动更新提醒。</div>}
        <div className="mt-4 grid grid-cols-2 gap-2"><button onClick={()=>setView("ledger")} className={button+" border border-slate-200 bg-white text-slate-700"}>记账 / 对账</button><button onClick={()=>setView("planning")} className={button+" bg-indigo-600 text-white"}>规划复利目标</button></div>
       </div>
      </section>
      <section className={card}><SectionTitle eyebrow="GOALS" title="财务目标进度" description="目标金额、当前积累与期限决定每月需要投入的金额。" action={<button onClick={()=>{setView("planning");setShowGoalForm(true);}} className="text-xs font-semibold text-indigo-600">＋ 新建目标</button>}/>
       {goals.filter((goal)=>goal.status==="active").length?<div className="grid gap-3 md:grid-cols-2">{goals.filter((goal)=>goal.status==="active").slice(0,4).map((goal)=>{const currentAmount=goalBalanceById.get(goal.id)?.currentAmount??goal.current_amount;const progress=Math.min(100,goal.target_amount>0?currentAmount/goal.target_amount*100:0);return <div key={goal.id} className="rounded-xl border border-slate-100 p-4"><div className="flex justify-between gap-3"><p className="text-sm font-semibold text-slate-800">{goal.name}</p><p className="text-xs tabular-nums text-slate-500">{progress.toFixed(1)}%</p></div><div className="mt-3 h-2 rounded-full bg-slate-100"><div className="h-2 rounded-full bg-indigo-500" style={{width:progress+"%"}}/></div><p className="mt-2 text-[11px] text-slate-400">{money(currentAmount)} / {money(goal.target_amount)} · {goal.funding_mode==="linked_assets"?"账户自动追踪":"手动积累"} · 截止 {goal.target_date}</p></div>;})}</div>:<p className="rounded-xl bg-slate-50 p-5 text-center text-xs text-slate-400">尚未建立财务目标。可以从应急储备、购房、教育或退休开始。</p>}
      </section>
      <WealthDataQuality userId={userId} assets={assets} transactions={transactions} refreshKey={qualityRefreshKey}/>
     </div>}

     {view==="portfolio"&&<div className="space-y-5">
      <section className={card}><SectionTitle eyebrow="TARGET PORTFOLIO" title="目标资产配置" description="目标权重合计必须为 100%。系统根据实际市值计算偏离，不会自动生成买卖订单。"/>
       <div className="mb-4 flex flex-wrap gap-2">{(["cautious","balanced","growth","aggressive"] as RiskLevel[]).map((level)=>{const labels:Record<RiskLevel,string>={cautious:"稳健型",balanced:"平衡型",growth:"成长型",aggressive:"进取型"};return <button key={level} onClick={()=>applyPreset(level)} className={"rounded-xl border px-3 py-2 text-xs font-semibold "+(profile.risk_level===level?"border-indigo-600 bg-indigo-600 text-white":"border-slate-200 bg-white text-slate-600")}>{labels[level]}模板</button>;})}</div>
       <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{ALLOCATION_CLASSES.map(({key,label})=><label key={key} className="rounded-xl border border-slate-200 p-3"><span className="flex justify-between text-xs font-medium text-slate-600"><span>{label}</span><span>{num(profile.target_allocation[key]).toFixed(1)}%</span></span><input className={input+" mt-2"} type="number" min="0" max="100" step="0.5" value={profile.target_allocation[key]} onChange={(event)=>setProfile((old)=>({...old,target_allocation:{...old.target_allocation,[key]:Math.max(0,num(event.target.value))}}))}/></label>)}</div>
       <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 p-4"><div><p className="text-xs text-slate-500">当前配置比例合计</p><p className={"mt-1 text-xl font-semibold "+(Math.abs(Object.values(profile.target_allocation).reduce((a,b)=>a+b,0)-100)<0.05?"text-emerald-600":"text-rose-600")}>{Object.values(profile.target_allocation).reduce((a,b)=>a+b,0).toFixed(1)}%</p></div><button disabled={saving||!extensionsReady} onClick={()=>void saveProfile()} className={button+" bg-indigo-600 text-white"}>{saving?"保存中…":"保存目标配置"}</button></div>
      </section>
      <section className={card}><SectionTitle eyebrow="DRIFT ANALYSIS" title="实际配置与目标配置差异" description={"以当前已录入资产估值 "+money(totalAssets)+" 为基数；建议阈值为偏离 3 个百分点且金额超过 ¥500。"} action={<button disabled={!extensionsReady||!totalAssets} onClick={()=>void saveRebalancePlan()} className={button+" bg-slate-900 text-white"}>保存再平衡方案</button>}/>
       <div className="overflow-x-auto"><table className="w-full min-w-[700px] text-left text-xs"><thead className="border-b border-slate-200 text-[10px] uppercase tracking-wide text-slate-400"><tr><th className="py-3">资产类别</th><th className="py-3">当前市值</th><th className="py-3">当前权重</th><th className="py-3">目标权重</th><th className="py-3">偏离</th><th className="py-3">调整金额</th></tr></thead><tbody>{allocationRows.map((row)=><tr key={row.key} className="border-b border-slate-100"><td className="py-3 font-semibold text-slate-700">{row.label}</td><td className="py-3 tabular-nums">{money(row.current)}</td><td className="py-3 tabular-nums">{row.currentWeight.toFixed(1)}%</td><td className="py-3 tabular-nums">{row.targetWeight.toFixed(1)}%</td><td className={"py-3 font-semibold tabular-nums "+(row.differenceWeight>=0?"text-emerald-600":"text-amber-600")}>{row.differenceWeight>0?"+":""}{row.differenceWeight.toFixed(1)} pp</td><td className="py-3 tabular-nums">{row.difference>=0?"+":"−"}{money(Math.abs(row.difference))}</td></tr>)}</tbody></table></div>
       {recommendations.length?<div className="mt-5 grid gap-3 md:grid-cols-2">{recommendations.map((row)=><div key={row.key} className="rounded-xl border border-slate-200 p-4"><div className="flex items-center justify-between"><p className="text-sm font-semibold text-slate-800">{row.label}</p><span className={"rounded-full px-2 py-1 text-[10px] font-semibold "+(row.difference>0?"bg-emerald-50 text-emerald-700":"bg-amber-50 text-amber-700")}>{row.action}</span></div><p className="mt-2 text-2xl font-semibold tabular-nums text-slate-950">{money(Math.abs(row.difference))}</p><p className="mt-1 text-[11px] leading-5 text-slate-500">{row.difference>0?"相对目标配置低配":"相对目标配置超配"} {Math.abs(row.differenceWeight).toFixed(1)} 个百分点。请结合交易费用、税费、流动性和产品风险决定是否调整。</p></div>)}</div>:<div className="mt-4 rounded-xl bg-emerald-50 p-4 text-xs leading-5 text-emerald-800">当前未触发再平衡阈值。若资产尚未完整录入，分析结果不代表真实组合。</div>}
      </section>
      <section className={card}>
       <SectionTitle eyebrow="MONTHLY CONTRIBUTION ROUTER" title="每月新增资金分配" description="先为每个目标预留「当前月计划」与「系统建议月投入」两者中的较高值，避免重复使用同一笔资金；再将剩余预算按各资产类别的目标缺口比例分配。"/>
       <div className="grid gap-3 sm:grid-cols-3">
        <Metric label="剩余月度投资预算" value={money(monthlyInvestmentBudget)} detail={"总月预算 "+money(effectiveMonthlyContribution)+" − 目标预算占用 "+money(committedGoalMonthlyBudget)}/>
        <Metric label="本月建议投入" value={money(newMoneyPlan.allocated)} detail="按当前低配类别缺口分配"/>
        <Metric label="暂不分配" value={money(newMoneyPlan.unallocated)} detail="超过目标缺口或没有低配类别时保留现金"/>
       </div>
       {newMoneyPlan.rows.length>0?<div className="mt-4 overflow-x-auto"><table className="w-full min-w-[620px] text-left text-xs"><thead className="border-b border-slate-200 text-[10px] text-slate-400"><tr><th className="py-3">资产类别</th><th className="py-3">当前权重</th><th className="py-3">目标权重</th><th className="py-3">配置缺口</th><th className="py-3">建议月投入</th></tr></thead><tbody>{newMoneyPlan.rows.map((row)=><tr key={row.key} className="border-b border-slate-100"><td className="py-3 font-semibold text-slate-700">{row.label}</td><td className="py-3 tabular-nums">{row.currentWeight.toFixed(1)}%</td><td className="py-3 tabular-nums">{row.targetWeight.toFixed(1)}%</td><td className="py-3 tabular-nums">{money(row.shortfall)}</td><td className="py-3 font-semibold tabular-nums text-indigo-700">{money(row.monthlyAmount)}</td></tr>)}</tbody></table></div>:<EmptyState title={monthlyInvestmentBudget<=0?"当前没有可分配的新增投资预算":"当前没有需要补足的低配类别"} detail={monthlyInvestmentBudget<=0?"请先核对每月预算与目标的当前计划/系统建议；系统不会将同一笔月结余重复分配给目标和投资组合。":"当前目标配置没有可识别的低配缺口，剩余预算暂不自动分配。你可以复核目标权重或保留资金流动性。"} />}
       <p className="mt-3 text-[10px] leading-5 text-slate-400">计算规则：建议金额按各类别目标市值缺口占比分摊，并以分为单位取整；当月预算超过全部低配缺口时，超出部分保留为未分配资金。该模块只给出资产类别层面的预算分配，不会自动选择基金、股票或下单。实际投入前仍需核对产品风险、费用、期限和流动性。</p>
      </section>
      <section className={card}><SectionTitle eyebrow="SAVED PLANS" title="已保存的再平衡方案" description="方案只保存分析结果；实际成交仍需由你在交易账本中逐笔确认。"/>
       {savedPlans.length?<div className="space-y-3">{savedPlans.map((plan)=><div key={plan.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-4"><div><p className="text-sm font-semibold text-slate-800">{plan.title}</p><p className="mt-1 text-[11px] text-slate-400">{dateLabel(plan.created_at)} · 组合估值 {money(num(plan.portfolio_value))} · {(plan.recommendations||[]).length} 项建议</p></div><div className="flex items-center gap-2"><span className={"rounded-full px-2 py-1 text-[10px] "+(plan.status==="recorded"?"bg-emerald-50 text-emerald-700":"bg-slate-100 text-slate-600")}>{plan.status==="recorded"?"已人工核对":"待处理草案"}</span>{plan.status!=="recorded"&&<button onClick={()=>void markPlanRecorded(plan)} className="text-xs font-semibold text-indigo-600">标记已人工处理</button>}</div></div>)}</div>:<p className="rounded-xl bg-slate-50 p-5 text-center text-xs text-slate-400">还没有保存的方案。先设定目标权重，再生成一份可核对的调整清单。</p>}
      </section>
     </div>}

     {view==="planning"&&<div className="space-y-5">
      <section className={card}><SectionTitle eyebrow="FINANCIAL PROFILE" title="个人财务画像" description="用真实收入、支出、可投资现金流和投资期限建立规划基线。所有金额均按人民币填写。"/>
       <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <label className="text-xs text-slate-500">手动备用月收入<input className={input+" mt-1"} type="number" min="0" value={profile.monthly_income} onChange={(e)=>setProfile((p)=>({...p,monthly_income:num(e.target.value)}))}/></label>
        <label className="text-xs text-slate-500">手动备用月支出<input className={input+" mt-1"} type="number" min="0" value={profile.monthly_expenses} onChange={(e)=>setProfile((p)=>({...p,monthly_expenses:num(e.target.value)}))}/></label>
        <label className="text-xs text-slate-500">投资预算来源<select className={input+" mt-1"} value={profile.contribution_source} disabled={!cashflowReady} onChange={(e)=>setProfile((p)=>({...p,contribution_source:e.target.value as Profile["contribution_source"]}))}><option value="manual">手动设定</option><option value="cashflow_3m">最近三个月已核对净结余</option></select></label>
         <label className="text-xs text-slate-500">每月可投资金额（人民币）<input className={input+" mt-1"} type="number" min="0" disabled={profile.contribution_source==="cashflow_3m"} value={profile.contribution_source==="cashflow_3m"?(cashflowAutoReady?effectiveMonthlyContribution:0):profile.monthly_contribution} onChange={(e)=>setProfile((p)=>({...p,monthly_contribution:num(e.target.value)}))}/><span className="mt-1 block text-[10px] text-slate-400">{profile.contribution_source==="cashflow_3m"?(cashflowAutoReady?"由三个月平均净结余扣除安全留存比例自动计算":"等待最近三个完整月份全部核对"):"手动输入的可投资预算"}</span></label>
         <label className="text-xs text-slate-500">现金流安全留存比例（%）<input className={input+" mt-1"} type="number" min="0" max="50" step="1" value={profile.cashflow_buffer_pct} disabled={profile.contribution_source!=="cashflow_3m"} onChange={(e)=>setProfile((p)=>({...p,cashflow_buffer_pct:Math.max(0,Math.min(50,num(e.target.value)))}))}/></label>
        <label className="text-xs text-slate-500">投资期限（年）<input className={input+" mt-1"} type="number" min="1" max="60" value={profile.investment_horizon_years} onChange={(e)=>setProfile((p)=>({...p,investment_horizon_years:Math.max(1,num(e.target.value))}))}/></label>
        <label className="text-xs text-slate-500">目标应急储备（月）<input className={input+" mt-1"} type="number" min="0" max="36" value={profile.emergency_months} onChange={(e)=>setProfile((p)=>({...p,emergency_months:Math.max(0,num(e.target.value))}))}/></label>
        <label className="text-xs text-slate-500">预期年化收益假设（%）<input className={input+" mt-1"} type="number" min="-50" max="100" step="0.1" value={(profile.expected_annual_return*100).toFixed(1)} onChange={(e)=>setProfile((p)=>({...p,expected_annual_return:num(e.target.value)/100}))}/></label>
        <label className="text-xs text-slate-500">通胀假设（%）<input className={input+" mt-1"} type="number" min="0" max="50" step="0.1" value={(profile.inflation_rate*100).toFixed(1)} onChange={(e)=>setProfile((p)=>({...p,inflation_rate:num(e.target.value)/100}))}/></label>
        <label className="text-xs text-slate-500">风险承受类型<select className={input+" mt-1"} value={profile.risk_level} onChange={(e)=>applyPreset(e.target.value as RiskLevel)}><option value="cautious">稳健型</option><option value="balanced">平衡型</option><option value="growth">成长型</option><option value="aggressive">进取型</option></select></label>
       </div>
       {profile.contribution_source==="cashflow_3m"&&<div className={"mt-3 rounded-xl p-3 text-[11px] leading-5 "+(cashflowAutoReady?"bg-emerald-50 text-emerald-800":"bg-amber-50 text-amber-900")}>{cashflowAutoReady?("自动预算已启用：最近三个月平均月净结余 "+money(cashflowSummary.averageMonthlyNet||0)+"，扣除 "+profile.cashflow_buffer_pct+"% 安全留存后，规划月投入为 "+money(effectiveMonthlyContribution)+"。"):"自动预算尚未启用。请进入「收支管理」录入完整收支，并核对最近三个已结束自然月；在完成前，目标分配与复利模拟按 ¥0 月投入计算。"} <button className="ml-2 font-semibold underline" onClick={()=>setView("cashflow")}>前往收支管理</button></div>}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 p-4"><div><p className="text-xs text-slate-500">可投资收入占比</p><p className="mt-1 text-xl font-semibold text-slate-900">{monthlySavingRate===null?"待填写收入":monthlySavingRate.toFixed(1)+"%"}</p><p className="mt-1 text-[10px] text-slate-400">按每月可投资金额 / 月收入计算</p></div><button disabled={!extensionsReady||saving} onClick={()=>void saveProfile()} className={button+" bg-indigo-600 text-white"}>{saving?"保存中…":"保存财务画像"}</button></div>
      </section>
      <section className={card}><SectionTitle eyebrow="COMPOUNDING SIMULATOR" title="复利增长情景" description={"以当前净资产 "+money(netWorth)+" 为初始值，按当前预算来源对应的月投入 "+money(effectiveMonthlyContribution)+" 模拟。结果为数学情景，不是收益预测。"} />
       <div className="grid gap-3 md:grid-cols-3">{[{label:"保守情景",value:conservativeProjection,rate:Math.max(-0.2,profile.expected_annual_return-0.02)},{label:"基准情景",value:baseProjection,rate:profile.expected_annual_return},{label:"乐观情景",value:optimisticProjection,rate:Math.min(0.3,profile.expected_annual_return+0.02)}].map((scenario)=><div key={scenario.label} className="rounded-2xl border border-slate-200 p-4"><p className="text-xs font-semibold text-slate-500">{scenario.label} · 年化假设 {(scenario.rate*100).toFixed(1)}%</p><p className="mt-3 text-2xl font-semibold tabular-nums text-slate-950">{money(scenario.value.nominal)}</p><p className="mt-1 text-[11px] text-slate-500">折算今日购买力 {money(scenario.value.real)}</p><div className="mt-4 border-t border-slate-100 pt-3 text-[11px] text-slate-500"><p>累计投入 {money(scenario.value.contributed)}</p><p className="mt-1">模型收益 {money(scenario.value.gain)}</p></div></div>)}</div>
       <p className="mt-4 rounded-xl bg-indigo-50 p-3 text-[11px] leading-5 text-indigo-800">模型假设每月月末投入、按月复利、收益率恒定且不计税费。真实投资存在波动、回撤、流动性和本金损失风险；通胀调整仅用于购买力比较。</p>
      </section>
      <section className={card}><SectionTitle eyebrow="GOAL-BASED PLANNING" title="目标管理" description="将目标与真实资产账户关联，按账户当前市值及分配比例自动追踪资金；也可保留手动积累方式。" action={<button onClick={()=>setShowGoalForm((old)=>!old)} className={button+" bg-indigo-600 text-white"}>＋ 新建目标</button>}/>
        {!goalLinksReady&&<p className="mb-4 rounded-xl bg-amber-50 p-3 text-[11px] leading-5 text-amber-900">账户自动追踪需要先执行 <code>202612180002_wealth_goal_asset_links.sql</code>。升级前，原有手动积累和目标分配功能不受影响。</p>}
       {showGoalForm&&<div className="mb-5 rounded-xl border border-indigo-100 bg-indigo-50/40 p-4"><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <label className="text-xs text-slate-500">目标名称<input className={input+" mt-1"} value={goalForm.name} onChange={(e)=>setGoalForm((g)=>({...g,name:e.target.value}))} placeholder="例如：应急储备 / 购房首付"/></label>
        <label className="text-xs text-slate-500">目标类别<select className={input+" mt-1"} value={goalForm.category} onChange={(e)=>setGoalForm((g)=>({...g,category:e.target.value}))}><option value="emergency">应急储备</option><option value="housing">购房</option><option value="education">教育</option><option value="retirement">退休</option><option value="travel">旅行</option><option value="general">其他</option></select></label>
         <label className="text-xs text-slate-500">目标优先级<select className={input+" mt-1"} value={goalForm.priority} onChange={(e)=>setGoalForm((g)=>({...g,priority:e.target.value}))}><option value="1">高优先级</option><option value="2">中优先级</option><option value="3">低优先级</option></select></label>
        <label className="text-xs text-slate-500">目标金额<input className={input+" mt-1"} type="number" min="1" value={goalForm.target_amount} onChange={(e)=>setGoalForm((g)=>({...g,target_amount:e.target.value}))}/></label>
        <label className="text-xs text-slate-500">期初积累（未登记流水）<input className={input+" mt-1"} type="number" min="0" value={goalForm.current_amount} onChange={(e)=>setGoalForm((g)=>({...g,current_amount:e.target.value}))}/></label>
        <label className="text-xs text-slate-500">计划每月投入<input className={input+" mt-1"} type="number" min="0" value={goalForm.monthly_contribution} onChange={(e)=>setGoalForm((g)=>({...g,monthly_contribution:e.target.value}))}/></label>
        <label className="text-xs text-slate-500">目标日期<input className={input+" mt-1"} type="date" min={today()} value={goalForm.target_date} onChange={(e)=>setGoalForm((g)=>({...g,target_date:e.target.value}))}/></label>
       </div><p className="mt-2 text-[10px] text-slate-500">期初积累用于记录创建目标前已 earmark 的资金；创建后新增投入和提取请通过目标资金流水登记，避免重复计算。</p><div className="mt-3 flex justify-end gap-2"><button onClick={()=>setShowGoalForm(false)} className={button+" border border-slate-200 bg-white text-slate-600"}>取消</button><button disabled={saving||!extensionsReady} onClick={()=>void createGoal()} className={button+" bg-indigo-600 text-white"}>{saving?"保存中…":"保存目标"}</button></div></div>}
        <div className="mb-5 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
         <div className="flex flex-wrap items-start justify-between gap-3">
          <div><p className="text-[10px] font-bold tracking-[.18em] text-indigo-500">SMART GOAL FUNDING ENGINE</p><h3 className="mt-1 text-sm font-semibold text-slate-900">目标资金分配引擎</h3><p className="mt-1 max-w-3xl text-[11px] leading-5 text-slate-500">按目标优先级分配每月预算：高优先级先满足，同一优先级按所需月投入比例分配。目标月投入按 0% 收益假设计算，避免把不确定投资回报当作必然资金来源。</p></div>
          <button disabled={saving||!extensionsReady||!goalFundingPlan.lines.some((line)=>!line.completed&&!line.overdue)} onClick={()=>void applyAllGoalRecommendations()} className={button+" bg-indigo-600 text-white"}>{saving?"处理中…":"一键采用建议分配"}</button>
         </div>
         <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          <Metric label="每月可分配预算" value={money(goalFundingPlan.monthlyBudget)} detail="来自当前选择的预算来源"/>
          <Metric label="目标合计所需月投入" value={money(goalFundingPlan.totalRequiredMonthly)} detail="不计投资收益的保守测算"/>
          <Metric label="当前建议分配" value={money(goalFundingPlan.totalRecommendedMonthly)} detail="按优先级分配后的金额"/>
          <Metric label="每月资金缺口" value={money(goalFundingPlan.monthlyShortfall)} detail={goalFundingPlan.monthlyShortfall>0?"预算不足以覆盖全部目标":"当前预算可覆盖未来目标需求"}/>
         </div>
<div className="mt-3 grid gap-2 sm:grid-cols-3"><Metric label="本月计划投入" value={money(activeGoalMonthlyPlan)} detail="所有进行中目标的月度计划合计"/><Metric label="本月已登记投入" value={money(activeGoalMonthlyActual)} detail="按资金流水日期统计，不含提取"/><Metric label="本月待执行投入" value={money(activeGoalMonthlyRemaining)} detail="计划投入减去本月已登记投入，最低为零"/></div>
         <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
          <span className="rounded-lg bg-white px-3 py-2 text-slate-600">已登记计划月投入：{money(goalFundingPlan.totalCurrentPlannedMonthly)}</span>
          <span className="rounded-lg bg-white px-3 py-2 text-slate-600">尚未分配预算：{money(goalFundingPlan.unallocatedMonthly)}</span>
          {goalFundingPlan.overdueGap>0&&<span className="rounded-lg bg-amber-100 px-3 py-2 text-amber-800">已到期目标待补足：{money(goalFundingPlan.overdueGap)}</span>}
         </div>
         {effectiveMonthlyIncome>0&&effectiveMonthlyContribution>Math.max(0,effectiveMonthlyIncome-effectiveMonthlyExpenses)+0.01&&<p className="mt-3 rounded-lg bg-amber-50 p-3 text-[11px] leading-5 text-amber-800">注意：当前每月可投资金额高于按收入减支出计算的月结余。请核对是否包含奖金、存量现金或其他收入，避免把不可持续的投入写入计划。</p>}
         {goalFundingPlan.monthlyShortfall>0&&<p className="mt-3 rounded-lg bg-amber-50 p-3 text-[11px] leading-5 text-amber-800">按当前期限和目标金额，每月仍缺少 {money(goalFundingPlan.monthlyShortfall)}。建议调整目标期限、金额或预算；系统不会通过假设高收益掩盖缺口。</p>}
         {goalFundingPlan.overdueGap>0&&<p className="mt-2 rounded-lg bg-amber-50 p-3 text-[11px] leading-5 text-amber-800">有已到期但尚未完成的目标，缺口合计 {money(goalFundingPlan.overdueGap)}。这属于待补足的一次性金额，不会错误地折算成未来月供。</p>}
         <p className="mt-3 text-[10px] leading-5 text-slate-400">说明：期初积累、投入/提取流水与账户余额是不同层次的账面记录。手动模式按期初金额加净流水计算；账户联动模式按当前市值分配比例计算，资金流水仅作审计，不重复叠加到账户市值。所有目标归属均不改变资产总账。</p>
        </div>
        {goals.length?<div className="space-y-3">{goals.map((goal)=>{
         const funding=goalFundingById.get(goal.id);
         const goalBalance=goalBalanceById.get(goal.id);const currentAmount=goalBalance?.currentAmount??goal.current_amount;const contributionSummary=goalContributionById.get(goal.id);const contributionRows=goalContributions.filter((item)=>item.goal_id===goal.id).slice(0,6);const linkedRows=goalAssetFunding.linkValues.filter((item)=>item.goalId===goal.id);
         const progress=Math.min(100,goal.target_amount>0?currentAmount/goal.target_amount*100:0);
         const categoryLabels:Record<string,string>={emergency:"应急储备",housing:"购房",education:"教育",retirement:"退休",travel:"旅行",general:"其他目标"};
         return <div key={goal.id} className="rounded-xl border border-slate-200 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
           <div><div className="flex flex-wrap items-center gap-2"><p className="text-sm font-semibold text-slate-900">{goal.name}</p><span className="rounded-md bg-slate-100 px-2 py-1 text-[10px] text-slate-500">{categoryLabels[goal.category]||goal.category}</span>{goal.status==="completed"&&<span className="rounded-md bg-emerald-50 px-2 py-1 text-[10px] text-emerald-700">已结算</span>}{goal.status!=="completed"&&funding?.completed&&<span className="rounded-md bg-emerald-50 px-2 py-1 text-[10px] text-emerald-700">金额已达标</span>}{goal.status==="active"&&funding?.overdue&&<span className="rounded-md bg-amber-50 px-2 py-1 text-[10px] text-amber-700">已到期</span>}</div><p className="mt-1 text-[11px] text-slate-400">{goal.target_date} · {funding?.overdue?"已超过目标日期":("剩余约 "+(funding?.monthsRemaining??0)+" 个月")}</p></div>
           <div className="flex flex-wrap items-center gap-2"><label className="text-[10px] text-slate-500">优先级<select className="ml-1 rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs" value={goal.priority} onChange={(e)=>setGoals((old)=>old.map((item)=>item.id===goal.id?{...item,priority:Number(e.target.value)}:item))}><option value={1}>1 · 高</option><option value={2}>2 · 中</option><option value={3}>3 · 低</option></select></label>{goal.status==="active"?<><button disabled={goal.funding_mode==="linked_assets"} onClick={()=>void updateGoalProgress(goal)} className="text-xs font-semibold text-indigo-600 disabled:text-slate-300">{goal.funding_mode==="linked_assets"?"账户自动计算":"调整期初"}</button><button disabled={!goalLedgerReady||saving} onClick={()=>void settleGoal(goal)} className="text-xs font-semibold text-emerald-700 disabled:text-slate-300">完成结算</button></>:<button disabled={saving} onClick={()=>void reopenGoal(goal)} className="text-xs font-semibold text-indigo-600">重新开启</button>}<button onClick={()=>void deleteGoal(goal)} className="text-xs font-semibold text-rose-600">删除</button></div>
          </div>
          <div className="mt-3 flex justify-between text-xs"><span className="text-slate-500">{money(currentAmount)} / {money(goal.target_amount)}</span><b className="tabular-nums text-slate-700">{progress.toFixed(1)}%</b></div>
          <div className="mt-2 h-2 rounded-full bg-slate-100"><div className="h-2 rounded-full bg-indigo-500" style={{width:progress+"%"}}/></div>
          <div className="mt-3 rounded-xl border border-slate-100 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-xs font-semibold text-slate-700">目标资金来源</p><p className="mt-1 text-[10px] text-slate-400">{goal.funding_mode==="linked_assets"?"按关联账户当前市值动态计算":"按手动录入的专属积累金额计算"}</p></div><div className="flex flex-wrap gap-2"><button disabled={!goalLinksReady||saving||goal.status==="completed"} onClick={()=>void setGoalFundingMode(goal,goal.funding_mode==="linked_assets"?"manual":"linked_assets")} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-[10px] font-semibold text-slate-700 disabled:opacity-40">{goal.funding_mode==="linked_assets"?"切换手动积累":"启用账户联动"}</button><button disabled={!goalLinksReady||saving||!goalEligiblePositions.length||goal.status==="completed"} onClick={()=>openGoalAssetLinkForm(goal)} className="rounded-lg bg-indigo-600 px-3 py-2 text-[10px] font-semibold text-white disabled:opacity-40">＋ 关联账户</button></div></div>
            {goal.funding_mode==="linked_assets"&&<p className="mt-2 text-[10px] leading-5 text-indigo-700">该目标只统计下方关联账户分配给它的市值份额；原手动积累金额保留但不参与进度。关联账户的价格或余额变化会自动反映到目标进度。</p>}
            <p className="mt-2 text-[10px] leading-5 text-slate-400">说明：账户关联属于账面资金归属，不会自动转账、创建独立子账户或改变资产账户余额；估值变化会同步影响目标进度。</p>
            {goal.funding_mode==="manual"&&linkedRows.length>0&&<p className="mt-2 text-[10px] leading-5 text-amber-700">当前为手动积累模式：下方账户关联暂不计入目标进度，但仍占用这些账户的分配比例。若要将份额分配给其他目标，请先解除关联。</p>}
            {linkedRows.length?<div className="mt-3 space-y-2">{linkedRows.map((link)=>{const source=goalAssetLinks.find((item)=>item.id===link.id);return <div key={link.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2"><div><p className="text-xs font-medium text-slate-700">{link.assetName}</p><p className="mt-1 text-[10px] text-slate-400">账户市值 {money(link.marketValue)} × {link.allocationPct.toFixed(2)}% = {money(link.allocatedAmount)}</p></div><button disabled={!source||saving} onClick={()=>source&&void deleteGoalAssetLink(source)} className="text-[10px] font-semibold text-rose-600">解除关联</button></div>;})}</div>:<p className="mt-3 text-[10px] text-slate-400">尚未关联资产账户。现金、存款和有有效估值的投资账户均可按比例分配。</p>}
            {goalLinkOpenFor===goal.id&&<div className="mt-3 grid gap-2 rounded-lg border border-indigo-100 bg-indigo-50/40 p-3 sm:grid-cols-[1.4fr_.8fr_auto]"><label className="text-[10px] text-slate-500">选择资产账户<select className={input+" mt-1 py-2"} value={goalLinkDraft.asset_id} onChange={(e)=>{const id=e.target.value;const existing=goalAssetLinks.find((item)=>item.goal_id===goal.id&&item.asset_id===id);setGoalLinkDraft({asset_id:id,allocation_pct:String(existing?.allocation_pct??goalAssetAvailablePct(id,goal.id))});}}><option value="">选择账户</option>{goalEligiblePositions.map((position)=>{const own=goalAssetLinks.find((item)=>item.goal_id===goal.id&&item.asset_id===position.asset.id);const available=goalAssetAvailablePct(position.asset.id,goal.id);return <option key={position.asset.id} value={position.asset.id} disabled={available<=0&&!own}>{position.asset.name} · {money(position.marketValue)} · 可分配 {available.toFixed(1)}%</option>;})}</select></label><label className="text-[10px] text-slate-500">分配比例（%）<input className={input+" mt-1 py-2"} type="number" min="0.01" max={goalAssetAvailablePct(goalLinkDraft.asset_id,goal.id)} step="0.01" value={goalLinkDraft.allocation_pct} onChange={(e)=>setGoalLinkDraft((old)=>({...old,allocation_pct:e.target.value}))}/></label><div className="flex items-end gap-2"><button disabled={saving||!goalLinkDraft.asset_id} onClick={()=>void saveGoalAssetLink(goal)} className="rounded-lg bg-indigo-600 px-3 py-2.5 text-[10px] font-semibold text-white disabled:opacity-40">保存关联</button><button onClick={()=>setGoalLinkOpenFor(null)} className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-[10px] text-slate-600">取消</button></div><p className="sm:col-span-3 text-[10px] text-slate-400">同一资产账户可以分配给多个目标，但所有目标分配比例合计不得超过 100%。</p></div>}
           </div>
           <div className="mt-3 rounded-xl border border-slate-100 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-xs font-semibold text-slate-700">资金投入与提取流水</p><p className="mt-1 text-[10px] text-slate-400">本月投入 {money(contributionSummary?.monthContributed??0)} · 本月提取 {money(contributionSummary?.monthWithdrawn??0)} · 累计净投入 {money(contributionSummary?.netContributions??0)}</p></div><button disabled={!goalLedgerReady||goal.status!=="active"||saving} onClick={()=>openGoalContributionForm(goal)} className="rounded-lg bg-indigo-600 px-3 py-2 text-[10px] font-semibold text-white disabled:opacity-40">＋ 记投入 / 提取</button></div>
            {goal.status==="completed"&&<p className="mt-2 text-[10px] text-emerald-700">已于 {goal.completed_at?dateLabel(goal.completed_at):"此前"} 结算，结算快照 {money(num(goal.settled_amount??currentAmount))}；历史流水保留。</p>}
            {contributionRows.length>0?<div className="mt-3 divide-y divide-slate-100">{contributionRows.map((item)=><div key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><div className="min-w-0"><p className="text-[11px] font-medium text-slate-700">{item.flow_type==="contribution"?"资金投入":"资金提取"} · {item.contribution_date}</p><p className="mt-1 truncate text-[10px] text-slate-400">{item.asset_id?(assets.find((asset)=>asset.id===item.asset_id)?.name||"关联资产"):"未关联资产"}{item.transaction_id?" · 已关联原始交易":""}{item.note?" · "+item.note:""}</p></div><div className="flex items-center gap-2"><span className={"text-xs font-semibold tabular-nums "+(item.flow_type==="contribution"?"text-emerald-700":"text-rose-600")}>{item.flow_type==="contribution"?"+":"−"}{money(num(item.amount_cny))}</span><button disabled={saving||goal.status==="completed"} onClick={()=>void deleteGoalContribution(item)} className="text-[10px] text-slate-400 hover:text-rose-600">删除归属</button></div></div>)}</div>:<p className="mt-3 text-[10px] text-slate-400">尚无资金流水。手动模式下登记的投入/提取会影响目标进度；账户联动模式下流水只作审计，进度仍以当前账户市值为准。</p>}
            {goalContributionOpenFor===goal.id&&<div className="mt-3 rounded-lg border border-indigo-100 bg-indigo-50/40 p-3">
             <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
              <label className="text-[10px] text-slate-500">流水方向<select className={input+" mt-1 py-2"} value={goalContributionDraft.flow_type} onChange={(e)=>setGoalContributionDraft((old)=>({...old,flow_type:e.target.value as "contribution"|"withdrawal",transaction_id:""}))}><option value="contribution">资金投入</option><option value="withdrawal">资金提取</option></select></label>
              <label className="text-[10px] text-slate-500">发生日期<input className={input+" mt-1 py-2"} type="date" max={today()} value={goalContributionDraft.contribution_date} onChange={(e)=>setGoalContributionDraft((old)=>({...old,contribution_date:e.target.value,transaction_id:""}))}/></label>
              <label className="text-[10px] text-slate-500">金额（人民币）<input className={input+" mt-1 py-2"} type="number" min="0.01" step="0.01" value={goalContributionDraft.amount_cny} onChange={(e)=>setGoalContributionDraft((old)=>({...old,amount_cny:e.target.value}))}/></label>
              <label className="text-[10px] text-slate-500">关联资产账户（可选）<select className={input+" mt-1 py-2"} value={goalContributionDraft.asset_id} onChange={(e)=>setGoalContributionDraft((old)=>({...old,asset_id:e.target.value}))}><option value="">不指定</option>{activeAssets.filter((asset)=>asset.asset_type!=="liability").map((asset)=><option key={asset.id} value={asset.id}>{asset.name}</option>)}</select></label>
              <label className="text-[10px] text-slate-500 sm:col-span-2 xl:col-span-4">关联原始交易 {goal.funding_mode==="linked_assets"?"（必选）":"（可选）"}<select className={input+" mt-1 py-2"} value={goalContributionDraft.transaction_id} onChange={(e)=>{const id=e.target.value;const tx=transactions.find((row)=>row.id===id);setGoalContributionDraft((old)=>({...old,transaction_id:id,asset_id:tx?.asset_id||old.asset_id,contribution_date:tx?.trade_date||old.contribution_date,amount_cny:tx?String(Math.round(num(tx.amount)*num(tx.fx_rate||1)*100)/100):old.amount_cny}));}}><option value="">不关联交易，仅登记目标资金流水</option>{visibleTransactions.filter((tx)=>{const allowed=goalContributionDraft.flow_type==="contribution"?["BUY","CASH_IN","INCOME","ADJUSTMENT"]:["SELL","CASH_OUT","FEE"];return allowed.includes(tx.transaction_type)&&!goalContributions.some((item)=>item.goal_id===goal.id&&item.transaction_id===tx.id);}).map((tx)=><option key={tx.id} value={tx.id}>{tx.trade_date} · {assets.find((asset)=>asset.id===tx.asset_id)?.name||"资产"} · {transactionTypes.find((type)=>type.value===tx.transaction_type)?.label||tx.transaction_type} · {money(num(tx.amount)*num(tx.fx_rate||1))}</option>)}</select></label>
              <label className="text-[10px] text-slate-500 sm:col-span-2 xl:col-span-4">备注（可选）<input className={input+" mt-1 py-2"} value={goalContributionDraft.note} onChange={(e)=>setGoalContributionDraft((old)=>({...old,note:e.target.value}))} placeholder="例如：12 月定投、购房资金追加、教育支出"/></label>
             </div>
             <p className="mt-2 text-[10px] leading-5 text-slate-500">{goal.funding_mode==="linked_assets"?"当前为账户联动模式：流水必须关联原始交易；账户余额变化由原交易负责，目标进度按关联账户最新市值计算。":"当前为手动积累模式：投入会增加目标进度，提取会减少目标进度。关联原始交易只建立审计关系，不会再次改变资产余额。"} 未关联原始交易时，这条记录不会修改资产账户余额。</p>
             <div className="mt-3 flex justify-end gap-2"><button onClick={()=>setGoalContributionOpenFor(null)} className={button+" border border-slate-200 bg-white text-slate-600"}>取消</button><button disabled={saving||!goalContributionDraft.amount_cny||!goalContributionDraft.contribution_date} onClick={()=>void saveGoalContribution(goal)} className={button+" bg-indigo-600 text-white"}>{saving?"保存中…":"保存流水"}</button></div>
            </div>}
           </div>
           <div className="mt-3 grid gap-2 sm:grid-cols-3">
           <div className="rounded-lg bg-slate-50 p-3"><p className="text-[10px] text-slate-400">目标所需月投入</p><p className="mt-1 text-base font-semibold text-slate-900">{money(funding?.requiredMonthly??0)}</p></div>
           <div className="rounded-lg bg-indigo-50 p-3"><p className="text-[10px] text-indigo-500">系统建议分配</p><p className="mt-1 text-base font-semibold text-indigo-900">{money(funding?.recommendedMonthly??0)}</p></div>
           <label className="rounded-lg bg-slate-50 p-3"><span className="text-[10px] text-slate-400">当前计划月投入</span><input className={input+" mt-1 py-2"} type="number" min="0" step="0.01" value={goal.monthly_contribution} onChange={(e)=>setGoals((old)=>old.map((item)=>item.id===goal.id?{...item,monthly_contribution:Math.max(0,num(e.target.value))}:item))}/></label>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
           <p className="text-[11px] text-slate-500">{funding?.overdue?("待一次性补足 "+money(funding.gap)):(funding?.completed?"该目标已完成。":("按建议分配预计覆盖目标金额的 "+(funding?.projectedCoveragePct??0).toFixed(1)+"%。"))}</p>
           <div className="flex gap-2"><button disabled={saving} onClick={()=>void saveGoalPlan(goal)} className={button+" border border-slate-200 bg-white text-slate-700"}>保存计划</button><button disabled={saving||!funding||funding.completed||funding.overdue} onClick={()=>void saveGoalPlan(goal,funding?.recommendedMonthly)} className={button+" bg-indigo-600 text-white"}>采用建议</button></div>
          </div>
         </div>;
        })}</div>:<EmptyState title="还没有财务目标" detail="可以从应急资金、购房首付、教育支出或退休储备开始。系统会按目标优先级和每月预算计算资金分配。"/>}
      </section>
     </div>}

     {view==="assets"&&<div className="space-y-5">
      <section className={card}><SectionTitle eyebrow="ASSET REGISTER" title="资产与账户" description="一个账户对应一种资产或持仓；选择行情/净值所属市场后，系统在当地交易时段每 60 秒自动获取最新可用报价；基金估算净值与正式公布净值分开标识。基金应选择净值发布地区，而非只看底层投资地区。" action={<div className="flex flex-wrap gap-2"><button onClick={()=>void importLegacyHoldings()} disabled={legacyImporting||!extensionsReady} className={button+" border border-slate-200 bg-white text-slate-700"}>{legacyImporting?"迁移中…":"导入旧版基金持仓"}</button><button onClick={()=>void refreshQuotes()} disabled={refreshing} className={button+" border border-slate-200 bg-white text-slate-700"}>{refreshing?"刷新中…":"刷新报价"}</button><button onClick={()=>setShowAssetForm((old)=>!old)} className={button+" bg-indigo-600 text-white"}>＋ 新增资产</button></div>}/>
       {showAssetForm&&<div className="mb-5 rounded-xl border border-indigo-100 bg-indigo-50/40 p-4"><h3 className="text-sm font-semibold text-slate-900">新增资产 / 账户</h3><div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <label className="text-xs text-slate-500">资产名称<input className={input+" mt-1"} value={assetForm.name} onChange={(e)=>setAssetForm((a)=>({...a,name:e.target.value}))} placeholder="例如：沪深300ETF / 招商银行"/></label>
        <label className="text-xs text-slate-500">资产类型<select className={input+" mt-1"} value={assetForm.asset_type} onChange={(e)=>updateAssetType(e.target.value as AssetType)}>{assetTypes.map((item)=><option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
        <label className="text-xs text-slate-500">配置类别<select className={input+" mt-1"} value={assetForm.allocation_class} onChange={(e)=>setAssetForm((a)=>({...a,allocation_class:e.target.value as AllocationClass}))}>{ALLOCATION_CLASSES.map((item)=><option key={item.key} value={item.key}>{item.label}</option>)}</select></label>
        <label className="text-xs text-slate-500">行情/净值所属市场<select className={input+" mt-1"} value={assetForm.market_region} onChange={(e)=>setAssetForm((a)=>({...a,market_region:e.target.value as MarketRegion}))}>{MARKET_SCHEDULES.map((item)=><option key={item.region} value={item.region}>{item.label} · {item.timezone}</option>)}</select></label>
        <label className="text-xs text-slate-500">代码（可选）<input className={input+" mt-1"} value={assetForm.ticker} onChange={(e)=>setAssetForm((a)=>({...a,ticker:e.target.value}))} placeholder={assetForm.market_region==="CN"?"六位代码，如 600519":assetForm.market_region==="HK"?"如 0700.HK":assetForm.market_region==="JP"?"如 7203.T":assetForm.market_region==="UK"?"如 VOD.L":assetForm.market_region==="EU"?"如 SAP.DE / AIR.PA":assetForm.market_region==="SG"?"如 D05.SI":"如 AAPL / MSFT"}/></label>
        <label className="text-xs text-slate-500">币种<select className={input+" mt-1"} value={assetForm.currency} onChange={(e)=>setAssetForm((a)=>({...a,currency:e.target.value,fx_to_cny:e.target.value==="CNY"?"1":a.fx_to_cny,market_region:inferMarketRegionFromCurrency(e.target.value)}))}><option>CNY</option><option>USD</option><option>HKD</option><option>JPY</option><option>EUR</option><option>GBP</option><option>SGD</option></select></label>
        <label className="text-xs text-slate-500">兑人民币汇率<input className={input+" mt-1"} type="number" min="0.000001" step="any" value={assetForm.fx_to_cny} onChange={(e)=>setAssetForm((a)=>({...a,fx_to_cny:e.target.value}))}/></label>
        <label className="text-xs text-slate-500">当前持有数量<input className={input+" mt-1"} type="number" min="0" step="any" value={assetForm.quantity} onChange={(e)=>setAssetForm((a)=>({...a,quantity:e.target.value}))}/></label>
        <label className="text-xs text-slate-500">单位成本<input className={input+" mt-1"} type="number" min="0" step="any" value={assetForm.unit_cost} onChange={(e)=>setAssetForm((a)=>({...a,unit_cost:e.target.value}))}/></label>
        <label className="text-xs text-slate-500">当前单价<input className={input+" mt-1"} type="number" min="0" step="any" disabled={assetForm.asset_type==="cash"} value={assetForm.asset_type==="cash"?"1":assetForm.current_price} onChange={(e)=>setAssetForm((a)=>({...a,current_price:e.target.value}))} placeholder="留空则暂以成本估值"/></label>
        <label className="text-xs text-slate-500">机构 / 平台<input className={input+" mt-1"} value={assetForm.institution} onChange={(e)=>setAssetForm((a)=>({...a,institution:e.target.value}))} placeholder="银行、券商、基金平台"/></label>
       </div><textarea className={input+" mt-3"} rows={2} value={assetForm.notes} onChange={(e)=>setAssetForm((a)=>({...a,notes:e.target.value}))} placeholder="备注、策略标签或产品说明"/>
        <div className="mt-3 flex justify-end gap-2"><button onClick={()=>setShowAssetForm(false)} className={button+" border border-slate-200 bg-white text-slate-600"}>取消</button><button disabled={saving||!extensionsReady} onClick={()=>void createAsset()} className={button+" bg-indigo-600 text-white"}>{saving?"保存中…":"保存资产"}</button></div>
       </div>}
       <input className={input+" mb-4 max-w-sm"} value={assetFilter} onChange={(e)=>setAssetFilter(e.target.value)} placeholder="搜索资产名称、代码或账户"/>
       {filteredAssets.length?<div className="overflow-x-auto"><table className="w-full min-w-[850px] text-left text-xs"><thead className="border-b border-slate-200 text-[10px] text-slate-400"><tr><th className="py-3">资产 / 账户</th><th className="py-3">类别</th><th className="py-3">持有数量</th><th className="py-3">当前价格</th><th className="py-3">市值</th><th className="py-3">盈亏</th><th className="py-3">估值来源 / 日期</th><th className="py-3">操作</th></tr></thead><tbody>{filteredAssets.map((p)=><tr key={p.asset.id} className="border-b border-slate-100"><td className="py-3"><p className="font-semibold text-slate-800">{p.asset.name}</p><p className="mt-1 text-[10px] text-slate-400">{p.asset.ticker||p.asset.institution||p.asset.currency}</p><select aria-label={p.asset.name+"行情市场"} className="mt-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[10px] text-slate-600" value={p.asset.market_region||"CN"} onChange={(e)=>void updateMarketRegion(p.asset,e.target.value as MarketRegion)}>{MARKET_SCHEDULES.map((item)=><option key={item.region} value={item.region}>{item.label}</option>)}</select></td><td className="py-3 text-slate-500">{assetTypes.find((x)=>x.value===p.asset.asset_type)?.label||p.asset.asset_type}<select aria-label={p.asset.name+"配置类别"} className="mt-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[10px] text-slate-600" value={p.asset.allocation_class||inferAllocationClass(p.asset.asset_type)} onChange={(e)=>void updateAllocationClass(p.asset,e.target.value as AllocationClass)}>{ALLOCATION_CLASSES.map((item)=><option key={item.key} value={item.key}>{item.label}</option>)}</select></td><td className="py-3 tabular-nums">{p.quantity.toLocaleString("zh-CN",{maximumFractionDigits:4})}</td><td className="py-3 tabular-nums">{num(p.asset.current_price).toFixed(4)}</td><td className="py-3 font-semibold tabular-nums">{money(p.marketValue)}</td><td className={"py-3 font-semibold tabular-nums "+(p.unrealized>=0?"text-rose-600":"text-emerald-600")}>{money(p.unrealized)}<p className="mt-1 text-[10px] font-normal text-slate-400">{percent(p.returnPct)}</p></td><td className="py-3 text-slate-500">{p.asset.price_source||"未注明"}<p className="mt-1 text-[10px] text-slate-400">{formatMarketTime(p.asset.price_as_of,p.asset.market_region||"CN")}</p></td><td className="py-3"><div className="flex items-center gap-2"><button onClick={()=>openTransaction(p.asset.id)} className="text-xs font-semibold text-indigo-600">记交易</button><button onClick={()=>void updateManualValuation(p.asset)} className="text-xs font-semibold text-slate-600">估值</button><button onClick={()=>void archiveAsset(p)} className="text-xs font-semibold text-rose-600">归档</button></div></td></tr>)}</tbody></table></div>:<EmptyState title="还没有资产账户" detail="先录入现金账户，再录入存款、基金、股票、ETF、债券和其他资产。没有价格或持仓的数据不会被系统自动猜测。" action={<button onClick={()=>setShowAssetForm(true)} className={button+" bg-indigo-600 text-white"}>添加第一项资产</button>}/>}
      </section>
     </div>}

     {view==="ledger"&&<div className="space-y-5">
      <section className={card}><SectionTitle eyebrow="TRANSACTION LEDGER" title="交易与资金流水" description="外部资金流、内部买卖、分红与费用分开记账；内部结算分录自动关联，不重复统计外部投入。" action={<button onClick={()=>openTransaction()} className={button+" bg-indigo-600 text-white"}>＋ 新增流水</button>}/>
       <div className="mb-4 flex flex-wrap items-center gap-2">{["ALL","BUY","SELL","INCOME","FEE","CASH_IN","CASH_OUT","ADJUSTMENT"].map((type)=><button key={type} onClick={()=>setLedgerFilter(type)} className={"rounded-lg px-3 py-2 text-[10px] font-semibold "+(ledgerFilter===type?"bg-indigo-600 text-white":"bg-slate-100 text-slate-600")}>{type==="ALL"?"全部":transactionTypes.find((item)=>item.value===type)?.label||type}</button>)}</div>
       {filteredTransactions.length?<div className="overflow-x-auto"><table className="w-full min-w-[800px] text-left text-xs"><thead className="border-b border-slate-200 text-[10px] text-slate-400"><tr><th className="py-3">日期</th><th className="py-3">资产</th><th className="py-3">类型</th><th className="py-3">数量</th><th className="py-3">成交金额</th><th className="py-3">费用</th><th className="py-3">备注</th><th className="py-3">操作</th></tr></thead><tbody>{filteredTransactions.map((tx)=><tr key={tx.id} className="border-b border-slate-100"><td className="py-3 tabular-nums text-slate-500">{tx.trade_date}</td><td className="py-3 font-semibold text-slate-700">{assets.find((asset)=>asset.id===tx.asset_id)?.name||"已归档资产"}</td><td className="py-3 text-slate-600">{transactionTypes.find((item)=>item.value===tx.transaction_type)?.label||tx.transaction_type}</td><td className="py-3 tabular-nums">{num(tx.quantity).toLocaleString("zh-CN",{maximumFractionDigits:4})}</td><td className="py-3 tabular-nums">{money(num(tx.amount)*num(tx.fx_rate||1))}</td><td className="py-3 tabular-nums">{money(num(tx.fee)*num(tx.fx_rate||1))}</td><td className="max-w-[200px] truncate py-3 text-slate-400">{cleanNote(tx.note)||"—"}</td><td className="py-3"><button onClick={()=>void deleteTransaction(tx)} className="text-xs font-semibold text-rose-600">删除</button></td></tr>)}</tbody></table></div>:<EmptyState title="还没有交易流水" detail="记录外部入金、基金申购赎回、股票买卖、分红和费用。真实的交易流水是计算收益和风险的基础。" action={<button onClick={()=>openTransaction()} className={button+" bg-indigo-600 text-white"}>录入第一笔交易</button>}/>}
      </section>
     </div>}

           {view==="cashflow"&&<div className="space-y-5">
       {!cashflowReady?<section className={card}><SectionTitle eyebrow="HOUSEHOLD CASH FLOW" title="收支账本尚未初始化" description="该模块使用独立的家庭收支账本，不会修改资产交易记录或重复计算资产余额。"/><div className="rounded-xl bg-amber-50 p-4 text-xs leading-6 text-amber-900">请先在 Supabase SQL Editor 执行仓库迁移文件 <code>supabase/migrations/202612180001_wealth_cashflow.sql</code>，然后刷新页面。完成后即可记录收入、支出、月度核对，并启用现金流驱动的投资预算。</div></section>:<>
        <section className={card}><SectionTitle eyebrow="HOUSEHOLD CASH FLOW" title="家庭收支总览" description="只记录家庭外部收入与日常支出；投资分红、利息、基金申购卖出和账户间转账请在交易账本记录，避免重复计算。" action={<button onClick={()=>setShowCashflowForm(true)} className={button+" bg-indigo-600 text-white"}>＋ 新增收支</button>}/>
         <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Metric label="本月收入" value={money(cashflowSummary.currentMonthIncome)} detail="按实际登记日期汇总"/><Metric label="本月支出" value={money(cashflowSummary.currentMonthExpense)} detail="按实际登记日期汇总"/><Metric label="本月净结余" value={money(cashflowSummary.currentMonthNet)} detail="收入减支出；不含投资浮盈亏"/><Metric label="自动预算月投入" value={cashflowAutoReady?money(cashflowSummary.safeMonthlyContribution):"待核对"} detail={cashflowAutoReady?("近三个月平均结余，留存 "+profile.cashflow_buffer_pct+"%"):"需要连续三个月完成核对"}/></div>
         <div className="mt-4 rounded-xl border border-slate-200 p-4"><div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-sm font-semibold text-slate-800">自动预算启用条件</h3><p className="mt-1 text-[10px] text-slate-400">必须核对最近三个完整自然月，当前月份不参与平均值。</p></div><span className={"rounded-lg px-3 py-2 text-[11px] font-semibold "+(cashflowAutoReady?"bg-emerald-50 text-emerald-700":"bg-amber-50 text-amber-800")}>{cashflowAutoReady?"已满足三个月核对":"尚未满足启用条件"}</span></div>
          <div className="mt-3 grid gap-2 sm:grid-cols-3">{cashflowSummary.autoSourceMonths.map((month)=><div key={month.month} className="rounded-lg bg-slate-50 p-3"><div className="flex justify-between gap-2"><b className="text-xs text-slate-700">{month.month}</b><span className={"text-[10px] "+(month.reviewed?"text-emerald-600":"text-amber-700")}>{month.reviewed?"已核对":"待核对"}</span></div><p className="mt-2 text-[10px] text-slate-400">收入 {money(month.income)}</p><p className="mt-1 text-[10px] text-slate-400">支出 {money(month.expense)}</p><p className="mt-1 text-xs font-semibold text-slate-700">净结余 {money(month.net)}</p></div>)}</div>
          {cashflowAutoReady?<p className="mt-3 text-[11px] leading-5 text-slate-600">三个月平均月收入 {money(cashflowSummary.averageMonthlyIncome||0)}，平均月支出 {money(cashflowSummary.averageMonthlyExpense||0)}，平均净结余 {money(cashflowSummary.averageMonthlyNet||0)}。按 {profile.cashflow_buffer_pct}% 安全留存后，当前可用于目标规划的月预算为 {money(cashflowSummary.safeMonthlyContribution)}。</p>:<p className="mt-3 text-[11px] leading-5 text-slate-500">完成每个月的收入、支出登记后，点击月度表中的「标记已核对」。核对代表你确认该月记录完整；新增或删除该月记录后，系统会自动取消核对。</p>}
         </div>
        </section>
        <section className={card}><SectionTitle eyebrow="MONTHLY RECONCILIATION" title="月度收支与账目核对" description="过去的月份可以标记为已核对；核对状态会决定是否允许自动预算使用该月数据。"/>
         <div className="overflow-x-auto"><table className="w-full min-w-[680px] text-left text-xs"><thead className="border-b border-slate-200 text-[10px] text-slate-400"><tr><th className="py-3">月份</th><th className="py-3">收入</th><th className="py-3">支出</th><th className="py-3">净结余</th><th className="py-3">账目状态</th><th className="py-3">操作</th></tr></thead><tbody>{[...cashflowSummary.months].reverse().map((month)=><tr key={month.month} className="border-b border-slate-100"><td className="py-3 font-semibold text-slate-700">{month.month}{month.isCurrentMonth?<span className="ml-2 text-[10px] font-normal text-indigo-500">本月</span>:null}</td><td className="py-3 tabular-nums">{money(month.income)}</td><td className="py-3 tabular-nums">{money(month.expense)}</td><td className={"py-3 font-semibold tabular-nums "+(month.net>=0?"text-slate-700":"text-rose-600")}>{money(month.net)}</td><td className="py-3">{month.isCurrentMonth?<span className="text-[10px] text-slate-400">进行中</span>:month.reviewed?<span className="text-[10px] text-emerald-600">已核对</span>:<span className="text-[10px] text-amber-700">未核对</span>}</td><td className="py-3">{!month.isCurrentMonth&&<button disabled={saving} onClick={()=>void reviewCashflowMonth(month.month)} className="text-xs font-semibold text-indigo-600">{month.reviewed?"取消核对":"标记已核对"}</button>}</td></tr>)}</tbody></table></div>
        </section>
        <section className={card}><SectionTitle eyebrow="CASH FLOW ENTRIES" title="收支明细" description="按人民币折算汇总；每笔记录保留原币种和汇率，便于审计。"/>
         <div className="mb-4 flex flex-wrap gap-2">{[{value:"ALL",label:"全部"},{value:"income",label:"收入"},{value:"expense",label:"支出"}].map((item)=><button key={item.value} onClick={()=>setCashflowFilter(item.value)} className={"rounded-lg px-3 py-2 text-[10px] font-semibold "+(cashflowFilter===item.value?"bg-indigo-600 text-white":"bg-slate-100 text-slate-600")}>{item.label}</button>)}</div>
         {filteredCashflows.length?<div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-xs"><thead className="border-b border-slate-200 text-[10px] text-slate-400"><tr><th className="py-3">日期</th><th className="py-3">类型</th><th className="py-3">类别</th><th className="py-3">原币金额</th><th className="py-3">人民币金额</th><th className="py-3">备注</th><th className="py-3">操作</th></tr></thead><tbody>{filteredCashflows.slice(0,100).map((flow)=><tr key={flow.id} className="border-b border-slate-100"><td className="py-3 tabular-nums text-slate-500">{flow.flow_date}</td><td className={"py-3 font-semibold "+(flow.flow_type==="income"?"text-emerald-600":"text-slate-700")}>{flow.flow_type==="income"?"收入":"支出"}</td><td className="py-3 text-slate-600">{(flow.flow_type==="income"?CASHFLOW_INCOME_CATEGORIES:CASHFLOW_EXPENSE_CATEGORIES).find((item)=>item.value===flow.category)?.label||flow.category}</td><td className="py-3 tabular-nums">{flow.currency} {num(flow.amount).toLocaleString("zh-CN",{minimumFractionDigits:2,maximumFractionDigits:2})}</td><td className="py-3 tabular-nums">{money(num(flow.amount)*num(flow.fx_to_cny||1))}</td><td className="max-w-[180px] truncate py-3 text-slate-400">{flow.note||"—"}</td><td className="py-3"><button onClick={()=>void deleteCashflow(flow)} className="text-xs font-semibold text-rose-600">删除</button></td></tr>)}</tbody></table><p className="mt-3 text-[10px] text-slate-400">最多显示最近 100 笔记录；月度统计使用已加载的最近 1000 笔。</p></div>:<EmptyState title="还没有家庭收支记录" detail="先录入工资、奖金、房租、餐饮、交通等真实收支，再逐月核对。投资买卖和账户间转账不要重复录入。"/>}
        </section>
       </>}
      </div>}

      {view==="risk"&&<div className="space-y-5">
       <section className={card}>
        <SectionTitle eyebrow="PORTFOLIO STRESS LAB" title="组合压力测试" description="用可编辑的假设冲击当前资产类别，观察组合可能承受的损失；这是情景分析，不是行情预测或收益保证。"/>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">{STRESS_SCENARIOS.map((scenario)=><button key={scenario.id} onClick={()=>applyStressScenario(scenario.id)} className={"rounded-xl border p-3 text-left transition "+(stressScenarioId===scenario.id?"border-indigo-500 bg-indigo-50":"border-slate-200 bg-white hover:border-indigo-300")}><span className="block text-xs font-semibold text-slate-800">{scenario.name}</span><span className="mt-1 block text-[10px] leading-5 text-slate-500">{scenario.description}</span></button>)}</div>
        <div className="mt-4 grid gap-4 xl:grid-cols-[.85fr_1.15fr]">
         <div className="rounded-xl bg-slate-50 p-4">
          <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold text-slate-800">资产类别冲击假设</h3><button onClick={()=>applyStressScenario(STRESS_SCENARIOS[0].id)} className="text-[10px] font-semibold text-indigo-600">恢复默认</button></div>
          <p className="mt-1 text-[10px] leading-5 text-slate-400">输入各类别假设涨跌幅，范围 −100% 至 +100%。修改后立即重算。</p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">{ALLOCATION_CLASSES.map(({key,label})=><label key={key} className="rounded-lg border border-slate-200 bg-white p-3"><span className="text-xs font-medium text-slate-600">{label}</span><div className="mt-1 flex items-center gap-2"><input aria-label={label+"压力冲击百分比"} className={input+" py-2"} type="number" min="-100" max="100" step="0.5" value={stressShockInputs[key]} onChange={(e)=>{setStressScenarioId("custom");setStressShockInputs((old)=>({...old,[key]:e.target.value}));}} onBlur={(e)=>setStressShockInputs((old)=>({...old,[key]:String(Math.max(-100,Math.min(100,Number(e.target.value)||0)))}))}/><span className="text-xs text-slate-400">%</span></div></label>)}</div>
         </div>
         <div className="grid gap-3 sm:grid-cols-2">
          <Metric label="当前资产组合" value={money(stressResult.currentAssetValue)} detail="不含负债"/>
          <Metric label="压力后资产估值" value={money(stressResult.stressedAssetValue)} detail="按当前持仓市值与冲击假设计算"/>
          <Metric label="压力情景损益" value={money(stressResult.impactAmount)} detail={"资产组合变化 "+percent(stressResult.impactPct)} accent={stressResult.impactAmount>=0?"text-rose-600":"text-emerald-600"}/>
          <Metric label="压力后净资产" value={money(stressResult.stressedNetWorth)} detail={"当前净资产 "+money(stressResult.currentNetWorth)+"；负债按不变处理"}/>
          <Metric label="最大单项持仓" value={concentration.topHoldingWeight===null?"—":concentration.topHoldingWeight.toFixed(1)+"%"} detail={concentration.topHoldings[0]?.name||"暂无持仓"}/>
          <Metric label="前五项持仓占比" value={concentration.topFiveWeight.toFixed(1)+"%"} detail="按当前资产市值排序"/>
         </div>
        </div>
       </section>
       <section className={card}>
        <SectionTitle eyebrow="STRESS CONTRIBUTION" title="各资产类别冲击贡献" description="将当前市值乘以对应冲击幅度，拆解组合损益来源。正值表示情景收益，负值表示情景损失。"/>
        {stressResult.rows.some((row)=>row.currentValue>0)?<div className="overflow-x-auto"><table className="w-full min-w-[680px] text-left text-xs"><thead className="border-b border-slate-200 text-[10px] text-slate-400"><tr><th className="py-3">资产类别</th><th className="py-3">当前市值</th><th className="py-3">当前权重</th><th className="py-3">假设冲击</th><th className="py-3">损益贡献</th><th className="py-3">压力后市值</th></tr></thead><tbody>{stressResult.rows.filter((row)=>row.currentValue>0).map((row)=><tr key={row.key} className="border-b border-slate-100"><td className="py-3 font-semibold text-slate-700">{row.label}</td><td className="py-3 tabular-nums">{money(row.currentValue)}</td><td className="py-3 tabular-nums">{row.currentWeight.toFixed(1)}%</td><td className={"py-3 tabular-nums "+(row.shockPct>=0?"text-rose-600":"text-emerald-600")}>{percent(row.shockPct)}</td><td className={"py-3 font-semibold tabular-nums "+(row.impactAmount>=0?"text-rose-600":"text-emerald-600")}>{money(row.impactAmount)}</td><td className="py-3 font-semibold tabular-nums">{money(row.stressedValue)}</td></tr>)}</tbody></table></div>:<EmptyState title="暂无可测试的资产持仓" detail="先在资产账户中录入真实持仓数量和估值，再运行压力测试。"/>}
       </section>
       <section className={card}>
        <SectionTitle eyebrow="CONCENTRATION CHECK" title="持仓集中度与分散程度" description="集中度按各项资产市值占比计算；有效持仓数为 1 / HHI，越高通常代表权重分布越均匀，但不代表资产之间真正独立。"/>
        <div className="grid gap-3 sm:grid-cols-3"><Metric label="有效持仓数" value={concentration.effectiveHoldings.toFixed(2)} detail={"实际持仓 "+concentration.holdingCount+" 项"}/><Metric label="HHI 集中度" value={concentration.hhi.toFixed(3)} detail="权重平方和；越高越集中"/><Metric label="前三项持仓占比" value={concentration.topThreeWeight.toFixed(1)+"%"} detail="按市值从高到低"/></div>
        {concentration.topHoldings.length?<div className="mt-4 overflow-x-auto"><table className="w-full min-w-[560px] text-left text-xs"><thead className="border-b border-slate-200 text-[10px] text-slate-400"><tr><th className="py-3">持仓</th><th className="py-3">资产类型</th><th className="py-3">市值</th><th className="py-3">组合权重</th><th className="py-3">权重分布</th></tr></thead><tbody>{concentration.topHoldings.slice(0,10).map((holding)=><tr key={holding.id} className="border-b border-slate-100"><td className="py-3 font-semibold text-slate-700">{holding.name}</td><td className="py-3 text-slate-500">{assetTypes.find((item)=>item.value===holding.assetType)?.label||holding.assetType}</td><td className="py-3 tabular-nums">{money(holding.marketValue)}</td><td className="py-3 tabular-nums">{holding.weight.toFixed(1)}%</td><td className="py-3"><div className="h-2 w-36 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-indigo-500" style={{width:holding.weight+"%"}}/></div></td></tr>)}</tbody></table></div>:<p className="mt-4 rounded-xl bg-slate-50 p-4 text-center text-xs text-slate-400">建立持仓后显示集中度分析。</p>}
       </section>
       <section className={card}>
        <SectionTitle eyebrow="ACTIONABLE FINDINGS" title="风险诊断与后续动作" description="以下为透明的规则提示，不构成自动买卖指令。"/>
        <div className="space-y-2">
         {concentration.topHoldingWeight!==null&&concentration.topHoldingWeight>=25&&<div className="rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-900">单一持仓占组合 {concentration.topHoldingWeight.toFixed(1)}%，组合结果可能对该资产较为敏感。检查是否需要设置单项持仓上限。</div>}
         {concentration.topFiveWeight>=70&&<div className="rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-900">前五项持仓占比达到 {concentration.topFiveWeight.toFixed(1)}%，建议检查资产之间是否存在相同市场或行业的重复暴露。</div>}
         {reserveMonths!==null&&reserveMonths<profile.emergency_months&&<div className="rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-900">流动性储备约 {reserveMonths.toFixed(1)} 个月，低于你设定的 {profile.emergency_months} 个月目标。优先核对现金及短期可用存款。</div>}
         {unpricedPositions.length>0&&<div className="rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-900">有 {unpricedPositions.length} 项持仓缺少估值时间或有效价格，压力测试结果可能低估或高估真实风险。先更新估值再使用结果。</div>}
         {stressResult.impactAmount<0&&stressResult.rows.length>0&&<div className="rounded-xl bg-slate-50 p-3 text-xs leading-5 text-slate-700">当前情景下，影响最大的资产类别是“{[...stressResult.rows].sort((a,b)=>a.impactAmount-b.impactAmount)[0].label}”，估算损益贡献 {money([...stressResult.rows].sort((a,b)=>a.impactAmount-b.impactAmount)[0].impactAmount)}。可调整冲击假设，观察不同市场条件下的敏感性。</div>}
         {concentration.holdingCount===0&&unpricedPositions.length===0&&<div className="rounded-xl bg-slate-50 p-3 text-xs leading-5 text-slate-600">尚无可分析的持仓。添加资产并录入数量、成本和估值后，系统会生成持仓集中度与压力测试结果。</div>}
         {concentration.holdingCount>0&&concentration.topHoldingWeight!==null&&concentration.topHoldingWeight<25&&concentration.topFiveWeight<70&&unpricedPositions.length===0&&reserveMonths!==null&&reserveMonths>=profile.emergency_months&&<div className="rounded-xl bg-emerald-50 p-3 text-xs leading-5 text-emerald-800">当前数据未触发本页设置的集中度、估值完整性和流动性提示阈值。仍需结合资产相关性、产品底层持仓和个人风险承受能力判断。</div>}
        </div>
       </section>
      </div>}

{view==="performance"&&<div className="space-y-5"><section className={card}><SectionTitle eyebrow="PORTFOLIO PERFORMANCE" title="组合收益与风险分析" description="基于每日净资产快照和外部资金流水计算；数据不足时明确显示，不用估算值填充。"/><WealthAnalytics userId={userId}/></section></div>}

     {view==="rotation"&&<MarketRotation/>}

     {view==="research"&&<div className="space-y-5">
      <section className={card}><SectionTitle eyebrow="MARKET RESEARCH" title="投资标的研究" description="通过公开行情接口检索基金和股票，查看最新可用报价及历史净值。第三方数据可能延迟或中断。"/>
       <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(e)=>{e.preventDefault();void searchMarket();}}><input className={input+" flex-1"} value={searchQuery} onChange={(e)=>setSearchQuery(e.target.value)} placeholder="输入基金名称、股票名称或六位代码"/><button disabled={searching} className={button+" bg-indigo-600 text-white"}>{searching?"搜索中…":"搜索标的"}</button></form>
       {researchError&&<p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-800">{researchError}</p>}
       {searchResults.length>0&&<div className="mt-4 grid gap-2 md:grid-cols-2 xl:grid-cols-3">{searchResults.map((item)=><button key={item.kind+item.code} onClick={()=>void selectInstrument(item)} className={"rounded-xl border p-3 text-left transition "+(selectedInstrument?.code===item.code?"border-indigo-500 bg-indigo-50":"border-slate-200 hover:border-indigo-300 hover:bg-slate-50")}><div className="flex items-center justify-between gap-2"><p className="text-sm font-semibold text-slate-800">{item.name}</p><span className="rounded-md bg-slate-100 px-2 py-1 text-[10px] text-slate-500">{item.kind==="fund"?"基金":"股票"}</span></div><p className="mt-1 text-[11px] text-slate-400">{item.code}</p></button>)}</div>}
      </section>
      {selectedInstrument&&<section className={card}><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-[10px] font-bold tracking-[.18em] text-indigo-500">INSTRUMENT PROFILE</p><h3 className="mt-1 text-xl font-semibold text-slate-950">{selectedInstrument.name}</h3><p className="mt-1 text-xs text-slate-400">{selectedInstrument.code} · {selectedInstrument.kind==="fund"?"基金":"股票"}</p></div><button onClick={addResearchAsset} className={button+" bg-indigo-600 text-white"}>＋ 加入资产账户</button></div>
       {historyLoading?<p className="mt-5 text-xs text-slate-400">正在获取行情和历史数据…</p>:<><div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Metric label={selectedInstrument.kind==="fund"?"最新公布净值":"最新可用报价"} value={instrumentQuote?.price==null?"—":instrumentQuote.price.toFixed(4)} detail={(instrumentQuote?.source||"暂无数据")+" · "+dateLabel(instrumentQuote?.time)}/><Metric label="当期涨跌" value={percent(instrumentQuote?.change)} detail="报价源提供；不等同于账户实际收益"/><Metric label="近 1 月历史回报" value={percent(historyStats?.month)} detail="基于公开历史净值"/><Metric label="历史最大回撤" value={percent(historyStats?.maxDrawdown)} detail={historyStats?historyStats.observations+" 个历史观测点":"历史数据不足"}/></div>
        {instrumentHistory.length>1&&<div className="mt-5 rounded-xl bg-slate-50 p-4"><div className="flex justify-between text-xs"><b className="text-slate-700">历史净值序列</b><span className="text-slate-400">{instrumentHistory[0].date} — {instrumentHistory.at(-1)?.date}</span></div><MiniLine values={instrumentHistory.map((point)=>point.close)}/><div className="mt-3 grid grid-cols-3 gap-2 text-xs"><div><p className="text-slate-400">近 1 周</p><b className="mt-1 block">{percent(historyStats?.week)}</b></div><div><p className="text-slate-400">近 1 年</p><b className="mt-1 block">{percent(historyStats?.year)}</b></div><div><p className="text-slate-400">年化波动率</p><b className="mt-1 block">{historyStats?historyStats.annualVolatility.toFixed(1)+"%":"—"}</b></div></div></div>}
       </>}
       <p className="mt-4 text-[10px] leading-5 text-slate-400">说明：场外基金通常按基金公司公布的日终净值估值，不存在可保证实时的官方盘中净值；历史回报不代表未来表现。股票报价源可能存在延迟，数据缺失时不进行推算填充。</p>
      </section>}
     </div>}
    </div>
   </div>
  </div>

  {showCashflowForm&&<div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/45 p-4"><div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl"><div className="flex items-center justify-between"><div><p className="text-[10px] font-bold tracking-[.18em] text-indigo-500">HOUSEHOLD CASH FLOW</p><h3 className="mt-1 text-lg font-semibold text-slate-950">新增收入 / 支出</h3></div><button onClick={()=>setShowCashflowForm(false)} className="rounded-lg px-3 py-2 text-slate-400 hover:bg-slate-100">✕</button></div>
    <div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="text-xs text-slate-500">收支类型<select className={input+" mt-1"} value={cashflowForm.flow_type} onChange={(e)=>{const type=e.target.value as CashflowType;setCashflowForm((f)=>({...f,flow_type:type,category:type==="income"?"salary":"housing"}));}}><option value="income">收入</option><option value="expense">支出</option></select></label><label className="text-xs text-slate-500">收支类别<select className={input+" mt-1"} value={cashflowForm.category} onChange={(e)=>setCashflowForm((f)=>({...f,category:e.target.value}))}>{(cashflowForm.flow_type==="income"?CASHFLOW_INCOME_CATEGORIES:CASHFLOW_EXPENSE_CATEGORIES).map((item)=><option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
     <label className="text-xs text-slate-500">发生日期<input className={input+" mt-1"} type="date" max={today()} value={cashflowForm.flow_date} onChange={(e)=>setCashflowForm((f)=>({...f,flow_date:e.target.value}))}/></label><label className="text-xs text-slate-500">金额<input className={input+" mt-1"} type="number" min="0.01" step="0.01" value={cashflowForm.amount} onChange={(e)=>setCashflowForm((f)=>({...f,amount:e.target.value}))}/></label>
     <label className="text-xs text-slate-500">币种<select className={input+" mt-1"} value={cashflowForm.currency} onChange={(e)=>setCashflowForm((f)=>({...f,currency:e.target.value,fx_to_cny:e.target.value==="CNY"?"1":f.fx_to_cny}))}><option value="CNY">CNY · 人民币</option><option value="USD">USD · 美元</option><option value="HKD">HKD · 港币</option><option value="JPY">JPY · 日元</option><option value="EUR">EUR · 欧元</option><option value="GBP">GBP · 英镑</option></select></label><label className="text-xs text-slate-500">兑人民币汇率<input className={input+" mt-1"} type="number" min="0.000001" step="any" disabled={cashflowForm.currency==="CNY"} value={cashflowForm.currency==="CNY"?"1":cashflowForm.fx_to_cny} onChange={(e)=>setCashflowForm((f)=>({...f,fx_to_cny:e.target.value}))}/></label></div>
    <textarea className={input+" mt-3"} rows={2} value={cashflowForm.note} onChange={(e)=>setCashflowForm((f)=>({...f,note:e.target.value}))} placeholder="备注，例如工资发放、房租、水电费等"/>
    <div className="mt-3 rounded-xl bg-slate-50 p-3 text-[11px] leading-5 text-slate-500">这是家庭收支账本，不会直接改变资产账户余额。投资分红、利息、基金申购卖出和资产账户之间转账请在「交易账本」中记录，不要在此重复登记。</div>
    <div className="mt-4 flex justify-end gap-2"><button onClick={()=>setShowCashflowForm(false)} className={button+" border border-slate-200 bg-white text-slate-600"}>取消</button><button disabled={saving||!cashflowReady} onClick={()=>void createCashflow()} className={button+" bg-indigo-600 text-white"}>{saving?"保存中…":"确认入账"}</button></div>
   </div></div>}

   {showTransactionForm&&<div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/45 p-4"><div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl"><div className="flex items-center justify-between"><div><p className="text-[10px] font-bold tracking-[.18em] text-indigo-500">LEDGER ENTRY</p><h3 className="mt-1 text-lg font-semibold text-slate-950">新增交易流水</h3></div><button onClick={()=>setShowTransactionForm(false)} className="rounded-lg px-3 py-2 text-slate-400 hover:bg-slate-100">✕</button></div>
   <div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="text-xs text-slate-500">交易资产<select className={input+" mt-1"} value={txForm.asset_id} onChange={(e)=>{const asset=activeAssets.find((item)=>item.id===e.target.value);setTxForm((f)=>({...f,asset_id:e.target.value,fx_rate:String(asset?.fx_to_cny||1)}));}}><option value="">选择资产</option>{activeAssets.map((asset)=><option key={asset.id} value={asset.id}>{asset.name} · {assetTypes.find((item)=>item.value===asset.asset_type)?.label}</option>)}</select></label>
    <label className="text-xs text-slate-500">交易类型<select className={input+" mt-1"} value={txForm.transaction_type} onChange={(e)=>setTxForm((f)=>({...f,transaction_type:e.target.value as TxType}))}>{transactionTypes.map((item)=><option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
    <label className="text-xs text-slate-500">交易日期<input className={input+" mt-1"} type="date" value={txForm.trade_date} onChange={(e)=>setTxForm((f)=>({...f,trade_date:e.target.value}))}/></label>
    <label className="text-xs text-slate-500">交易汇率（兑人民币）<input className={input+" mt-1"} type="number" min="0.000001" step="any" value={txForm.fx_rate} onChange={(e)=>setTxForm((f)=>({...f,fx_rate:e.target.value}))}/></label>
    {["BUY","SELL","ADJUSTMENT"].includes(txForm.transaction_type)&&<><label className="text-xs text-slate-500">数量<input className={input+" mt-1"} type="number" min="0" step="any" value={txForm.quantity} onChange={(e)=>setTxForm((f)=>({...f,quantity:e.target.value}))}/></label><label className="text-xs text-slate-500">单位价格<input className={input+" mt-1"} type="number" min="0" step="any" value={txForm.unit_price} onChange={(e)=>setTxForm((f)=>({...f,unit_price:e.target.value}))}/></label></>}
    <label className="text-xs text-slate-500">{["CASH_IN","CASH_OUT","INCOME","FEE"].includes(txForm.transaction_type)?"金额":"成交金额（留空按数量 × 单价）"}<input className={input+" mt-1"} type="number" min="0" step="any" value={txForm.amount} onChange={(e)=>setTxForm((f)=>({...f,amount:e.target.value}))}/></label>
    <label className="text-xs text-slate-500">费用<input className={input+" mt-1"} type="number" min="0" step="any" value={txForm.fee} onChange={(e)=>setTxForm((f)=>({...f,fee:e.target.value}))}/></label>
    {txForm.transaction_type!=="CASH_IN"&&txForm.transaction_type!=="CASH_OUT"&&txForm.transaction_type!=="ADJUSTMENT"&&activeAssets.find((asset)=>asset.id===txForm.asset_id)?.asset_type!=="cash"&&<><label className="text-xs text-slate-500">现金结算账户<select className={input+" mt-1"} value={txForm.cash_asset_id} onChange={(e)=>{const asset=cashAccounts.find((item)=>item.id===e.target.value);setTxForm((f)=>({...f,cash_asset_id:e.target.value,cash_fx_rate:String(asset?.fx_to_cny||1)}));}}><option value="">选择现金账户</option>{cashAccounts.map((asset)=><option key={asset.id} value={asset.id}>{asset.name} · {asset.currency}</option>)}</select></label><label className="text-xs text-slate-500">现金结算汇率<input className={input+" mt-1"} type="number" min="0.000001" step="any" value={txForm.cash_fx_rate} onChange={(e)=>setTxForm((f)=>({...f,cash_fx_rate:e.target.value}))}/></label></>}
   </div><textarea className={input+" mt-3"} rows={2} value={txForm.note} onChange={(e)=>setTxForm((f)=>({...f,note:e.target.value}))} placeholder="备注、交易理由或策略标签"/>
   <div className="mt-4 rounded-xl bg-slate-50 p-3 text-[11px] leading-5 text-slate-500">买卖、分红和费用会同步生成现金结算记录；外部转入/转出只记录真实进入或离开投资账户的资金。系统不会连接券商下单。</div>
   <div className="mt-4 flex justify-end gap-2"><button onClick={()=>setShowTransactionForm(false)} className={button+" border border-slate-200 bg-white text-slate-600"}>取消</button><button disabled={saving} onClick={()=>void createTransaction()} className={button+" bg-indigo-600 text-white"}>{saving?"保存中…":"确认入账"}</button></div>
  </div></div>}
 </main>;
}
