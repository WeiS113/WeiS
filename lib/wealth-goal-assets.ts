export type GoalFundingMode = "manual" | "linked_assets";
export type GoalAssetGoalInput = { id:string; funding_mode?:GoalFundingMode; current_amount:number|string };
export type GoalAssetLinkInput = { id:string; goal_id:string; asset_id:string; allocation_pct:number|string };
export type GoalAssetPositionInput = { id:string; name?:string; asset_type:string; archived?:boolean; market_value:number|string };
export type GoalAssetLinkValue = { id:string; goalId:string; assetId:string; assetName:string; allocationPct:number; marketValue:number; allocatedAmount:number };
export type GoalAssetBalance = { goalId:string; fundingMode:GoalFundingMode; manualAmount:number; linkedAmount:number; currentAmount:number; linkedAssetCount:number };
export type GoalAssetCapacity = { assetId:string; assetName:string; marketValue:number; allocatedPct:number; remainingPct:number; allocatedAmount:number; remainingAmount:number; overAllocated:boolean };
const finite=(value:unknown)=>Number.isFinite(Number(value))?Number(value):0;
const round2=(value:number)=>Math.round((value+Number.EPSILON)*100)/100;
/** Virtual earmarking: linked goal progress is the current market value of the allocated account portion. */
export function buildGoalAssetFunding(goals:GoalAssetGoalInput[],links:GoalAssetLinkInput[],positions:GoalAssetPositionInput[]){
 const positionById=new Map(positions.filter((p)=>!p.archived&&p.asset_type!=="liability").map((p)=>[p.id,p]));
 const linkValues:GoalAssetLinkValue[]=[];
 const linkedByGoal=new Map<string,{amount:number;count:number}>();
 const allocatedByAsset=new Map<string,{pct:number;amount:number}>();
 for(const link of links){
  const position=positionById.get(link.asset_id),pct=finite(link.allocation_pct);
  if(!position||pct<=0||pct>100)continue;
  const marketValue=Math.max(0,finite(position.market_value));
  const allocatedAmount=round2(marketValue*pct/100);
  linkValues.push({id:link.id,goalId:link.goal_id,assetId:link.asset_id,assetName:position.name||link.asset_id,allocationPct:pct,marketValue,allocatedAmount});
  const goal=linkedByGoal.get(link.goal_id)||{amount:0,count:0};
  goal.amount+=allocatedAmount;goal.count+=1;linkedByGoal.set(link.goal_id,goal);
  const asset=allocatedByAsset.get(link.asset_id)||{pct:0,amount:0};
  asset.pct+=pct;asset.amount+=allocatedAmount;allocatedByAsset.set(link.asset_id,asset);
 }
 const goalBalances:GoalAssetBalance[]=goals.map((goal)=>{
  const linked=linkedByGoal.get(goal.id)||{amount:0,count:0};
  const fundingMode=goal.funding_mode==="linked_assets"?"linked_assets":"manual";
  const manualAmount=round2(Math.max(0,finite(goal.current_amount)));
  const linkedAmount=round2(linked.amount);
  return {goalId:goal.id,fundingMode,manualAmount,linkedAmount,currentAmount:fundingMode==="linked_assets"?linkedAmount:manualAmount,linkedAssetCount:linked.count};
 });
 const assetCapacities:GoalAssetCapacity[]=positions.filter((p)=>!p.archived&&p.asset_type!=="liability").map((position)=>{
  const allocation=allocatedByAsset.get(position.id)||{pct:0,amount:0};
  const marketValue=round2(Math.max(0,finite(position.market_value)));
  return {assetId:position.id,assetName:position.name||position.id,marketValue,allocatedPct:round2(allocation.pct),remainingPct:round2(Math.max(0,100-allocation.pct)),allocatedAmount:round2(allocation.amount),remainingAmount:round2(Math.max(0,marketValue-allocation.amount)),overAllocated:allocation.pct>100.0001};
 });
 return {goalBalances,linkValues,assetCapacities};
}
