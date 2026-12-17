export type GoalFundingInput = { id:string; name:string; category?:string; target_amount:number; current_amount:number; monthly_contribution:number; target_date:string; priority:number; status:string; };
export type GoalFundingLine = { id:string; name:string; category:string; priority:number; targetAmount:number; currentAmount:number; gap:number; monthsRemaining:number; requiredMonthly:number; currentPlannedMonthly:number; recommendedMonthly:number; monthlyPlanDifference:number; projectedAmount:number; projectedCoveragePct:number; completed:boolean; overdue:boolean; };
export type GoalFundingPlan = { monthlyBudget:number; totalRequiredMonthly:number; totalRecommendedMonthly:number; totalCurrentPlannedMonthly:number; monthlyShortfall:number; unallocatedMonthly:number; overdueGap:number; lines:GoalFundingLine[]; };
const finite=(value:unknown)=>Number.isFinite(Number(value))?Number(value):0;
const money2=(value:number)=>Math.round((value+Number.EPSILON)*100)/100;
const monthMs=365.2425/12*86400000;
function monthsUntil(targetDate:string,asOfDate:string):number{
 const target=Date.parse(targetDate+"T00:00:00.000Z"),asOf=Date.parse(asOfDate+"T00:00:00.000Z");
 if(!Number.isFinite(target)||!Number.isFinite(asOf))return 0;
 return Math.max(0,Math.ceil((target-asOf)/monthMs));
}
/** 0% return funding baseline; priority 1 is highest. Equal priorities share the tier budget pro rata. */
export function buildGoalFundingPlan(goals:GoalFundingInput[],monthlyBudget:number,asOfDate:string):GoalFundingPlan{
 const budget=money2(Math.max(0,finite(monthlyBudget)));
 const lines:GoalFundingLine[]=goals.filter((goal)=>goal.status==="active").map((goal)=>{
  const targetAmount=Math.max(0,finite(goal.target_amount)),currentAmount=Math.max(0,finite(goal.current_amount));
  const gap=money2(Math.max(0,targetAmount-currentAmount)),monthsRemaining=monthsUntil(goal.target_date,asOfDate);
  const completed=gap<=0.005,overdue=!completed&&monthsRemaining===0;
  const requiredMonthly=!completed&&!overdue&&monthsRemaining>0?money2(gap/monthsRemaining):0;
  return {id:goal.id,name:goal.name,category:goal.category||"general",priority:Math.max(1,Math.min(3,Math.floor(finite(goal.priority)||2))),targetAmount,currentAmount,gap,monthsRemaining,requiredMonthly,currentPlannedMonthly:money2(Math.max(0,finite(goal.monthly_contribution))),recommendedMonthly:0,monthlyPlanDifference:0,projectedAmount:currentAmount,projectedCoveragePct:targetAmount>0?Math.min(100,currentAmount/targetAmount*100):100,completed,overdue};
 });
 let remaining=budget;
 for(const priority of [1,2,3]){
  const tier=lines.filter((line)=>line.priority===priority&&!line.completed&&!line.overdue&&line.requiredMonthly>0);
  const demand=tier.reduce((sum,line)=>sum+line.requiredMonthly,0);
  if(demand<=0||remaining<=0)continue;
  const tierBudget=Math.min(remaining,demand);
  for(const line of tier)line.recommendedMonthly=money2(tierBudget*line.requiredMonthly/demand);
  remaining=money2(Math.max(0,remaining-tierBudget));
 }
 for(const line of lines){
  line.monthlyPlanDifference=money2(line.recommendedMonthly-line.currentPlannedMonthly);
  line.projectedAmount=money2(line.currentAmount+line.recommendedMonthly*line.monthsRemaining);
  line.projectedCoveragePct=line.targetAmount>0?Math.min(100,line.projectedAmount/line.targetAmount*100):100;
 }
 const totalRequiredMonthly=money2(lines.reduce((sum,line)=>sum+line.requiredMonthly,0));
 const totalRecommendedMonthly=money2(lines.reduce((sum,line)=>sum+line.recommendedMonthly,0));
 const totalCurrentPlannedMonthly=money2(lines.reduce((sum,line)=>sum+line.currentPlannedMonthly,0));
 const overdueGap=money2(lines.filter((line)=>line.overdue).reduce((sum,line)=>sum+line.gap,0));
 return {monthlyBudget:budget,totalRequiredMonthly,totalRecommendedMonthly,totalCurrentPlannedMonthly,monthlyShortfall:money2(Math.max(0,totalRequiredMonthly-budget)),unallocatedMonthly:money2(Math.max(0,budget-totalRecommendedMonthly)),overdueGap,lines};
}
