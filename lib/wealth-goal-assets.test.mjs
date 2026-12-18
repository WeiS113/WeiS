import test from "node:test";
import assert from "node:assert/strict";
import { buildGoalAssetFunding } from "./wealth-goal-assets.ts";
const goals=[{id:"g1",funding_mode:"linked_assets",current_amount:9999},{id:"g2",funding_mode:"manual",current_amount:1200}];
const positions=[
 {id:"cash",name:"现金账户",asset_type:"cash",market_value:10000},
 {id:"fund",name:"指数基金",asset_type:"fund",market_value:20000},
 {id:"debt",name:"贷款",asset_type:"liability",market_value:5000},
 {id:"archived",name:"已归档存款",asset_type:"deposit",market_value:3000,archived:true}
];
const link=(id,goal_id,asset_id,allocation_pct)=>({id,goal_id,asset_id,allocation_pct});
test("linked goal progress uses allocated current market value, not manual amount",()=>{
 const result=buildGoalAssetFunding(goals,[link("l1","g1","cash",40)],positions);
 assert.equal(result.goalBalances.find(x=>x.goalId==="g1")?.currentAmount,4000);
 assert.equal(result.goalBalances.find(x=>x.goalId==="g1")?.manualAmount,9999);
});
test("manual mode ignores linked assets while preserving their allocation record",()=>{
 const result=buildGoalAssetFunding(goals,[link("l1","g2","cash",50)],positions);
 assert.equal(result.goalBalances.find(x=>x.goalId==="g2")?.currentAmount,1200);
 assert.equal(result.goalBalances.find(x=>x.goalId==="g2")?.linkedAmount,5000);
});
test("one account can be split between goals without allocating more than its full value",()=>{
 const result=buildGoalAssetFunding(goals,[link("l1","g1","cash",30),link("l2","g2","cash",20)],positions);
 const capacity=result.assetCapacities.find(x=>x.assetId==="cash");
 assert.equal(result.goalBalances.find(x=>x.goalId==="g1")?.currentAmount,3000);
 assert.equal(result.goalBalances.find(x=>x.goalId==="g2")?.currentAmount,1200);
 assert.equal(capacity?.allocatedPct,50);
 assert.equal(capacity?.remainingPct,50);
 assert.equal(capacity?.allocatedAmount,5000);
 assert.equal(capacity?.remainingAmount,5000);
 assert.equal(capacity?.overAllocated,false);
});
test("liabilities, archived assets, unknown assets and invalid percentages are excluded",()=>{
 const result=buildGoalAssetFunding(goals,[link("l1","g1","debt",50),link("l2","g1","archived",50),link("l3","g1","missing",50),link("l4","g1","cash",150),link("l5","g1","fund",-10)],positions);
 assert.equal(result.goalBalances.find(x=>x.goalId==="g1")?.currentAmount,0);
 assert.equal(result.linkValues.length,0);
});
test("asset over-allocation is surfaced instead of silently hidden",()=>{
 const result=buildGoalAssetFunding(goals,[link("l1","g1","cash",70),link("l2","g2","cash",50)],positions);
 const capacity=result.assetCapacities.find(x=>x.assetId==="cash");
 assert.equal(capacity?.overAllocated,true);
 assert.equal(capacity?.remainingPct,0);
});
