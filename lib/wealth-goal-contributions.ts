export type GoalContributionType = "contribution" | "withdrawal";
export type GoalContributionGoalInput = { id:string };
export type GoalContributionRecordInput = { id:string; goal_id:string; flow_type:GoalContributionType; amount_cny:number|string; contribution_date:string };
export type GoalContributionSummary = { goalId:string; totalContributed:number; totalWithdrawn:number; netContributions:number; monthContributed:number; monthWithdrawn:number; monthNet:number; eventCount:number; lastActivityDate:string|null };
export type GoalCurrentAmountInput = { fundingMode:"manual"|"linked_assets"; manualAmount:number|string; linkedAmount:number|string; netContributions:number|string; settledAmount?:number|string|null };
const finite=(value:unknown)=>Number.isFinite(Number(value))?Number(value):0;
const round2=(value:number)=>Math.round((value+Number.EPSILON)*100)/100;
/** Contribution events are an audit ledger. Only manual goals add net events to their opening balance. */
export function buildGoalContributionSummary(goals:GoalContributionGoalInput[],records:GoalContributionRecordInput[],asOfDate:string):GoalContributionSummary[]{
 const currentMonth=String(asOfDate||"").slice(0,7);
 const grouped=new Map<string,GoalContributionSummary>();
 for(const goal of goals)grouped.set(goal.id,{goalId:goal.id,totalContributed:0,totalWithdrawn:0,netContributions:0,monthContributed:0,monthWithdrawn:0,monthNet:0,eventCount:0,lastActivityDate:null});
 for(const record of records){
  const summary=grouped.get(record.goal_id),date=String(record.contribution_date||""),amount=finite(record.amount_cny);
  if(!summary||!/^\\d{4}-\\d{2}-\\d{2}$/.test(date)||date>asOfDate||amount<=0)continue;
  if(record.flow_type==="contribution")summary.totalContributed+=amount;
  else if(record.flow_type==="withdrawal")summary.totalWithdrawn+=amount;
  else continue;
  if(date.slice(0,7)===currentMonth){if(record.flow_type==="contribution")summary.monthContributed+=amount;else summary.monthWithdrawn+=amount;}
  summary.eventCount+=1;
  if(!summary.lastActivityDate||date>summary.lastActivityDate)summary.lastActivityDate=date;
 }
 return Array.from(grouped.values()).map((summary)=>({...summary,totalContributed:round2(summary.totalContributed),totalWithdrawn:round2(summary.totalWithdrawn),netContributions:round2(summary.totalContributed-summary.totalWithdrawn),monthContributed:round2(summary.monthContributed),monthWithdrawn:round2(summary.monthWithdrawn),monthNet:round2(summary.monthContributed-summary.monthWithdrawn)}));
}
/** Completed goals use their settlement snapshot; linked goals use allocated live market value. */
export function calculateGoalCurrentAmount(input:GoalCurrentAmountInput):number{
 if(input.settledAmount!==null&&input.settledAmount!==undefined&&Number.isFinite(Number(input.settledAmount)))return round2(Math.max(0,finite(input.settledAmount)));
 if(input.fundingMode==="linked_assets")return round2(Math.max(0,finite(input.linkedAmount)));
 return round2(Math.max(0,finite(input.manualAmount)+finite(input.netContributions)));
}
