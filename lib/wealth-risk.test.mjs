import test from "node:test";
import assert from "node:assert/strict";
import { calculateConcentration, calculateStressTest, STRESS_SCENARIOS } from "./wealth-risk.ts";
const positions=[
 {asset:{id:"cash",name:"现金",asset_type:"cash"},marketValue:100,quantity:100,cost:100,realized:0,unrealized:0},
 {asset:{id:"fund",name:"境内基金",asset_type:"fund"},marketValue:600,quantity:600,cost:600,realized:0,unrealized:0},
 {asset:{id:"overseas",name:"海外 ETF",asset_type:"etf",allocation_class:"overseas_equity"},marketValue:300,quantity:300,cost:300,realized:0,unrealized:0},
 {asset:{id:"loan",name:"贷款",asset_type:"liability"},marketValue:200,quantity:200,cost:200,realized:0,unrealized:0}
];
test("concentration excludes liabilities and calculates HHI and effective holdings",()=>{
 const r=calculateConcentration(positions);assert.equal(r.totalValue,1000);assert.equal(r.holdingCount,3);assert.equal(r.topHoldingWeight,60);assert.equal(r.topThreeWeight,100);assert.ok(Math.abs(r.hhi-.46)<1e-12);assert.ok(Math.abs(r.effectiveHoldings-1/.46)<1e-12);
});
test("stress test applies class shocks and leaves liabilities unchanged",()=>{
 const r=calculateStressTest(positions,{cash:0,fixed_income:0,domestic_equity:-20,overseas_equity:-10,gold:0,alternative:0});
 assert.equal(r.currentAssetValue,1000);assert.equal(r.currentLiabilities,200);assert.equal(r.currentNetWorth,800);assert.equal(r.impactAmount,-150);assert.equal(r.stressedAssetValue,850);assert.equal(r.stressedNetWorth,650);assert.equal(r.impactPct,-15);
});
test("preset stress scenarios contain six bounded assumptions",()=>{
 for(const s of STRESS_SCENARIOS){assert.equal(Object.keys(s.shocks).length,6);for(const v of Object.values(s.shocks))assert.ok(v>=-100&&v<=100);}
});
test("invalid shocks default to zero and extreme shocks are bounded",()=>{
 const r=calculateStressTest(positions,{cash:Number.NaN,fixed_income:0,domestic_equity:-200,overseas_equity:0,gold:0,alternative:0});
 assert.equal(r.rows.find((x)=>x.key==="cash")?.impactAmount,0);assert.equal(r.rows.find((x)=>x.key==="domestic_equity")?.shockPct,-100);
});
