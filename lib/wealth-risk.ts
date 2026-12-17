import { inferAllocationClass, ALLOCATION_CLASSES, type AllocationClass, type PositionLike } from "./wealth-os.ts";
export type StressShockSet = Record<AllocationClass, number>;
export type StressScenario = { id: string; name: string; description: string; shocks: StressShockSet };
export type ConcentrationHolding = { id: string; name: string; assetType: string; marketValue: number; weight: number };
export type ConcentrationResult = { totalValue: number; holdingCount: number; hhi: number; effectiveHoldings: number; topHoldingWeight: number | null; topThreeWeight: number; topFiveWeight: number; topHoldings: ConcentrationHolding[] };
export type StressRow = { key: AllocationClass; label: string; currentValue: number; currentWeight: number; shockPct: number; impactAmount: number; stressedValue: number };
export type StressResult = { currentAssetValue: number; currentLiabilities: number; currentNetWorth: number; impactAmount: number; impactPct: number; stressedAssetValue: number; stressedNetWorth: number; rows: StressRow[] };
export const STRESS_SCENARIOS: StressScenario[] = [
 { id:"equity-correction",name:"权益市场回撤",description:"境内权益 −25%，海外权益 −30%，黄金小幅上涨。",shocks:{cash:0,fixed_income:-2,domestic_equity:-25,overseas_equity:-30,gold:3,alternative:-35} },
 { id:"rates-up",name:"利率上行冲击",description:"固收资产承压，权益估值同步回落。",shocks:{cash:0,fixed_income:-8,domestic_equity:-10,overseas_equity:-12,gold:-6,alternative:-15} },
 { id:"stagflation",name:"滞胀情景",description:"增长放缓、通胀偏高，黄金相对受益。",shocks:{cash:-1,fixed_income:-7,domestic_equity:-18,overseas_equity:-22,gold:12,alternative:-20} },
 { id:"severe-risk-off",name:"极端避险情景",description:"权益和另类资产深度回撤，部分固收与黄金相对抗跌。",shocks:{cash:0,fixed_income:1,domestic_equity:-35,overseas_equity:-40,gold:8,alternative:-45} }
];
const clampShock=(value:number)=>Math.max(-100,Math.min(100,Number.isFinite(value)?value:0));
export function calculateConcentration(positions:PositionLike[]):ConcentrationResult{
 const holdings=positions.filter((p)=>p.asset.asset_type!=="liability"&&Number.isFinite(p.marketValue)&&p.marketValue>0).map((p)=>({id:p.asset.id,name:p.asset.name,assetType:p.asset.asset_type,marketValue:p.marketValue})).sort((a,b)=>b.marketValue-a.marketValue);
 const totalValue=holdings.reduce((sum,h)=>sum+h.marketValue,0);
 const weighted=holdings.map((h)=>({...h,weight:totalValue>0?h.marketValue/totalValue*100:0}));
 const hhi=weighted.reduce((sum,h)=>sum+(h.weight/100)**2,0);
 const weightSum=(count:number)=>weighted.slice(0,count).reduce((sum,h)=>sum+h.weight,0);
 return {totalValue,holdingCount:holdings.length,hhi,effectiveHoldings:hhi>0?1/hhi:0,topHoldingWeight:weighted[0]?.weight??null,topThreeWeight:weightSum(3),topFiveWeight:weightSum(5),topHoldings:weighted};
}
export function calculateStressTest(positions:PositionLike[],shocks:Partial<StressShockSet>):StressResult{
 const values:Record<AllocationClass,number>={cash:0,fixed_income:0,domestic_equity:0,overseas_equity:0,gold:0,alternative:0};
 let currentLiabilities=0;
 for(const p of positions){
  const value=Number.isFinite(p.marketValue)?Math.max(0,p.marketValue):0;
  if(p.asset.asset_type==="liability"){currentLiabilities+=value;continue;}
  const key=(ALLOCATION_CLASSES.some((item)=>item.key===p.asset.allocation_class)?p.asset.allocation_class:inferAllocationClass(p.asset.asset_type)) as AllocationClass;
  values[key]+=value;
 }
 const currentAssetValue=Object.values(values).reduce((sum,value)=>sum+value,0);
 const rows=ALLOCATION_CLASSES.map(({key,label})=>{
  const shockPct=clampShock(Number(shocks[key]??0)),currentValue=values[key],impactAmount=currentValue*shockPct/100;
  return {key,label,currentValue,currentWeight:currentAssetValue>0?currentValue/currentAssetValue*100:0,shockPct,impactAmount,stressedValue:Math.max(0,currentValue+impactAmount)};
 });
 const impactAmount=rows.reduce((sum,row)=>sum+row.impactAmount,0),stressedAssetValue=Math.max(0,currentAssetValue+impactAmount),currentNetWorth=currentAssetValue-currentLiabilities;
 return {currentAssetValue,currentLiabilities,currentNetWorth,impactAmount,impactPct:currentAssetValue>0?impactAmount/currentAssetValue*100:0,stressedAssetValue,stressedNetWorth:stressedAssetValue-currentLiabilities,rows};
}
