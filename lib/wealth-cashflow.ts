export const CASHFLOW_INCOME_CATEGORIES = [
 { value:"salary", label:"工资薪酬" },
 { value:"bonus", label:"奖金 / 补贴" },
 { value:"business", label:"经营收入" },
 { value:"investment", label:"投资分红 / 利息" },
 { value:"rental", label:"租金收入" },
 { value:"other", label:"其他收入" }
] as const;
export const CASHFLOW_EXPENSE_CATEGORIES = [
 { value:"housing", label:"住房 / 房租" },
 { value:"food", label:"餐饮 / 食品" },
 { value:"transport", label:"交通出行" },
 { value:"health", label:"医疗健康" },
 { value:"education", label:"教育学习" },
 { value:"insurance", label:"保险" },
 { value:"entertainment", label:"娱乐休闲" },
 { value:"shopping", label:"购物日用" },
 { value:"other", label:"其他支出" }
] as const;
export type CashflowRecord = {
 id:string; flow_type:"income"|"expense"; category:string; amount:number|string;
 currency:string; fx_to_cny:number|string; flow_date:string; note?:string|null;
};
export type CashflowMonth = { month:string; income:number; expense:number; net:number; reviewed:boolean; isCurrentMonth:boolean };
export type CashflowSummary = {
 months:CashflowMonth[]; currentMonthIncome:number; currentMonthExpense:number; currentMonthNet:number;
 autoSourceMonths:{month:string;income:number;expense:number;net:number;reviewed:boolean}[];
 autoSourceReady:boolean; averageMonthlyIncome:number|null; averageMonthlyExpense:number|null;
 averageMonthlyNet:number|null; safeMonthlyContribution:number; bufferPct:number;
};
const finite=(value:unknown)=>Number.isFinite(Number(value))?Number(value):0;
const round2=(value:number)=>Math.round((value+Number.EPSILON)*100)/100;
function shiftMonth(month:string,offset:number):string{
 const [year,monthNumber]=month.split("-").map(Number);
 const date=new Date(Date.UTC(year,monthNumber-1+offset,1));
 return date.getUTCFullYear()+"-"+String(date.getUTCMonth()+1).padStart(2,"0");
}
export function previousClosedMonths(asOfDate:string,count=3):string[]{
 const current=asOfDate.slice(0,7);
 return Array.from({length:Math.max(0,Math.floor(count))},(_,index)=>shiftMonth(current,index-Math.max(0,Math.floor(count))));
}
/**
 * Build household cashflow rollups. Automatic contribution is available only after
 * the three immediately preceding full calendar months have each been explicitly reviewed.
 * Investment account transfers and trades must not be entered as household income/expense.
 */
export function buildCashflowSummary(records:CashflowRecord[],reviewedMonthStarts:string[],asOfDate:string,bufferPct=20):CashflowSummary{
 const currentMonth=asOfDate.slice(0,7);
 const grouped=new Map<string,{income:number;expense:number}>();
 for(const record of records){
  const month=String(record.flow_date||"").slice(0,7);
  if(!/^\d{4}-\d{2}$/.test(month)||!["income","expense"].includes(record.flow_type))continue;
  const amount=finite(record.amount),fx=finite(record.fx_to_cny);
  if(amount<=0||fx<=0)continue;
  const row=grouped.get(month)||{income:0,expense:0};
  row[record.flow_type]+=amount*fx;
  grouped.set(month,row);
 }
 const reviewed=new Set(reviewedMonthStarts.map((value)=>String(value).slice(0,7)));
 const monthKeys=Array.from({length:12},(_,index)=>shiftMonth(currentMonth,index-11));
 const months:CashflowMonth[]=monthKeys.map((month)=>{
  const row=grouped.get(month)||{income:0,expense:0};
  return {month,income:round2(row.income),expense:round2(row.expense),net:round2(row.income-row.expense),reviewed:reviewed.has(month),isCurrentMonth:month===currentMonth};
 });
 const autoSourceMonths=previousClosedMonths(asOfDate,3).map((month)=>{
  const row=grouped.get(month)||{income:0,expense:0};
  return {month,income:round2(row.income),expense:round2(row.expense),net:round2(row.income-row.expense),reviewed:reviewed.has(month)};
 });
 const autoSourceReady=autoSourceMonths.length===3&&autoSourceMonths.every((month)=>month.reviewed);
 const average=(key:"income"|"expense"|"net")=>autoSourceReady?round2(autoSourceMonths.reduce((sum,month)=>sum+month[key],0)/3):null;
 const averageMonthlyIncome=average("income"),averageMonthlyExpense=average("expense"),averageMonthlyNet=average("net");
 const buffer=Math.max(0,Math.min(50,finite(bufferPct)));
 const safeMonthlyContribution=autoSourceReady?round2(Math.max(0,averageMonthlyNet||0)*(1-buffer/100)):0;
 const current=grouped.get(currentMonth)||{income:0,expense:0};
 return {months,currentMonthIncome:round2(current.income),currentMonthExpense:round2(current.expense),currentMonthNet:round2(current.income-current.expense),autoSourceMonths,autoSourceReady,averageMonthlyIncome,averageMonthlyExpense,averageMonthlyNet,safeMonthlyContribution,bufferPct:buffer};
}
