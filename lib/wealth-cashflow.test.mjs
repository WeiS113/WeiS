import test from "node:test";
import assert from "node:assert/strict";
import { buildCashflowSummary, previousClosedMonths } from "./wealth-cashflow.ts";
const reviewed=["2026-09-01","2026-10-01","2026-11-01"];
const flow=(id,type,date,amount,fx=1)=>({id,flow_type:type,category:"other",flow_date:date,amount,currency:"CNY",fx_to_cny:fx});
test("previous closed months are consecutive and exclude the current month",()=>{
 assert.deepEqual(previousClosedMonths("2026-12-18"),["2026-09","2026-10","2026-11"]);
 assert.deepEqual(previousClosedMonths("2025-03-01",2),["2025-01","2025-02"]);
});
test("monthly totals convert foreign currency and separate income from expenses",()=>{
 const summary=buildCashflowSummary([flow("1","income","2026-12-02",1000),flow("2","expense","2026-12-03",100,7.2)],[],"2026-12-18");
 assert.equal(summary.currentMonthIncome,1000);
 assert.equal(summary.currentMonthExpense,720);
 assert.equal(summary.currentMonthNet,280);
});
test("automatic contribution is unavailable until all three closed months are reviewed",()=>{
 const rows=[flow("1","income","2026-09-02",5000),flow("2","expense","2026-09-03",2000),flow("3","income","2026-10-02",5000),flow("4","expense","2026-10-03",2500),flow("5","income","2026-11-02",5000),flow("6","expense","2026-11-03",3000)];
 const partial=buildCashflowSummary(rows,reviewed.slice(0,2),"2026-12-18",20);
 assert.equal(partial.autoSourceReady,false);
 assert.equal(partial.safeMonthlyContribution,0);
 const ready=buildCashflowSummary(rows,reviewed,"2026-12-18",20);
 assert.equal(ready.autoSourceReady,true);
 assert.equal(ready.averageMonthlyNet,2500);
 assert.equal(ready.safeMonthlyContribution,2000);
});
test("reviewed months with no transactions count as zero rather than being skipped",()=>{
 const summary=buildCashflowSummary([flow("1","income","2026-09-02",3000),flow("2","expense","2026-09-03",1000)],reviewed,"2026-12-18",0);
 assert.equal(summary.autoSourceReady,true);
 assert.equal(summary.averageMonthlyNet,round(2000/3));
 assert.equal(summary.safeMonthlyContribution,round(2000/3));
});
test("negative average surplus never creates an investment budget",()=>{
 const summary=buildCashflowSummary([flow("1","income","2026-09-02",1000),flow("2","expense","2026-09-03",2000),flow("3","income","2026-10-02",1000),flow("4","expense","2026-10-03",2000),flow("5","income","2026-11-02",1000),flow("6","expense","2026-11-03",2000)],reviewed,"2026-12-18",20);
 assert.equal(summary.averageMonthlyNet,-1000);
 assert.equal(summary.safeMonthlyContribution,0);
});
test("buffer is clamped to the supported 0-50 percent range",()=>{
 const rows=[flow("1","income","2026-09-02",5000),flow("2","expense","2026-09-03",0.01),flow("3","income","2026-10-02",5000),flow("4","expense","2026-10-03",0.01),flow("5","income","2026-11-02",5000),flow("6","expense","2026-11-03",0.01)];
 assert.equal(buildCashflowSummary(rows,reviewed,"2026-12-18",100).bufferPct,50);
 assert.equal(buildCashflowSummary(rows,reviewed,"2026-12-18",-10).bufferPct,0);
});
function round(value){return Math.round((value+Number.EPSILON)*100)/100;}
