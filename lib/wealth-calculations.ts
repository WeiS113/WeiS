export type WealthCalculationAsset={id:string;asset_type:string;current_price:number|string;fx_to_cny:number|string;archived?:boolean};
export type WealthCalculationTransaction={id?:string;asset_id:string;transaction_type:string;trade_date:string;created_at?:string|null;quantity:number|string;unit_price:number|string;amount:number|string;fee:number|string;fx_rate:number|string};
export type WealthPositionValues={quantity:number;cost:number;marketValue:number;unrealized:number;realized:number;returnPct:number|null;lastTrade:string|null};
const numberOrZero=(value:unknown):number=>{const parsed=Number(value);return Number.isFinite(parsed)?parsed:0;};
/** Replays one asset's ledger in trade-date / creation-time order. Costs and realized P&L are CNY. */
export function calculateAssetPosition(asset:WealthCalculationAsset,transactions:WealthCalculationTransaction[]):WealthPositionValues{
 let quantity=0,cost=0,realized=0;let lastTrade:string|null=null;
 const rows=transactions.filter(t=>t.asset_id===asset.id).sort((a,b)=>a.trade_date.localeCompare(b.trade_date)||String(a.created_at??"").localeCompare(String(b.created_at??"")));
 for(const t of rows){
  lastTrade=t.trade_date;const q=numberOrZero(t.quantity),amount=numberOrZero(t.amount),unitPrice=numberOrZero(t.unit_price),fee=numberOrZero(t.fee),fx=numberOrZero(t.fx_rate)||1;
  if(t.transaction_type==="BUY"){quantity+=q;cost+=(amount>0?amount+fee:q*unitPrice+fee)*fx;}
  else if(t.transaction_type==="SELL"){const average=quantity>0?cost/quantity:0,soldCost=Math.min(quantity,q)*average,proceeds=amount>0?amount:q*unitPrice;realized+=(proceeds-fee)*fx-soldCost;quantity=Math.max(0,quantity-q);cost=Math.max(0,cost-soldCost);}
  else if(t.transaction_type==="CASH_IN"){const received=Math.max(0,amount-fee);quantity+=received;cost+=amount*fx;}
  else if(t.transaction_type==="CASH_OUT"){const totalOut=amount+fee,average=quantity>0?cost/quantity:0,removed=Math.min(quantity,totalOut);quantity=Math.max(0,quantity-totalOut);cost=Math.max(0,cost-removed*average);realized-=fee*fx;}
  else if(t.transaction_type==="INCOME"){if(asset.asset_type==="cash")quantity+=Math.max(0,amount-fee);else realized+=(amount-fee)*fx;}
  else if(t.transaction_type==="FEE"){if(asset.asset_type==="cash")quantity=Math.max(0,quantity-amount-fee);else realized-=(amount+fee)*fx;}
  else if(t.transaction_type==="ADJUSTMENT"){quantity+=q;cost+=(amount>0?amount:q*unitPrice)*fx;}
 }
 const marketValue=quantity*numberOrZero(asset.current_price)*(numberOrZero(asset.fx_to_cny)||1),unrealized=marketValue-cost;
 return {quantity,cost,marketValue,unrealized,realized,returnPct:cost>0?((marketValue+realized-cost)/cost)*100:null,lastTrade};
}