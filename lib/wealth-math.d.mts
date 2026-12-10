export type LedgerAsset = {
  id: string;
  name: string;
  category: string;
  value: number;
  cost: number;
  updatedAt: string;
};
export type LedgerKind = "contribution" | "withdrawal" | "buy" | "sell" | "dividend" | "interest" | "fee" | "tax";
export type LedgerTransaction = { kind: string; amount: number; date: string; realizedPnl?: number };
export function futureValue(principal:number, monthly:number, annualReturn:number, years:number, fee?:number, inflation?:number): {fv:number;real:number;contributions:number;earnings:number;netAnnual:number};
export function requiredMonthly(target:number, principal:number, annualReturn:number, years:number, fee?:number): number;
export function xirr(transactions:LedgerTransaction[], terminalValue:number, valuationDate?:string): number | null;
export function maxDrawdown(snapshots:Array<{date:string;value:number}>): number | null;
export function applyLedgerTransaction<T extends LedgerAsset>(args:{assets:T[];kind:LedgerKind;amount:number;assetId?:string;costRemoved?:number;date?:string}):{assets:T[];costRemoved:number;realizedPnl:number};
export function portfolioProfit<T extends {value:number;cost:number}>(assets:T[], transactions:LedgerTransaction[]):{unrealized:number;realized:number;total:number};
