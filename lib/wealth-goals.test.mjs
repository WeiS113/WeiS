import test from "node:test";
import assert from "node:assert/strict";
import { buildGoalFundingPlan } from "./wealth-goals.ts";
const asOf="2026-12-17";
const goal=(id,priority,target,months,current=0,monthly=0)=>{
 const date=new Date(asOf+"T00:00:00.000Z");date.setUTCMonth(date.getUTCMonth()+months);
 return {id,name:id,category:"general",target_amount:target,current_amount:current,monthly_contribution:monthly,target_date:date.toISOString().slice(0,10),priority,status:"active"};
};
test("required monthly contributions use a conservative zero-return basis",()=>{
 const p=buildGoalFundingPlan([goal("home",1,12000,12)],1000,asOf);assert.equal(p.lines[0].requiredMonthly,1000);assert.equal(p.lines[0].recommendedMonthly,1000);assert.equal(p.monthlyShortfall,0);
});
test("higher priority goals receive funding before lower priority goals",()=>{
 const p=buildGoalFundingPlan([goal("low",3,12000,12),goal("high",1,12000,12)],1000,asOf);assert.equal(p.lines.find(x=>x.id==="high")?.recommendedMonthly,1000);assert.equal(p.lines.find(x=>x.id==="low")?.recommendedMonthly,0);assert.equal(p.totalRequiredMonthly,2000);assert.equal(p.monthlyShortfall,1000);
});
test("goals in the same priority tier share limited budget pro rata",()=>{
 const p=buildGoalFundingPlan([goal("a",2,12000,12),goal("b",2,24000,12)],1500,asOf);assert.equal(p.lines.find(x=>x.id==="a")?.recommendedMonthly,500);assert.equal(p.lines.find(x=>x.id==="b")?.recommendedMonthly,1000);assert.equal(p.totalRecommendedMonthly,1500);
});
test("overdue goals are reported as immediate gaps and not monthly installments",()=>{
 const p=buildGoalFundingPlan([{...goal("late",1,5000,1),target_date:"2026-11-01"}],2000,asOf);assert.equal(p.lines[0].overdue,true);assert.equal(p.lines[0].requiredMonthly,0);assert.equal(p.lines[0].recommendedMonthly,0);assert.equal(p.overdueGap,5000);
});
test("completed and archived goals do not consume the budget",()=>{
 const p=buildGoalFundingPlan([{...goal("done",1,1000,12,1000)},{...goal("archived",1,10000,12),status:"archived"},goal("active",2,1200,12)],100,asOf);assert.equal(p.lines.length,2);assert.equal(p.lines.find(x=>x.id==="done")?.completed,true);assert.equal(p.lines.find(x=>x.id==="active")?.recommendedMonthly,100);
});
test("invalid budget and priority are bounded and empty goals return no allocations",()=>{
 const p=buildGoalFundingPlan([goal("x",99,1200,12)],-200,asOf);assert.equal(p.monthlyBudget,0);assert.equal(p.lines[0].priority,3);assert.equal(p.lines[0].recommendedMonthly,0);assert.equal(buildGoalFundingPlan([],1000,asOf).totalRequiredMonthly,0);
});
