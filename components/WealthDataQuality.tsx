"use client";

import { useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";
import { calculateAssetPosition } from "../lib/wealth-calculations";

type Asset = {
  id: string; name: string; asset_type: string; ticker: string | null;
  currency: string; fx_to_cny: number; current_price: number;
  price_source: string; price_as_of: string | null; archived: boolean;
};
type Tx = {
  id: string; asset_id: string; transaction_type: string; trade_date: string;
  quantity: number; unit_price: number; amount: number; fee: number; fx_rate: number; note: string | null;
};
type Check = { level: "error" | "warning" | "info"; title: string; detail: string; assetId?: string };
const num = (v: unknown) => Number.isFinite(Number(v)) ? Number(v) : 0;
const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Shanghai" });
const daysOld = (value: string) => Math.floor((Date.now() - new Date(value).getTime()) / 86400000);
const money = (v: number) => "¥" + v.toLocaleString("zh-CN", { maximumFractionDigits: 2 });
const settlementMeta=(note:string|null)=>{if(!note)return null;const start=note.lastIndexOf("[[WEIS_SETTLEMENT:");if(start<0)return null;const [groupId,leg]=note.slice(start+18).split("]]")[0].split(":");return groupId&&(leg==="PRIMARY"||leg==="CASH")?{groupId,leg}:null;};

export default function WealthDataQuality({ userId, assets, transactions, refreshKey }: {
  userId: string; assets: Asset[]; transactions: Tx[]; refreshKey: number;
}) {
  const [latestSnapshot, setLatestSnapshot] = useState<string | null>(null);
  const [snapshotLoading, setSnapshotLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      setSnapshotLoading(true);
      const { data, error } = await supabase.from("wealth_daily_snapshots")
        .select("snapshot_date").eq("user_id", userId)
        .order("snapshot_date", { ascending: false }).limit(1).maybeSingle();
      if (!active) return;
      setLatestSnapshot(error ? null : data?.snapshot_date ?? null);
      setSnapshotLoading(false);
    })();
    return () => { active = false; };
  }, [userId, assets.length, transactions.length, refreshKey]);

  const checks = useMemo(() => {
    const result: Check[] = [];
    const active = assets.filter(a => !a.archived);
    const byId = new Map(active.map(a => [a.id, a]));
    const tickerGroups = new Map<string, Asset[]>();
    const heldQuantity = new Map(active.map(asset => [asset.id, calculateAssetPosition(asset, transactions).quantity]));

    for (const asset of active) {
      const hasPosition = (heldQuantity.get(asset.id) ?? 0) > 1e-8;
      const fx = num(asset.fx_to_cny);
      if (!Number.isFinite(fx) || fx <= 0) {
        result.push({ level: "error", title: "汇率无效", detail: asset.name + " 的人民币汇率必须大于 0。", assetId: asset.id });
      } else if (asset.currency === "CNY" && Math.abs(fx - 1) > 0.001) {
        result.push({ level: "warning", title: "人民币汇率不为 1", detail: asset.name + " 的币种是 CNY，但汇率为 " + fx + "。", assetId: asset.id });
      }

      if (hasPosition && !asset.price_as_of) {
        result.push({ level: "warning", title: "持仓缺少估值时间", detail: asset.name + " 有实际持仓但没有报价时间戳，当前市值无法核验。", assetId: asset.id });
      } else if (hasPosition && asset.price_as_of) {
        const age = daysOld(asset.price_as_of);
        const isMarket = Boolean(asset.ticker) && ["fund", "stock", "etf"].includes(asset.asset_type);
        const threshold = isMarket ? 7 : 30;
        if (age > threshold) {
          result.push({ level: "warning", title: "持仓估值可能过期", detail: asset.name + " 的估值已 " + age + " 天未更新（建议阈值 " + threshold + " 天）。", assetId: asset.id });
        }
      }
      if(asset.asset_type==="cash"&&Math.abs(num(asset.current_price)-1)>1e-8)result.push({level:"error",title:"现金账户单位价格异常",detail:asset.name+" 的现金账户单位价格应固定为 1。",assetId:asset.id});
      if (hasPosition && num(asset.current_price) <= 0) {
        result.push({ level: "warning", title: "持仓当前单价为零", detail: asset.name + " 仍有持仓但当前单价为 0，资产市值会被计为 0。", assetId: asset.id });
      }
      if (asset.ticker) {
        const key = asset.asset_type + ":" + asset.ticker.trim().toUpperCase();
        tickerGroups.set(key, [...(tickerGroups.get(key) ?? []), asset]);
      }
    }

    for (const [key, group] of tickerGroups) {
      if (group.length > 1) result.push({ level: "warning", title: "资产代码重复", detail: key + " 被多项资产重复使用：" + group.map(a => a.name).join("、") + "。" });
    }

    const sorted=[...transactions].sort((a,b)=>a.trade_date.localeCompare(b.trade_date));
    const settlementGroups=new Map<string,{primary:Tx[];cash:Tx[]}>();
    for(const tx of sorted){const meta=settlementMeta(tx.note);if(!meta)continue;const group=settlementGroups.get(meta.groupId)??{primary:[],cash:[]};group[meta.leg==="PRIMARY"?"primary":"cash"].push(tx);settlementGroups.set(meta.groupId,group);}
    for(const [groupId,group] of settlementGroups){if(group.primary.length!==1||group.cash.length!==1)result.push({level:"error",title:"现金结算分录不完整",detail:"关联组 "+groupId.slice(0,8)+" 缺少唯一的主交易或现金分录。"});else if(byId.get(group.cash[0].asset_id)?.asset_type!=="cash")result.push({level:"error",title:"结算账户类别错误",detail:"关联组 "+groupId.slice(0,8)+" 的结算分录没有记入现金账户。"});}
    for(const tx of transactions){const asset=byId.get(tx.asset_id);if(!asset||settlementMeta(tx.note))continue;if(asset.asset_type!=="cash"&&["BUY","SELL","INCOME","FEE"].includes(tx.transaction_type)&&!String(tx.note??"").startsWith("期初"))result.push({level:"warning",title:"历史交易缺少现金结算",detail:asset.name+" 在 "+tx.trade_date+" 的 "+tx.transaction_type+" 记录没有关联现金结算分录；请核对历史现金余额。",assetId:asset.id});}
    const quantityByAsset = new Map<string, number>();
    for (const tx of sorted) {
      const asset = byId.get(tx.asset_id);
      if (!asset) {
        if (!assets.some(a => a.id === tx.asset_id)) result.push({ level: "error", title: "交易缺少对应资产", detail: "交易 " + tx.id.slice(0, 8) + " 找不到关联资产。" });
        continue;
      }
      if (tx.trade_date > today()) {
        result.push({ level: "warning", title: "交易日期在未来", detail: asset.name + " 存在日期为 " + tx.trade_date + " 的交易。", assetId: asset.id });
      }
      if (num(tx.fx_rate) <= 0) {
        result.push({ level: "error", title: "交易汇率无效", detail: asset.name + " 在 " + tx.trade_date + " 的交易汇率不大于 0。", assetId: asset.id });
      }
      let quantity = quantityByAsset.get(tx.asset_id) ?? 0;
      if((tx.transaction_type==="CASH_IN"||tx.transaction_type==="CASH_OUT")&&asset.asset_type!=="cash")result.push({level:"error",title:"外部资金流未记入现金账户",detail:asset.name+" 的外部转入/转出应关联现金类别资产。",assetId:asset.id});
      if(tx.transaction_type==="BUY"||tx.transaction_type==="ADJUSTMENT")quantity+=num(tx.quantity);
      else if(tx.transaction_type==="CASH_IN")quantity+=Math.max(0,num(tx.amount)-num(tx.fee));
      else if(tx.transaction_type==="INCOME"&&asset.asset_type==="cash")quantity+=Math.max(0,num(tx.amount)-num(tx.fee));
      else if(tx.transaction_type==="FEE"&&asset.asset_type==="cash"){const feeAmount=num(tx.amount)+num(tx.fee);if(feeAmount>quantity+1e-8)result.push({level:"error",title:"现金费用超过余额",detail:asset.name+" 在 "+tx.trade_date+" 的费用超过当时现金余额。",assetId:asset.id});quantity=Math.max(0,quantity-feeAmount);}
      else if(tx.transaction_type==="SELL"){if(num(tx.quantity)>quantity+1e-8)result.push({level:"error",title:"卖出超过账面持仓",detail:asset.name+" 在 "+tx.trade_date+" 卖出 "+tx.quantity+"，当时账面数量仅 "+quantity+"。",assetId:asset.id});quantity=Math.max(0,quantity-num(tx.quantity));}
      else if(tx.transaction_type==="CASH_OUT"){if(num(tx.amount)+num(tx.fee)>quantity+1e-8)result.push({level:"error",title:"现金转出超过余额",detail:asset.name+" 在 "+tx.trade_date+" 转出金额及费用超过当时账面余额 "+quantity+"。",assetId:asset.id});quantity=Math.max(0,quantity-num(tx.amount)-num(tx.fee));}
      quantityByAsset.set(tx.asset_id, quantity);
    }

    if (!active.length) result.push({ level: "info", title: "尚无有效资产", detail: "添加资产后，系统会开始检查估值、汇率和交易账本。" });
    if (latestSnapshot) {
      const age = daysOld(latestSnapshot + "T00:00:00");
      if (age > 1) result.push({ level: "warning", title: "历史快照中断", detail: "最近一次资产快照是 " + latestSnapshot + "，已间隔 " + age + " 天。" });
      else result.push({ level: "info", title: "快照记录正常", detail: "最近一次资产快照日期：" + latestSnapshot + "。" });
    } else if (!snapshotLoading) {
      result.push({ level: "warning", title: "尚无历史快照", detail: "保存或自动生成一次每日快照后，才能计算净资产历史表现。" });
    }
    return result;
  }, [assets, transactions, latestSnapshot, snapshotLoading]);

  const errors = checks.filter(x => x.level === "error").length;
  const warnings = checks.filter(x => x.level === "warning").length;
  const info = checks.filter(x => x.level === "info").length;

  return <section className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_5px_22px_rgba(15,23,42,.035)] sm:p-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h2 className="font-semibold text-slate-900">数据质量中心</h2><p className="mt-1 text-xs text-slate-400">检查估值时效、汇率、资产代码、交易余额和每日快照；只提示问题，不会擅自修改账本。</p></div>
      <div className="flex gap-2 text-xs"><span className="rounded-full bg-rose-50 px-2.5 py-1 font-semibold text-rose-700">{errors} 项错误</span><span className="rounded-full bg-amber-50 px-2.5 py-1 font-semibold text-amber-700">{warnings} 项提醒</span><span className="rounded-full bg-slate-100 px-2.5 py-1 font-semibold text-slate-600">{info} 项正常</span></div>
    </div>
    {snapshotLoading ? <p className="py-6 text-sm text-slate-400">正在检查历史快照…</p> : checks.length === 0 ? <p className="py-8 text-center text-sm text-emerald-700">暂未发现明显的数据质量问题。</p> : <div className="mt-4 grid gap-2 md:grid-cols-2">{checks.map((item, i) => <div key={i} className={"rounded-xl border p-3 " + (item.level === "error" ? "border-rose-100 bg-rose-50/60" : item.level === "warning" ? "border-amber-100 bg-amber-50/60" : "border-slate-100 bg-slate-50")}><p className={"text-sm font-semibold " + (item.level === "error" ? "text-rose-800" : item.level === "warning" ? "text-amber-800" : "text-slate-700")}>{item.title}</p><p className="mt-1 text-xs leading-5 text-slate-600">{item.detail}</p></div>)}</div>}
    <p className="mt-3 text-[11px] leading-5 text-slate-400">估值时效阈值：带代码的基金/股票/ETF 为 7 天，其他资产为 30 天。该阈值用于数据质量提醒，不代表市场交易日历或官方报价保证。</p>
  </section>;
}
