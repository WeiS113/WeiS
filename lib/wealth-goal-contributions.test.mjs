import test from "node:test";
import assert from "node:assert/strict";
import { buildGoalContributionSummary, calculateGoalCurrentAmount } from "./wealth-goal-contributions.ts";
const goals=[{id:"home"},{id:"reserve"}];
const rows=[
 {id:"1",goal_id:"home",flow_type:"contribution",amount_cny:500,contribution_date:"2026-12-02"},
 {id:"2",goal_id:"home",flow_type:"withdrawal",amount_cny:120,contribution_date:"2026-12-08"},
 {id:"3",goal_id:"home",flow_type:"contribution",amount_cny:300,contribution_date:"2026-11-30"},
 {id:"4",goal_id:"reserve",flow_type:"contribution",amount_cny:200,contribution_date:"2026-12-15"},
 {id:"5",goal_id:"home",flow_type:"contribution",amount_cny:900,contribution_date:"2026-12-19"}
];
test("manual goal progress adds net contribution and withdrawal ledger to opening balance",()=>{
 const home=buildGoalContributionSummary(goals,rows,"2026-12-18").find(x=>x.goalId==="home");
 assert.equal(home?.totalContributed,800);assert.equal(home?.totalWithdrawn,120);assert.equal(home?.netContributions,680);
 assert.equal(calculateGoalCurrentAmount({fundingMode:"manual",manualAmount:1000,linkedAmount:9000,netContributions:home?.netContributions||0}),1680);
});
test("linked goal progress uses live allocated value and does not double count contribution ledger",()=>{
 const summary=buildGoalContributionSummary(goals,rows,"2026-12-18").find(x=>x.goalId==="home");
 assert.equal(calculateGoalCurrentAmount({fundingMode:"linked_assets",manualAmount:1000,linkedAmount:2500,netContributions:summary?.netContributions||0}),2500);
});
test("settlement snapshot is authoritative for completed goals",()=>{
 assert.equal(calculateGoalCurrentAmount({fundingMode:"linked_assets",manualAmount:1000,linkedAmount:2500,netContributions:500,settledAmount:2300}),2300);
 assert.equal(calculateGoalCurrentAmount({fundingMode:"manual",manualAmount:1000,linkedAmount:0,netContributions:500,settledAmount:0}),0);
});
test("monthly execution metrics distinguish contributions from withdrawals and ignore future events",()=>{
 const home=buildGoalContributionSummary(goals,rows,"2026-12-18").find(x=>x.goalId==="home");
 assert.equal(home?.monthContributed,500);assert.equal(home?.monthWithdrawn,120);assert.equal(home?.monthNet,380);
 assert.equal(home?.eventCount,3);assert.equal(home?.lastActivityDate,"2026-12-08");
});
test("summaries are isolated by goal and invalid or non-positive rows are ignored",()=>{
 const result=buildGoalContributionSummary(goals,[...rows,{id:"6",goal_id:"missing",flow_type:"contribution",amount_cny:100,contribution_date:"2026-12-10"},{id:"7",goal_id:"home",flow_type:"contribution",amount_cny:-50,contribution_date:"2026-12-10"}],"2026-12-18");
 assert.equal(result.find(x=>x.goalId==="reserve")?.netContributions,200);assert.equal(result.find(x=>x.goalId==="home")?.eventCount,3);
});
