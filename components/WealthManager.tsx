"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { supabase } from "../lib/supabase";
import { applyLedgerTransaction, futureValue, maxDrawdown, portfolioProfit, requiredMonthly, xirr } from "../lib/wealth-math.mjs";

type AssetClass = "cash" | "bond" | "domesticEquity" | "globalEquity" | "gold" | "realEstate" | "other";
type Asset = { id: string; name: string; code: string; category: AssetClass; value: number; cost: number; updatedAt: string; note: string };
type TxKind = "opening" | "contribution" | "withdrawal" | "buy" | "sell" | "dividend" | "interest" | "fee" | "tax";
type Tx = { id: string; date: string; kind: TxKind; assetId: string; amount: number; costRemoved: number; realizedPnl: number; note: string };
type Goal = { id: string; name: string; targetAmount: number; targetDate: string; currentAmount: number; monthlyContribution: number; annualReturn: number };
type Snapshot = { date: string; value: number };
type Profile = { horizonYears: number; maxDrawdown: number; monthlyExpense: number; emergencyMonths: number; monthlyContribution: number; liabilities: number; rebalanceBand: number };
type Assumptions = { bear: number; base: number; bull: number; inflation: number; fee: number };
type WealthData = { assets: Asset[]; transactions: Tx[]; goals: Goal[]; targets: Record<AssetClass, number>; profile: Profile; assumptions: Assumptions; snapshots: Snapshot[]; updatedAt: string };
type Tab = "overview" | "portfolio" | "planning" | "transactions" | "risk";
type PlanningView = "compound" | "goals";
type FundHolding = { quantity?: number | string; cost?: number | string };
type FundPortfolio = { codes?: string[]; names?: Record<string, string>; holdings?: Record<string, FundHolding> };
type FundCatalogItem = { code: string; name: string; type: string };

const STORAGE_KEY = "weis-wealth-manager-v1";
const categories: { key: AssetClass; label: string; color: string; shock: number }[] = [
  { key: "cash", label: "现金及货币", color: "#64748b", shock: 0 },
  { key: "bond", label: "债券及固收", color: "#0d9488", shock: -5 },
  { key: "domesticEquity", label: "国内权益", color: "#4f46e5", shock: -25 },
  { key: "globalEquity", label: "海外权益", color: "#2563eb", shock: -25 },
  { key: "gold", label: "黄金及贵金属", color: "#d97706", shock: -12 },
  { key: "realEstate", label: "房地产及REITs", color: "#9333ea", shock: -18 },
  { key: "other", label: "其他资产", color: "#be123c", shock: -20 },
];
const zeroTargets: Record<AssetClass, number> = { cash: 0, bond: 0, domesticEquity: 0, globalEquity: 0, gold: 0, realEstate: 0, other: 0 };
const defaultData: WealthData = {
  assets: [], transactions: [], goals: [], targets: { ...zeroTargets },
  profile: { horizonYears: 10, maxDrawdown: 20, monthlyExpense: 0, emergencyMonths: 6, monthlyContribution: 2000, liabilities: 0, rebalanceBand: 5 },
  assumptions: { bear: -2, base: 5, bull: 8, inflation: 2, fee: 0.5 },
  snapshots: [], updatedAt: new Date(0).toISOString(),
};
const today = () => new Date().toISOString().slice(0, 10);
const uid = () => typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2);
const number = (v: unknown) => Number.isFinite(Number(v)) ? Number(v) : 0;
const money = (v: number) => "¥" + (Number.isFinite(v) ? v : 0).toLocaleString("zh-CN", { maximumFractionDigits: 2 });
const pct = (v: number | null, digits = 1) => v == null || !Number.isFinite(v) ? "—" : (v > 0 ? "+" : "") + v.toFixed(digits) + "%";
const cx = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none transition focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100";
const btn = "inline-flex items-center justify-center rounded-xl px-4 py-2.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-40";
const panel = "rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5";
const kindLabels: Record<TxKind, string> = { opening: "期初资产基准", contribution: "资金转入", withdrawal: "资金取出", buy: "买入", sell: "卖出", dividend: "分红", interest: "利息", fee: "手续费", tax: "税费" };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isTxKind(value: unknown): value is TxKind {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(kindLabels, value);
}
function normalizeData(raw: unknown): WealthData {
  const p = isRecord(raw) ? raw : {};
  const assetRows = Array.isArray(p.assets) ? p.assets : [];
  const assets: Asset[] = assetRows
    .filter((a: unknown): a is Record<string, unknown> => isRecord(a) && typeof a.name === "string" && categories.some(c => c.key === a.category))
    .map(a => ({
      id: String(a.id || uid()), name: String(a.name), code: String(a.code || ""),
      category: a.category as AssetClass, value: Math.max(0, number(a.value)), cost: Math.max(0, number(a.cost)),
      updatedAt: String(a.updatedAt || today()), note: String(a.note || "")
    }));
  const transactionRows = Array.isArray(p.transactions) ? p.transactions : [];
  const transactions: Tx[] = transactionRows
    .filter((t: unknown): t is Record<string, unknown> => isRecord(t) && isTxKind(t.kind))
    .map(t => ({
      id: String(t.id || uid()), date: String(t.date || today()), kind: t.kind as TxKind,
      assetId: String(t.assetId || ""), amount: Math.max(0, number(t.amount)),
      costRemoved: Math.max(0, number(t.costRemoved)), realizedPnl: number(t.realizedPnl), note: String(t.note || "")
    }));
  const goalRows = Array.isArray(p.goals) ? p.goals : [];
  const goals: Goal[] = goalRows
    .filter((g: unknown): g is Record<string, unknown> => isRecord(g))
    .map(g => ({
      id: String(g.id || uid()), name: String(g.name || "财务目标"),
      targetAmount: Math.max(0, number(g.targetAmount)), targetDate: typeof g.targetDate === "string" ? g.targetDate : today(),
      currentAmount: Math.max(0, number(g.currentAmount)), monthlyContribution: Math.max(0, number(g.monthlyContribution)),
      annualReturn: number(g.annualReturn ?? 4)
    }));
  const targetRaw = isRecord(p.targets) ? p.targets : {};
  const profileRaw = isRecord(p.profile) ? p.profile : {};
  const assumptionsRaw = isRecord(p.assumptions) ? p.assumptions : {};
  const snapshotRows = Array.isArray(p.snapshots) ? p.snapshots : [];
  const snapshots: Snapshot[] = snapshotRows
    .filter((s: unknown): s is Record<string, unknown> => isRecord(s) && typeof s.date === "string" && Number.isFinite(Number(s.value)))
    .map(s => ({ date: String(s.date), value: Math.max(0, number(s.value)) }))
    .slice(-365);
  return {
    assets, transactions, goals,
    targets: {
      cash: Math.min(100, Math.max(0, number(targetRaw.cash))),
      bond: Math.min(100, Math.max(0, number(targetRaw.bond))),
      domesticEquity: Math.min(100, Math.max(0, number(targetRaw.domesticEquity))),
      globalEquity: Math.min(100, Math.max(0, number(targetRaw.globalEquity))),
      gold: Math.min(100, Math.max(0, number(targetRaw.gold))),
      realEstate: Math.min(100, Math.max(0, number(targetRaw.realEstate))),
      other: Math.min(100, Math.max(0, number(targetRaw.other)))
    },
    profile: {
      horizonYears: Math.max(1, number(profileRaw.horizonYears) || defaultData.profile.horizonYears),
      maxDrawdown: Math.min(90, Math.max(1, number(profileRaw.maxDrawdown) || defaultData.profile.maxDrawdown)),
      monthlyExpense: Math.max(0, number(profileRaw.monthlyExpense)),
      emergencyMonths: Math.min(36, Math.max(1, number(profileRaw.emergencyMonths) || defaultData.profile.emergencyMonths)),
      monthlyContribution: Math.max(0, number(profileRaw.monthlyContribution)),
      liabilities: Math.max(0, number(profileRaw.liabilities)),
      rebalanceBand: Math.min(30, Math.max(1, number(profileRaw.rebalanceBand) || defaultData.profile.rebalanceBand))
    },
    assumptions: {
      bear: Math.max(-100, number(assumptionsRaw.bear ?? defaultData.assumptions.bear)),
      base: Math.max(-100, number(assumptionsRaw.base ?? defaultData.assumptions.base)),
      bull: Math.max(-100, number(assumptionsRaw.bull ?? defaultData.assumptions.bull)),
      inflation: Math.max(-99, number(assumptionsRaw.inflation ?? defaultData.assumptions.inflation)),
      fee: Math.min(100, Math.max(0, number(assumptionsRaw.fee ?? defaultData.assumptions.fee)))
    },
    snapshots,
    updatedAt: typeof p.updatedAt === "string" ? p.updatedAt : new Date(0).toISOString()
  };
}
function readLocal(): WealthData {
  try { return normalizeData(JSON.parse(localStorage.getItem(STORAGE_KEY) || "null")); } catch { return normalizeData(null); }
}
function SectionTitle({ title, note, action }: { title: string; note?: string; action?: ReactNode }) {
  return <div className="mb-4 flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-base font-bold text-slate-900">{title}</h2>{note && <p className="mt-1 text-xs leading-5 text-slate-500">{note}</p>}</div>{action}</div>;
}
function Metric({ label, value, detail, tone = "text-slate-900" }: { label: string; value: string; detail?: string; tone?: string }) {
  return <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><p className="text-xs text-slate-500">{label}</p><p className={"mt-2 text-2xl font-semibold tracking-tight tabular-nums " + tone}>{value}</p>{detail && <p className="mt-1 text-xs text-slate-400">{detail}</p>}</div>;
}
function Bar({ value, color }: { value: number; color: string }) {
  return <div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full" style={{ width: Math.max(0, Math.min(100, value)) + "%", background: color }} /></div>;
}
function yearsUntil(targetDate: string) {
  const target = new Date(targetDate + "T00:00:00").getTime();
  return Number.isFinite(target) ? Math.max(0, (target - Date.now()) / 31557600000) : 0;
}
function isOlderThan30Days(date: string) {
  const timestamp = new Date(date).getTime();
  return Number.isFinite(timestamp) && (Date.now() - timestamp) / 86400000 > 30;
}

export default function WealthManager() {
  const [data, setData] = useState<WealthData>(normalizeData(null));
  const [ready, setReady] = useState(false);
  const [cloudNote, setCloudNote] = useState("正在加载资产数据…");
  const [tab, setTab] = useState<Tab>("overview");
  const [planningView, setPlanningView] = useState<PlanningView>("compound");
  const [assetName, setAssetName] = useState("");
  const [assetCode, setAssetCode] = useState("");
  const [assetCategory, setAssetCategory] = useState<AssetClass>("domesticEquity");
  const [assetValue, setAssetValue] = useState("");
  const [assetCost, setAssetCost] = useState("");
  const [assetNote, setAssetNote] = useState("");
  const [showAssetForm, setShowAssetForm] = useState(false);
  const [valueDrafts, setValueDrafts] = useState<Record<string, string>>({});
  const [costDrafts, setCostDrafts] = useState<Record<string, string>>({});
  const [fundImporting, setFundImporting] = useState(false);
  const [fundImportNote, setFundImportNote] = useState("");
  const [txKind, setTxKind] = useState<TxKind>("contribution");
  const [txAssetId, setTxAssetId] = useState("");
  const [txAmount, setTxAmount] = useState("");
  const [txCostRemoved, setTxCostRemoved] = useState("");
  const [txDate, setTxDate] = useState(today());
  const [txNote, setTxNote] = useState("");
  const [goalName, setGoalName] = useState("");
  const [goalTarget, setGoalTarget] = useState("");
  const [goalDate, setGoalDate] = useState("");
  const [goalCurrent, setGoalCurrent] = useState("0");
  const [goalMonthly, setGoalMonthly] = useState("1000");
  const [goalReturn, setGoalReturn] = useState("4");
  const [compoundYears, setCompoundYears] = useState("20");
  const [compoundMonthly, setCompoundMonthly] = useState("2000");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let alive = true;
    async function load() {
      const local = readLocal();
      if (alive) setData(local);
      try {
        const { data: auth } = await supabase.auth.getUser();
        if (auth.user) {
          const { data: row, error } = await supabase.from("finance_wealth_plans").select("data,updated_at").eq("user_id", auth.user.id).maybeSingle();
          if (!error && row?.data) {
            const cloud = normalizeData(row.data);
            if (Date.parse(cloud.updatedAt) > Date.parse(local.updatedAt)) {
              if (alive) setData(cloud);
            } else if (local.assets.length || local.transactions.length || local.goals.length) {
              await supabase.from("finance_wealth_plans").upsert({ user_id: auth.user.id, data: local, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
            }
            if (alive) setCloudNote("账户云端数据已连接");
          } else if (error) {
            if (alive) setCloudNote("本机保存正常；云端表尚未配置，请执行金融模块升级 SQL");
          } else if (alive) setCloudNote("已登录，首次保存后将同步云端");
        } else if (alive) setCloudNote("本机保存模式；登录后可启用云端同步");
      } catch {
        if (alive) setCloudNote("本机保存模式；云端暂不可用");
      }
      if (alive) setReady(true);
    }
    void load();
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!ready) return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    const timer = window.setTimeout(async () => {
      try {
        const { data: auth } = await supabase.auth.getUser();
        if (!auth.user) { setCloudNote("本机已自动保存"); return; }
        const { error } = await supabase.from("finance_wealth_plans").upsert({ user_id: auth.user.id, data, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
        setCloudNote(error ? "本机已保存；云端同步失败，请检查数据库升级" : "本机与账户云端已同步");
      } catch { setCloudNote("本机已保存；云端暂不可用"); }
    }, 900);
    return () => window.clearTimeout(timer);
  }, [data, ready]);

  const totalAssets = data.assets.reduce((sum, a) => sum + a.value, 0);
  const cashValue = data.assets.filter(a => a.category === "cash").reduce((sum, a) => sum + a.value, 0);
  const netWorth = totalAssets - number(data.profile.liabilities);
  const invested = totalAssets - cashValue;
  const annualized = xirr(data.transactions, totalAssets, today());
  const targetTotal = categories.reduce((sum, c) => sum + number(data.targets[c.key]), 0);
  const targetComplete = Math.abs(targetTotal - 100) < 0.01;
  const emergencyCoverage = data.profile.monthlyExpense > 0 ? cashValue / data.profile.monthlyExpense : null;
  const performance = portfolioProfit(data.assets, data.transactions);
  const unrealized = performance.unrealized;
  const realized = performance.realized;
  const income = data.transactions.filter(t => t.kind === "dividend" || t.kind === "interest").reduce((sum, t) => sum + t.amount, 0);
  const costs = data.transactions.filter(t => t.kind === "fee" || t.kind === "tax").reduce((sum, t) => sum + t.amount, 0);
  const totalGain = performance.total;
  const actualByClass = categories.map(c => ({ ...c, value: data.assets.filter(a => a.category === c.key).reduce((sum, a) => sum + a.value, 0) }));
  const maxAsset = [...data.assets].sort((a, b) => b.value - a.value)[0];
  const maxAssetWeight = maxAsset && totalAssets > 0 ? maxAsset.value / totalAssets * 100 : 0;
  const dd = maxDrawdown(data.snapshots);
  const stressLoss = actualByClass.reduce((sum, c) => sum + c.value * c.shock / 100, 0);
  const staleAssets = data.assets.filter(a => a.updatedAt && isOlderThan30Days(a.updatedAt));
  const recentTx = [...data.transactions].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6);

  function update(mutator: (prev: WealthData) => WealthData) {
    const timestamp = new Date().toISOString();
    const date = timestamp.slice(0, 10);
    setData(prev => {
      const next = mutator(prev);
      const beforeValue = prev.assets.reduce((sum, asset) => sum + asset.value, 0);
      const afterValue = next.assets.reduce((sum, asset) => sum + asset.value, 0);
      let snapshots = next.snapshots;
      if (Math.abs(afterValue - beforeValue) > 1e-8) {
        const rows = [...next.snapshots];
        if (rows[rows.length - 1]?.date === date) rows[rows.length - 1] = { date, value: afterValue };
        else rows.push({ date, value: afterValue });
        snapshots = rows.slice(-365);
      }
      return { ...next, snapshots, updatedAt: timestamp };
    });
  }
  function addAsset() {
    const value = Number(assetValue);
    const enteredCost = assetCost.trim() ? Number(assetCost) : value;
    if (!assetName.trim() || !assetValue.trim() || !Number.isFinite(value) || value < 0 || !Number.isFinite(enteredCost) || enteredCost < 0) { setMessage("请填写资产名称和有效的市值、成本。"); return; }
    if (assetCode.trim() && data.assets.some(a => a.code === assetCode.trim())) { setMessage("该资产代码已存在，请更新原有资产，避免重复计算。"); return; }
    const note = assetCost.trim() ? assetNote.trim() : [assetNote.trim(), "未提供历史成本，暂以录入市值作为成本基准"].filter(Boolean).join("；");
    const item: Asset = { id: uid(), name: assetName.trim(), code: assetCode.trim(), category: assetCategory, value, cost: enteredCost, updatedAt: today(), note };
    update(prev => ({ ...prev, assets: [...prev.assets, item] }));
    setAssetName(""); setAssetCode(""); setAssetValue(""); setAssetCost(""); setAssetNote(""); setShowAssetForm(false); setMessage("资产已添加；未提供成本的资产已按录入市值建立收益基准。");
  }
  function saveAssetValue(asset: Asset) {
    const valueRaw = valueDrafts[asset.id] ?? String(asset.value);
    const costRaw = costDrafts[asset.id] ?? String(asset.cost);
    const value = Number(valueRaw), cost = Number(costRaw);
    if (valueRaw.trim() === "" || costRaw.trim() === "" || !Number.isFinite(value) || value < 0 || !Number.isFinite(cost) || cost < 0) { setMessage("资产市值和成本都必须是有效的非负数字。"); return; }
    update(prev => ({ ...prev, assets: prev.assets.map(a => a.id === asset.id ? { ...a, value, cost, updatedAt: today() } : a) }));
    setMessage(asset.name + " 的市值和成本已更新。");
  }
  function classifyFund(type: string, name: string): AssetClass {
    const text = type + " " + name;
    if (/货币/.test(text)) return "cash";
    if (/债券|固收/.test(text)) return "bond";
    if (/黄金|商品/.test(text)) return "gold";
    if (/QDII|海外|全球|美股|纳指|标普/.test(text)) return "globalEquity";
    if (/股票|指数|ETF|混合/.test(text)) return "domesticEquity";
    return "other";
  }
  async function importExistingFundHoldings() {
    setFundImporting(true);
    setFundImportNote("正在读取原基金持仓和最新公布净值…");
    try {
      const readJson = (key: string): unknown => { try { return JSON.parse(localStorage.getItem(key) || "null") as unknown; } catch { return null; } };
      const backupRaw = readJson("weis-finance-portfolio-backup-v1");
      const backup = isRecord(backupRaw) ? backupRaw : {};
      const localMetaRaw = readJson("weis-finance-portfolio-v2");
      const localMeta = isRecord(localMetaRaw) ? localMetaRaw : backup;
      const localHoldingsRaw = readJson("weis-finance-holdings") || backup.holdings;
      const localHoldings: Record<string, FundHolding> = isRecord(localHoldingsRaw) ? localHoldingsRaw as Record<string, FundHolding> : {};
      let remoteMeta: FundPortfolio = {};
      try {
        const { data: auth } = await supabase.auth.getUser();
        if (auth.user) {
          const { data: row, error } = await supabase.from("finance_portfolios").select("codes,names,holdings").eq("user_id", auth.user.id).maybeSingle();
          if (!error && isRecord(row)) {
            remoteMeta = {
              codes: Array.isArray(row.codes) ? row.codes.filter((code: unknown): code is string => typeof code === "string") : [],
              names: isRecord(row.names) ? row.names as Record<string, string> : {},
              holdings: isRecord(row.holdings) ? row.holdings as Record<string, FundHolding> : {}
            };
          }
        }
      } catch { /* Local portfolio remains a valid import source when cloud is unavailable. */ }
      const remoteHoldings = remoteMeta.holdings || {};
      const holdings: Record<string, FundHolding> = { ...remoteHoldings, ...localHoldings };
      const localCodes = Array.isArray(localMeta.codes) ? localMeta.codes.filter((code: unknown): code is string => typeof code === "string") : [];
      const codeCandidates = [...(remoteMeta.codes || []), ...localCodes, ...Object.keys(holdings)];
      const codes = [...new Set(codeCandidates)].filter(code => /^\d{6}$/.test(code));
      const names: Record<string, string> = {};
      for (const [code, name] of Object.entries({ ...(remoteMeta.names || {}), ...(isRecord(localMeta.names) ? localMeta.names : {}) })) if (typeof name === "string") names[code] = name;
      const active = codes.filter(code => Number(holdings[code]?.quantity) > 0);
      if (!active.length) { setFundImportNote("没有发现已填写持有份额的基金。请先到原来的「我的持仓」页面维护份额。"); return; }
      const [catalogResponse, ...quoteResponses] = await Promise.all([
        fetch("/api/finance/catalog", { cache: "no-store" }),
        ...active.map(code => fetch("/api/finance/quote?kind=fund&code=" + code, { cache: "no-store" }))
      ]);
      const catalogBody: unknown = catalogResponse.ok ? await catalogResponse.json().catch(() => null) : null;
      const catalogRows = isRecord(catalogBody) && Array.isArray(catalogBody.funds) ? catalogBody.funds : [];
      const catalog: FundCatalogItem[] = catalogRows.filter((item: unknown): item is FundCatalogItem => isRecord(item) && typeof item.code === "string" && typeof item.name === "string" && typeof item.type === "string");
      const quotes: unknown[] = await Promise.all(quoteResponses.map(async response => response.ok ? response.json().catch(() => null) : null));
      const imported: Asset[] = [];
      let skipped = 0;
      active.forEach((code, index) => {
        const holding = holdings[code] || {};
        const quantity = Number(holding.quantity);
        const unitCost = Number(holding.cost);
        const quoteValue = quotes[index];
        const quote = isRecord(quoteValue) ? quoteValue : {};
        const price = Number(quote.price);
        if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(quantity) || quantity <= 0) { skipped++; return; }
        const fund = catalog.find(item => item.code === code);
        const quoteName = typeof quote.name === "string" ? quote.name : "";
        const name = names[code] || quoteName || fund?.name || code;
        const value = price * quantity;
        const costKnown = Number.isFinite(unitCost) && unitCost > 0;
        const cost = costKnown ? unitCost * quantity : value;
        const note = [
          "由原「我的持仓」导入",
          "持有份额 " + quantity,
          "净值日期 " + String(typeof quote.time === "string" ? quote.time : "未知"),
          String(typeof quote.source === "string" ? quote.source : "基金净值接口"),
          costKnown ? "" : "原单位成本缺失，暂以导入时市值建立成本基准"
        ].filter(Boolean).join("；");
        imported.push({
          id: uid(), name, code: "fund:" + code, category: classifyFund(String(fund?.type || ""), name),
          value, cost, updatedAt: today(), note
        });
      });
      if (!imported.length) { setFundImportNote("没有成功导入基金：可能尚未录入份额，或基金净值接口暂不可用。" + (skipped ? " 未取得有效净值的基金 " + skipped + " 只已跳过。" : "")); return; }
      update(prev => {
        const assets = [...prev.assets];
        for (const item of imported) {
          const index = assets.findIndex(a => a.code === item.code || a.code === item.code.slice(5));
          if (index >= 0) assets[index] = { ...assets[index], ...item, id: assets[index].id };
          else assets.push(item);
        }
        const transactions = [...prev.transactions];
        if (transactions.length === 0 && assets.length > 0) {
          const openingValue = assets.reduce((sum, asset) => sum + asset.value, 0);
          transactions.push({ id: uid(), date: today(), kind: "opening", assetId: "", amount: openingValue, costRemoved: 0, realizedPnl: 0, note: "首次导入时建立期初资产基准，不代表当日资金转入" });
        }
        return { ...prev, assets, transactions };
      });
      setFundImportNote("基金持仓导入完成：" + imported.length + " 只已更新估值" + (skipped ? "，" + skipped + " 只因份额或净值无效而跳过。" : "。") + " 原基金持仓数据未被修改。");
    } catch (error) {
      setFundImportNote("导入失败：" + (error instanceof Error ? error.message : "暂时无法读取原基金持仓。"));
    } finally {
      setFundImporting(false);
    }
  }
  function removeAsset(asset: Asset) {
    if (data.transactions.some(t => t.assetId === asset.id)) { setMessage("该资产已有交易流水。请保留资产记录，或先处理关联流水。"); return; }
    update(prev => ({ ...prev, assets: prev.assets.filter(a => a.id !== asset.id) }));
    setMessage("资产记录已删除。");
  }
  function addTransaction() {
    const amount = Number(txAmount);
    if (!txAmount.trim() || !Number.isFinite(amount) || amount <= 0) { setMessage("请输入大于0的有效交易金额。"); return; }
    if (txKind === "opening") { setMessage("期初资产基准由系统自动建立，不需要手动录入。"); return; }
    const requestedCost = txCostRemoved.trim() ? Number(txCostRemoved) : undefined;
    if (txKind === "sell" && requestedCost !== undefined && (!Number.isFinite(requestedCost) || requestedCost < 0)) { setMessage("卖出对应成本必须是有效的非负数字。"); return; }
    let result: { assets: Asset[]; costRemoved: number; realizedPnl: number };
    try {
      result = applyLedgerTransaction({ assets: data.assets, kind: txKind, amount, assetId: txAssetId, costRemoved: requestedCost, date: txDate || today() });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "交易无法入账，请检查现金余额和资产金额。");
      return;
    }
    const tx: Tx = { id: uid(), date: txDate || today(), kind: txKind, assetId: txAssetId, amount, costRemoved: result.costRemoved, realizedPnl: result.realizedPnl, note: txNote.trim() };
    update(prev => {
      const transactions = [...prev.transactions];
      if (transactions.length === 0 && prev.assets.length > 0) {
        const openingValue = prev.assets.reduce((sum, asset) => sum + asset.value, 0);
        transactions.push({ id: uid(), date: tx.date, kind: "opening", assetId: "", amount: openingValue, costRemoved: 0, realizedPnl: 0, note: "首次记账时建立期初资产基准，不代表当日资金转入" });
      }
      transactions.push(tx);
      return { ...prev, assets: result.assets, transactions };
    });
    setTxAmount(""); setTxCostRemoved(""); setTxNote(""); setTxAssetId("");
    setMessage("交易流水已记录。系统已按现金成本比例结转，并阻止现金余额出现负数。");
  }
  function generateTargets() {
    const horizonCap = data.profile.horizonYears <= 3 ? 15 : data.profile.horizonYears <= 7 ? 35 : data.profile.horizonYears <= 15 ? 55 : 70;
    const lossCap = data.profile.maxDrawdown <= 5 ? 15 : data.profile.maxDrawdown <= 10 ? 25 : data.profile.maxDrawdown <= 15 ? 35 : data.profile.maxDrawdown <= 20 ? 45 : data.profile.maxDrawdown <= 30 ? 60 : data.profile.maxDrawdown <= 40 ? 70 : 80;
    const equity = Math.min(horizonCap, lossCap);
    const cash = data.profile.horizonYears <= 3 ? 20 : 10;
    const gold = 5;
    const bond = Math.max(0, 100 - equity - cash - gold);
    const next: Record<AssetClass, number> = { cash, bond, domesticEquity: equity / 2, globalEquity: equity / 2, gold, realEstate: 0, other: 0 };
    update(prev => ({ ...prev, targets: next }));
    setMessage("已生成一份可编辑的配置草案。它是基于期限和可承受回撤的透明规则示例，不是个性化投资建议。");
  }
  function setTarget(key: AssetClass, value: string) {
    update(prev => ({ ...prev, targets: { ...prev.targets, [key]: Math.max(0, Math.min(100, number(value))) } }));
  }
  const allocationRows = actualByClass.map(c => {
    const actual = totalAssets > 0 ? c.value / totalAssets * 100 : 0;
    const target = number(data.targets[c.key]);
    const targetValue = totalAssets * target / 100;
    return { ...c, actual, target, targetValue, gap: targetValue - c.value, drift: actual - target };
  });
  const deficits = allocationRows.reduce((sum, r) => sum + Math.max(0, r.gap), 0);
  const contributionPlan = allocationRows.map(r => {
    const amount = deficits > 0 ? number(data.profile.monthlyContribution) * Math.max(0, r.gap) / deficits : number(data.profile.monthlyContribution) * r.target / 100;
    return { ...r, contribution: amount };
  });
  const tabItems: { id: Tab; label: string }[] = [
    { id: "overview", label: "资产总览" }, { id: "portfolio", label: "资产与配置" }, { id: "planning", label: "投资规划" },
    { id: "transactions", label: "交易流水" }, { id: "risk", label: "风险诊断" },
  ];

  function exportBackup() {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob); const a = document.createElement("a");
    a.href = url; a.download = "weis-wealth-backup-" + today() + ".json"; a.click(); URL.revokeObjectURL(url);
  }
  async function importBackup(file?: File) {
    if (!file) return;
    try { const parsed = normalizeData(JSON.parse(await file.text())); update(() => parsed); setMessage("资产备份已导入。"); }
    catch { setMessage("备份文件无法解析，请选择 WeiS 财富管理 JSON 备份。"); }
  }

  const principal = invested;
  const years = Math.max(1, number(compoundYears));
  const monthly = Math.max(0, number(compoundMonthly));
  const scenarios = [
    { key: "bear" as const, label: "谨慎情景", color: "#64748b" },
    { key: "base" as const, label: "基准情景", color: "#4f46e5" },
    { key: "bull" as const, label: "乐观情景", color: "#0d9488" },
  ].map(s => ({ ...s, ...futureValue(principal, monthly, data.assumptions[s.key], years, data.assumptions.fee, data.assumptions.inflation) }));
  const baseProjection = scenarios[1];

  return (
    <main className="min-h-screen bg-[#f4f6fa] px-3 py-5 text-slate-800 sm:px-6 sm:py-8">
      <div className="mx-auto max-w-[1500px]">
        <header className="mb-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-[10px] font-bold tracking-[.24em] text-indigo-500">WEIS / PERSONAL WEALTH</p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">个人财富管理</h1>
            <p className="mt-1 text-xs text-slate-500">先看全局，再管理资产、规划目标和检查风险。</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-slate-200 bg-white px-3 py-2 text-[11px] text-slate-500 shadow-sm">{cloudNote}</span>
            <button className={btn + " border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"} onClick={exportBackup}>导出备份</button>
            <label className={btn + " cursor-pointer border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}>导入备份<input className="hidden" type="file" accept="application/json,.json" onChange={e => void importBackup(e.target.files?.[0])}/></label>
            <Link href="/finance/holdings" className={btn + " border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}>我的持仓</Link>
            <Link href="/finance/markets" className={btn + " bg-slate-900 text-white hover:bg-slate-700"}>基金研究 ↗</Link>
          </div>
        </header>

        <nav className="mb-5 flex gap-1 overflow-x-auto rounded-2xl border border-slate-200 bg-white p-1.5 shadow-sm">
          {tabItems.map(item => <button key={item.id} onClick={() => setTab(item.id)} className={"shrink-0 rounded-xl px-4 py-2.5 text-xs font-semibold transition " + (tab === item.id ? "bg-slate-900 text-white shadow-sm" : "text-slate-500 hover:bg-slate-100 hover:text-slate-900")}>{item.label}</button>)}
        </nav>

        {message && <div role="status" className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-indigo-100 bg-indigo-50 px-4 py-3 text-xs text-indigo-800"><span>{message}</span><button onClick={() => setMessage("")} aria-label="关闭">×</button></div>}

        {tab === "overview" && <>
          <section className="mb-5 overflow-hidden rounded-3xl bg-slate-950 p-5 text-white shadow-lg shadow-slate-900/10 sm:p-7">
            <div className="flex flex-wrap items-end justify-between gap-5">
              <div>
                <p className="text-[10px] font-semibold tracking-[.24em] text-slate-400">TOTAL NET WORTH</p>
                <p className="mt-2 text-4xl font-semibold tracking-tight tabular-nums sm:text-5xl">{money(netWorth)}</p>
                <p className="mt-2 text-xs text-slate-400">总资产 {money(totalAssets)} <span className="mx-1 text-slate-600">−</span> 负债 {money(data.profile.liabilities)}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => { setTab("portfolio"); setShowAssetForm(true); }} className="rounded-xl bg-white px-4 py-2.5 text-xs font-semibold text-slate-900 transition hover:bg-slate-100">+ 添加资产</button>
                <button type="button" onClick={() => setTab("transactions")} className="rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-white/15">记录流水</button>
                <button type="button" onClick={() => { setTab("portfolio"); void importExistingFundHoldings(); }} className="rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-white/15">同步基金</button>
              </div>
            </div>
          </section>
          <section className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
            <Metric label="现金及货币类资产" value={money(cashValue)} detail="含货币基金；交易结算仅使用现金账户" />
            <Metric label="投资资产" value={money(invested)} detail="不含现金及货币类资产" />
            <Metric label="成本口径累计盈亏" value={money(totalGain)} detail={"浮动 " + money(unrealized) + " · 已实现 " + money(realized)} tone={totalGain >= 0 ? "text-rose-600" : "text-emerald-600"} />
            <Metric label="资金加权年化收益" value={pct(annualized)} detail={annualized == null ? "录入资金转入/转出流水后计算" : "根据外部现金流及当前总资产估算"} />
          </section>
          <section className="mb-5 grid gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-[11px] text-slate-400">估值更新状态</p>
              <p className="mt-2 text-sm font-semibold text-slate-800">{data.assets.length === 0 ? "等待录入资产" : staleAssets.length > 0 ? staleAssets.length + " 项需要核对" : "最近30天内有更新"}</p>
              <p className="mt-1 text-[10px] text-slate-400">以每项资产最后更新日期判断</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-[11px] text-slate-400">目标配置状态</p>
              <p className="mt-2 text-sm font-semibold text-slate-800">{targetComplete ? "目标权重已完成" : targetTotal < 100 ? "还差 " + (100 - targetTotal).toFixed(1) + "%" : "超出 " + (targetTotal - 100).toFixed(1) + "%"} </p>
              <p className="mt-1 text-[10px] text-slate-400">目标比例合计 {targetTotal.toFixed(1)}%</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-[11px] text-slate-400">历史估值记录</p>
              <p className="mt-2 text-sm font-semibold text-slate-800">{data.snapshots.length < 2 ? "数据积累中" : data.snapshots.length + " 条估值快照"}</p>
              <p className="mt-1 text-[10px] text-slate-400">记录不足时不展示虚构收益曲线</p>
            </div>
          </section>
          <div className="grid gap-4 xl:grid-cols-[1.4fr_1fr]">
            <section className={panel}>
              <SectionTitle title="净资产变化" note="仅展示实际记录的估值快照；没有足够历史数据时不补造曲线。" />
              {data.snapshots.length < 2 ? <div className="grid h-48 place-items-center rounded-xl bg-slate-50 text-center text-xs leading-6 text-slate-400">目前历史快照不足。<br/>录入资产并持续更新估值后，这里会逐步形成财富曲线。</div> : <div className="pt-2"><svg viewBox="0 0 760 220" className="h-52 w-full" preserveAspectRatio="none"><path d={data.snapshots.slice(-60).map((s, i, arr) => (i ? "L" : "M") + (i / Math.max(1, arr.length - 1) * 740 + 10) + " " + (190 - (s.value - Math.min(...arr.map(x => x.value))) / Math.max(1, Math.max(...arr.map(x => x.value)) - Math.min(...arr.map(x => x.value))) * 160)).join(" ")} fill="none" stroke="#4f46e5" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/></svg><div className="flex justify-between text-[10px] text-slate-400"><span>{data.snapshots[Math.max(0, data.snapshots.length - 60)]?.date}</span><span>{data.snapshots.at(-1)?.date}</span></div></div>}
            </section>
            <section className={panel}>
              <SectionTitle title="资产结构" note="按当前录入的市值计算；基金底层资产尚未穿透。" action={<button className="text-xs font-semibold text-indigo-600" onClick={() => setTab("portfolio")}>配置诊断 →</button>} />
              {totalAssets <= 0 ? <p className="rounded-xl bg-slate-50 p-6 text-center text-xs text-slate-400">添加资产后显示你的真实资产结构。</p> : <div className="space-y-3">{allocationRows.filter(r => r.value > 0).sort((a,b) => b.value-a.value).map(r => <div key={r.key}><div className="mb-1 flex justify-between gap-2 text-xs"><span className="text-slate-600">{r.label}</span><span className="font-semibold tabular-nums">{r.actual.toFixed(1)}% · {money(r.value)}</span></div><Bar value={r.actual} color={r.color}/></div>)}</div>}
            </section>
          </div>
          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <section className={panel}><p className="text-xs text-slate-500">现金及货币类覆盖</p><p className="mt-2 text-2xl font-semibold">{emergencyCoverage == null ? "待设置" : emergencyCoverage.toFixed(1) + " 个月"}</p><p className="mt-1 text-xs text-slate-400">{data.profile.monthlyExpense > 0 ? "目标 " + data.profile.emergencyMonths + " 个月 · 按现金及货币类资产估算" : "在风险画像中填写每月必要支出"}</p></section>
            <section className={panel}><p className="text-xs text-slate-500">每月计划投入</p><p className="mt-2 text-2xl font-semibold">{money(data.profile.monthlyContribution)}</p><p className="mt-1 text-xs text-slate-400">用于复利测算及低配资产补足计划</p></section>
            <section className={panel}><p className="text-xs text-slate-500">配置完整度</p><p className="mt-2 text-2xl font-semibold">{targetComplete ? "已设置" : "待配置"}</p><p className="mt-1 text-xs text-slate-400">{targetTotal.toFixed(1)}% / 100% 目标权重</p></section>
          </div>
          <section className={panel + " mt-4"}>
            <SectionTitle title="最近交易" note="买卖、资金转入转出、分红、利息及费用。" action={<button onClick={() => setTab("transactions")} className="text-xs font-semibold text-indigo-600">全部流水 →</button>}/>
            {recentTx.length === 0 ? <p className="text-xs text-slate-400">尚无交易流水。建议从实际资金转入记录开始。</p> : <div className="divide-y divide-slate-100">{recentTx.map(t => <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-xs"><div><span className="font-semibold text-slate-700">{kindLabels[t.kind]}</span><span className="ml-2 text-slate-400">{t.date}</span><p className="mt-1 text-slate-400">{t.note || "—"}</p></div><span className="font-semibold tabular-nums">{money(t.amount)}</span></div>)}</div>}
          </section>
        </>}

        {tab === "portfolio" && <>
          <div className="grid gap-4 xl:grid-cols-[.85fr_1.15fr]">
            <section className={panel}>
              <SectionTitle title="风险画像与配置草案" note="先设定投资期限、可接受回撤和现金需求，再生成可编辑的配置起点。" />
              <div className="grid grid-cols-2 gap-3">
                <label className="text-xs text-slate-500">投资期限（年）<input className={cx + " mt-1"} type="number" min="1" max="80" value={data.profile.horizonYears} onChange={e => update(p => ({ ...p, profile: { ...p.profile, horizonYears: Math.max(1, number(e.target.value)) } }))}/></label>
                <label className="text-xs text-slate-500">可接受最大回撤（%）<input className={cx + " mt-1"} type="number" min="1" max="90" value={data.profile.maxDrawdown} onChange={e => update(p => ({ ...p, profile: { ...p.profile, maxDrawdown: Math.max(1, Math.min(90, number(e.target.value))) } }))}/></label>
                <label className="text-xs text-slate-500">每月必要支出<input className={cx + " mt-1"} type="number" min="0" value={data.profile.monthlyExpense || ""} onChange={e => update(p => ({ ...p, profile: { ...p.profile, monthlyExpense: Math.max(0, number(e.target.value)) } }))} placeholder="例如 6000"/></label>
                <label className="text-xs text-slate-500">应急储备目标（月）<input className={cx + " mt-1"} type="number" min="1" max="36" value={data.profile.emergencyMonths} onChange={e => update(p => ({ ...p, profile: { ...p.profile, emergencyMonths: Math.max(1, number(e.target.value)) } }))}/></label>
                <label className="text-xs text-slate-500">每月可投资金额<input className={cx + " mt-1"} type="number" min="0" value={data.profile.monthlyContribution} onChange={e => update(p => ({ ...p, profile: { ...p.profile, monthlyContribution: Math.max(0, number(e.target.value)) } }))}/></label>
                <label className="text-xs text-slate-500">其他负债余额<input className={cx + " mt-1"} type="number" min="0" value={data.profile.liabilities} onChange={e => update(p => ({ ...p, profile: { ...p.profile, liabilities: Math.max(0, number(e.target.value)) } }))}/></label>
              </div>
              <button onClick={generateTargets} className={btn + " mt-4 w-full bg-indigo-600 text-white hover:bg-indigo-700"}>生成可编辑配置草案</button>
              <p className="mt-3 rounded-xl bg-amber-50 p-3 text-[11px] leading-5 text-amber-800">规则说明：系统根据期限区间和最大可接受回撤设定权益资产上限，再将权益分为国内与海外、预留现金和黄金比例，其余分配给债券。此规则是透明的规划起点，不代表最优组合，也不替代个人判断。</p>
            </section>
            <section className={panel}>
              <SectionTitle title="目标配置与实际配置" note="可以直接修改目标比例。目标比例合计为100%后，才计算再平衡方案。" action={<span className={"rounded-full px-3 py-1 text-xs font-semibold " + (Math.abs(targetTotal - 100) < .01 ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700")}>{targetTotal.toFixed(1)}% / 100%</span>}/>
              <div className="space-y-3">{allocationRows.map(r => <div key={r.key} className="grid grid-cols-[1fr_76px] items-center gap-3"><div><div className="mb-1 flex justify-between gap-2 text-xs"><span className="font-semibold text-slate-700">{r.label}</span><span className="text-slate-400">实际 {r.actual.toFixed(1)}%</span></div><Bar value={r.actual} color={r.color}/><div className="mt-1 text-[10px] text-slate-400">目标 {r.target.toFixed(1)}% · {money(r.gap)} {r.gap >= 0 ? "待补足" : "超配"}</div></div><label className="text-[10px] text-slate-400">目标比例<input className={cx + " mt-1 px-2 py-2 text-center"} type="number" min="0" max="100" step="0.5" value={r.target} onChange={e => setTarget(r.key, e.target.value)}/></label></div>)}</div>
              <div className="mt-4 grid grid-cols-2 gap-3"><label className="text-xs text-slate-500">偏离预警阈值（百分点）<input className={cx + " mt-1"} type="number" min="1" max="30" value={data.profile.rebalanceBand} onChange={e => update(p => ({ ...p, profile: { ...p.profile, rebalanceBand: Math.max(1, number(e.target.value)) } }))}/></label><div className="rounded-xl bg-slate-50 p-3 text-xs"><p className="text-slate-400">再平衡状态</p><p className="mt-1 font-semibold">{targetComplete ? (allocationRows.some(r => Math.abs(r.drift) >= data.profile.rebalanceBand) ? "存在明显偏离" : "组合在预警范围内") : "请先完成目标配置"}</p></div></div>
            </section>
          </div>
          <section className={panel + " mt-4"}>
            <SectionTitle title="再平衡与新增资金方案" note="优先用新增资金补足低配类别，并展示回到目标比例的估算差额；系统不会自动下单。"/>
            {!targetComplete || totalAssets <= 0 ? <p className="rounded-xl bg-slate-50 p-5 text-center text-xs text-slate-400">录入资产并将目标比例设置为100%后，系统才会计算调整金额。</p> : <div className="overflow-x-auto"><table className="w-full min-w-[700px] text-left text-xs"><thead><tr className="border-b text-slate-400"><th className="py-3">资产类别</th><th>当前金额</th><th>目标金额</th><th>偏离</th><th>回到目标需调整</th><th>下月新增资金建议</th></tr></thead><tbody>{allocationRows.map(r => <tr key={r.key} className="border-b border-slate-100"><td className="py-3 font-semibold">{r.label}</td><td>{money(r.value)}</td><td>{money(r.targetValue)}</td><td className={r.drift > 0 ? "text-rose-600" : "text-emerald-600"}>{pct(r.drift)}</td><td className={r.gap >= 0 ? "text-emerald-700" : "text-rose-600"}>{r.gap >= 0 ? "买入 " : "减少 "}{money(Math.abs(r.gap))}</td><td className="font-semibold text-indigo-700">{money(contributionPlan.find(x => x.key === r.key)?.contribution || 0)}</td></tr>)}</tbody></table></div>}
            <p className="mt-3 text-[11px] leading-5 text-slate-400">新增资金分配按各类别目标金额缺口的比例计算；若没有缺口，则按目标权重分配。系统不自动下单，也不会因短期涨跌擅自改变你的目标比例。</p>
          </section>
          <section className={panel + " mt-4"}>
            <SectionTitle title="资产台账与估值" note="集中管理现金、债券、国内外权益、黄金、房地产及其他资产。市值和成本需要按实际情况更新。"/>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-slate-500">当前资产 {data.assets.length} 项 · 合计 {money(totalAssets)}</p><div className="flex flex-wrap gap-2"><button onClick={() => void importExistingFundHoldings()} disabled={fundImporting} className={btn + " border border-indigo-200 bg-indigo-50 text-indigo-700"}>{fundImporting ? "正在同步…" : "同步原基金持仓"}</button><button onClick={() => setShowAssetForm(v => !v)} className={btn + " bg-slate-900 text-white"}>{showAssetForm ? "收起表单" : "+ 添加资产"}</button></div></div>
            {fundImportNote && <p role="status" className="mb-3 rounded-xl bg-indigo-50 px-3 py-2 text-xs leading-5 text-indigo-800">{fundImportNote}</p>}
            {showAssetForm && <div className="mb-4 grid gap-3 rounded-xl bg-slate-50 p-3 sm:grid-cols-2 lg:grid-cols-5"><label className="text-xs text-slate-500">资产名称<input className={cx + " mt-1"} value={assetName} onChange={e => setAssetName(e.target.value)} placeholder="例如：沪深300ETF"/></label><label className="text-xs text-slate-500">代码/标识<input className={cx + " mt-1"} value={assetCode} onChange={e => setAssetCode(e.target.value)} placeholder="可选"/></label><label className="text-xs text-slate-500">资产类别<select className={cx + " mt-1"} value={assetCategory} onChange={e => setAssetCategory(e.target.value as AssetClass)}>{categories.map(c => <option key={c.key} value={c.key}>{c.label}</option>)}</select></label><label className="text-xs text-slate-500">当前市值（元）<input className={cx + " mt-1"} type="number" min="0" value={assetValue} onChange={e => setAssetValue(e.target.value)} placeholder="0"/></label><label className="text-xs text-slate-500">持仓剩余成本（元）<input className={cx + " mt-1"} type="number" min="0" value={assetCost} onChange={e => setAssetCost(e.target.value)} placeholder="0"/></label><label className="text-xs text-slate-500 sm:col-span-2">备注<input className={cx + " mt-1"} value={assetNote} onChange={e => setAssetNote(e.target.value)} placeholder="账户、币种或估值来源"/></label><div className="flex items-end"><button onClick={addAsset} className={btn + " w-full bg-indigo-600 text-white"}>保存资产</button></div></div>}
            {data.assets.length === 0 ? <p className="rounded-xl bg-slate-50 p-6 text-center text-xs text-slate-400">还没有资产。先添加一项资产，建立你的个人资产负债表。</p> : <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-xs"><thead><tr className="border-b text-slate-400"><th className="py-3">资产</th><th>类别</th><th>当前市值</th><th>剩余成本</th><th>浮动盈亏</th><th>估值日期</th><th>操作</th></tr></thead><tbody>{data.assets.map(a => <tr key={a.id} className="border-b border-slate-100"><td className="py-3 font-semibold">{a.name}<p className="mt-1 font-normal text-slate-400">{a.code || a.note || "—"}</p></td><td>{categories.find(c => c.key === a.category)?.label}</td><td><input className="w-28 rounded-lg border border-slate-200 px-2 py-1.5 tabular-nums" type="number" min="0" value={valueDrafts[a.id] ?? String(a.value)} onChange={e => setValueDrafts(p => ({ ...p, [a.id]: e.target.value }))}/></td><td><input className="w-28 rounded-lg border border-slate-200 px-2 py-1.5 tabular-nums" type="number" min="0" value={costDrafts[a.id] ?? String(a.cost)} onChange={e => setCostDrafts(p => ({ ...p, [a.id]: e.target.value }))}/></td><td className={a.value - a.cost >= 0 ? "text-rose-600" : "text-emerald-600"}>{money(a.value - a.cost)}</td><td>{a.updatedAt}</td><td><button onClick={() => saveAssetValue(a)} className="mr-2 font-semibold text-indigo-600">更新</button><button onClick={() => removeAsset(a)} className="text-slate-400 hover:text-rose-600">删除</button></td></tr>)}</tbody></table></div>}
          </section>
        </>}

        {tab === "planning" && <>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-2 shadow-sm">
            <div className="flex gap-1">
              <button type="button" onClick={() => setPlanningView("compound")} className={"rounded-xl px-4 py-2.5 text-xs font-semibold transition " + (planningView === "compound" ? "bg-slate-900 text-white" : "text-slate-500 hover:bg-slate-100")}>长期复利测算</button>
              <button type="button" onClick={() => setPlanningView("goals")} className={"rounded-xl px-4 py-2.5 text-xs font-semibold transition " + (planningView === "goals" ? "bg-slate-900 text-white" : "text-slate-500 hover:bg-slate-100")}>财务目标管理</button>
            </div>
            <p className="px-3 text-[11px] text-slate-400">把当前资产转化为长期规划，而不是单独看收益数字。</p>
          </div>
                  {planningView === "compound" && <>
          <section className={panel}>
            <SectionTitle title="长期复利模拟" note="以当前非现金投资资产作为初始本金，比较不同收益假设下的长期结果。月末投入，按月复利计算。"/>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="text-xs text-slate-500">模拟年限<input className={cx + " mt-1"} type="number" min="1" max="80" value={compoundYears} onChange={e => setCompoundYears(e.target.value)}/></label>
              <label className="text-xs text-slate-500">每月投入（元）<input className={cx + " mt-1"} type="number" min="0" value={compoundMonthly} onChange={e => setCompoundMonthly(e.target.value)}/></label>
              <div className="rounded-xl bg-indigo-50 p-3"><p className="text-xs text-indigo-600">初始本金（当前投资资产）</p><p className="mt-1 text-xl font-semibold text-indigo-900">{money(principal)}</p></div>
            </div>
            <div className="mt-5 grid gap-3 sm:grid-cols-5">{([{key:"bear",label:"谨慎年化假设"},{key:"base",label:"基准年化假设"},{key:"bull",label:"乐观年化假设"},{key:"fee",label:"年费率假设"},{key:"inflation",label:"年通胀假设"}] as const).map(item => <label key={item.key} className="text-xs text-slate-500">{item.label}（%）<input className={cx + " mt-1"} type="number" step="0.1" value={data.assumptions[item.key]} onChange={e => update(p => ({ ...p, assumptions: { ...p.assumptions, [item.key]: number(e.target.value) } }))}/></label>)}</div>
          </section>
          <section className={panel + " mt-4"}>
            <SectionTitle title="不同情景下的测算结果" note="仅用于理解假设变化对长期结果的影响，不是收益预测或承诺；实际可能发生本金损失。"/>
            <div className="grid gap-3 lg:grid-cols-3">{scenarios.map(s => <div key={s.key} className="rounded-2xl border border-slate-200 p-4"><p className="text-xs font-semibold text-slate-500">{s.label} · 假设年化 {data.assumptions[s.key]}%</p><p className="mt-3 text-2xl font-bold tabular-nums" style={{ color: s.color }}>{money(s.fv)}</p><p className="mt-1 text-xs text-slate-400">扣除通胀后的购买力 {money(s.real)}</p><div className="mt-4 space-y-2 border-t border-slate-100 pt-3 text-xs"><div className="flex justify-between"><span className="text-slate-400">累计投入</span><b>{money(s.contributions)}</b></div><div className="flex justify-between"><span className="text-slate-400">投资收益</span><b>{money(s.earnings)}</b></div><div className="flex justify-between"><span className="text-slate-400">扣费后年化假设</span><b>{pct(s.netAnnual)}</b></div></div><Bar value={s.fv > 0 ? s.contributions / s.fv * 100 : 0} color={s.color}/><p className="mt-1 text-[10px] text-slate-400">本金占终值比例（其余为收益）</p></div>)}</div>
            <div className="mt-5 rounded-xl bg-slate-50 p-4"><p className="text-xs font-semibold text-slate-700">复利结果拆解 · 基准情景</p><div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4"><div><p className="text-[11px] text-slate-400">未来名义资产</p><p className="mt-1 font-semibold">{money(baseProjection.fv)}</p></div><div><p className="text-[11px] text-slate-400">累计投入本金</p><p className="mt-1 font-semibold">{money(baseProjection.contributions)}</p></div><div><p className="text-[11px] text-slate-400">复利收益</p><p className="mt-1 font-semibold text-rose-600">{money(baseProjection.earnings)}</p></div><div><p className="text-[11px] text-slate-400">通胀后购买力</p><p className="mt-1 font-semibold">{money(baseProjection.real)}</p></div></div></div>
          </section>
          <section className={panel + " mt-4"}>
            <SectionTitle title="费用侵蚀" note="提高费用假设，观察相同投入和收益率下长期终值的变化。费用按年化比例近似扣减，不含税费和交易滑点。"/>
            <p className="text-sm text-slate-600">当前年费率假设为 <b>{data.assumptions.fee}%</b>。在长期复利中，持续费用会反复减少可继续产生收益的本金。</p>
          </section>
        </>}
                  {planningView === "goals" && <>
          <section className={panel}>
            <SectionTitle title="财务目标管理" note="把长期投资拆解成具体目标，测算距离目标还差多少本金，以及需要的月度投入。"/>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5"><label className="text-xs text-slate-500">目标名称<input className={cx + " mt-1"} value={goalName} onChange={e => setGoalName(e.target.value)} placeholder="例如：购房首付"/></label><label className="text-xs text-slate-500">目标金额（元）<input className={cx + " mt-1"} type="number" min="1" value={goalTarget} onChange={e => setGoalTarget(e.target.value)}/></label><label className="text-xs text-slate-500">目标日期<input className={cx + " mt-1"} type="date" value={goalDate} onChange={e => setGoalDate(e.target.value)}/></label><label className="text-xs text-slate-500">当前已储备（元）<input className={cx + " mt-1"} type="number" min="0" value={goalCurrent} onChange={e => setGoalCurrent(e.target.value)}/></label><label className="text-xs text-slate-500">每月计划投入（元）<input className={cx + " mt-1"} type="number" min="0" value={goalMonthly} onChange={e => setGoalMonthly(e.target.value)}/></label></div>
            <div className="mt-3 flex flex-wrap items-end gap-3"><label className="w-40 text-xs text-slate-500">年化收益假设（%）<input className={cx + " mt-1"} type="number" value={goalReturn} onChange={e => setGoalReturn(e.target.value)}/></label><button onClick={() => { if (!goalName.trim() || number(goalTarget) <= 0 || !goalDate) { setMessage("请填写目标名称、金额和日期。"); return; } const g: Goal = { id: uid(), name: goalName.trim(), targetAmount: number(goalTarget), targetDate: goalDate, currentAmount: number(goalCurrent), monthlyContribution: number(goalMonthly), annualReturn: number(goalReturn) }; update(p => ({ ...p, goals: [...p.goals, g] })); setGoalName(""); setGoalTarget(""); setGoalDate(""); setMessage("财务目标已创建。"); }} className={btn + " bg-indigo-600 text-white"}>添加目标</button></div>
          </section>
          <div className="mt-4 grid gap-4 lg:grid-cols-2">{data.goals.map(g => { const yrs = yearsUntil(g.targetDate); const projection = futureValue(g.currentAmount, g.monthlyContribution, g.annualReturn, yrs, data.assumptions.fee, data.assumptions.inflation); const needed = yrs > 0 ? requiredMonthly(g.targetAmount, g.currentAmount, g.annualReturn, yrs, data.assumptions.fee) : Math.max(0, g.targetAmount - g.currentAmount); const progress = g.targetAmount > 0 ? Math.min(100, g.currentAmount / g.targetAmount * 100) : 0; return <section key={g.id} className={panel}><div className="flex items-start justify-between gap-3"><div><h3 className="font-bold">{g.name}</h3><p className="mt-1 text-xs text-slate-400">目标日期 {g.targetDate} · 剩余 {yrs.toFixed(1)} 年</p></div><button onClick={() => update(p => ({ ...p, goals: p.goals.filter(x => x.id !== g.id) }))} className="text-xs text-slate-400 hover:text-rose-600">删除</button></div><div className="mt-4 flex items-end justify-between"><div><p className="text-xs text-slate-400">当前储备</p><p className="mt-1 text-xl font-semibold">{money(g.currentAmount)}</p></div><div className="text-right"><p className="text-xs text-slate-400">目标金额</p><p className="mt-1 text-xl font-semibold">{money(g.targetAmount)}</p></div></div><div className="mt-3"><Bar value={progress} color="#4f46e5"/><p className="mt-1 text-right text-[10px] text-slate-400">{progress.toFixed(1)}% 已完成</p></div><div className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3"><div><p className="text-[10px] text-slate-400">按计划投入的预测终值</p><p className="mt-1 font-semibold">{money(projection.fv)}</p></div><div><p className="text-[10px] text-slate-400">达到目标所需月投入</p><p className="mt-1 font-semibold text-indigo-700">{money(needed)}</p></div></div><p className="mt-3 text-[11px] text-slate-400">假设年化 {g.annualReturn}%；未达到目标时，可调整月投入或目标日期。收益假设不保证实现。</p></section>; })}</div>
          {data.goals.length === 0 && <p className="mt-4 rounded-xl bg-white p-8 text-center text-xs text-slate-400">还没有财务目标。建议从一个明确的金额和日期开始。</p>}
        </>}
        </>}
        {tab === "transactions" && <>
          <section className={panel}>
            <SectionTitle title="记录交易与现金流" note="买卖、取出、费用会从所有现金类资产中按顺序扣减；买入和卖出自动结转成本，分红和利息增加现金但不重复计入收益。"/>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
              <label className="text-xs text-slate-500">交易类型<select className={cx + " mt-1"} value={txKind} onChange={e => setTxKind(e.target.value as TxKind)}>{Object.entries(kindLabels).filter(([k]) => k !== "opening").map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select></label>
              <label className="text-xs text-slate-500">交易日期<input className={cx + " mt-1"} type="date" value={txDate} onChange={e => setTxDate(e.target.value)}/></label>
              <label className="text-xs text-slate-500">金额（元）<input className={cx + " mt-1"} type="number" min="0.01" value={txAmount} onChange={e => setTxAmount(e.target.value)} placeholder="0.00"/></label>
              {(txKind === "buy" || txKind === "sell") && <label className="text-xs text-slate-500">对应资产<select className={cx + " mt-1"} value={txAssetId} onChange={e => setTxAssetId(e.target.value)}><option value="">请选择</option>{data.assets.filter(a => a.category !== "cash").map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>}
              {txKind === "sell" && <label className="text-xs text-slate-500">卖出对应成本（选填）<input className={cx + " mt-1"} type="number" min="0" value={txCostRemoved} onChange={e => setTxCostRemoved(e.target.value)} placeholder="留空按比例估算"/></label>}
              <label className="text-xs text-slate-500 lg:col-span-2">备注<input className={cx + " mt-1"} value={txNote} onChange={e => setTxNote(e.target.value)} placeholder="交易说明、账户等"/></label>
            </div>
            <button onClick={addTransaction} className={btn + " mt-3 bg-indigo-600 text-white"}>保存交易流水</button>
            <p className="mt-3 text-[11px] leading-5 text-slate-400">买入、取出、手续费和税费只能使用名为「现金账户」的结算余额；货币基金等现金类投资不会被自动当作可直接动用的现金。分红、利息和费用已通过现金成本差额反映，不会重复计入累计盈亏。首次记账时系统会建立期初资产基准。</p>
          </section>
          <section className={panel + " mt-4"}>
            <SectionTitle title="交易明细" note="外部资金流与内部交易分开统计，避免把买入和卖出误算成新增投资本金。"/>
            {data.transactions.length === 0 ? <p className="py-8 text-center text-xs text-slate-400">尚无交易流水。</p> : <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-left text-xs"><thead><tr className="border-b text-slate-400"><th className="py-3">日期</th><th>类型</th><th>资产/备注</th><th>金额</th><th>已实现盈亏</th><th>操作</th></tr></thead><tbody>{[...data.transactions].sort((a,b) => b.date.localeCompare(a.date)).map(t => <tr key={t.id} className="border-b border-slate-100"><td className="py-3">{t.date}</td><td className="font-semibold">{kindLabels[t.kind]}</td><td>{data.assets.find(a => a.id === t.assetId)?.name || t.note || "现金流"}</td><td>{money(t.amount)}</td><td className={t.realizedPnl >= 0 ? "text-rose-600" : "text-emerald-600"}>{t.realizedPnl !== 0 ? money(t.realizedPnl) : "—"}</td><td><button onClick={() => setMessage("为避免资产余额与流水不一致，暂不支持直接删除单条流水。请通过新增更正流水调整。")} className="text-slate-400">更正说明</button></td></tr>)}</tbody></table></div>}
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4"><Metric label="累计转入" value={money(data.transactions.filter(t => t.kind === "contribution").reduce((s,t) => s+t.amount,0))}/><Metric label="累计取出" value={money(data.transactions.filter(t => t.kind === "withdrawal").reduce((s,t) => s+t.amount,0))}/><Metric label="分红及利息" value={money(income)}/><Metric label="费用及税费" value={money(costs)}/></div>
          </section>
        </>}

        {tab === "risk" && <>
          <section className={panel}>
            <SectionTitle title="组合风险诊断" note="只使用已录入资产和真实估值快照。数据不足时明确标记，不用虚构的波动率、相关系数或回撤填充页面。"/>
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-4"><Metric label="快照区间最大回撤" value={pct(dd)} detail={data.snapshots.length < 2 ? "至少需要两个不同日期的估值快照" : "基于估值更新时记录的快照，不代表完整日度回撤"}/><Metric label="最大单项资产占比" value={pct(maxAssetWeight)} detail={maxAsset ? maxAsset.name : "暂无资产"}/><Metric label="压力情景损失估算" value={money(stressLoss)} detail="权益-25%、债券-5%、黄金-12%等静态冲击假设" tone="text-rose-700"/><Metric label="估值超过30天未更新" value={String(staleAssets.length) + " 项"} detail="建议核对市值和估值日期"/></div>
          </section>
          <div className="mt-4 grid gap-4 xl:grid-cols-2">
            <section className={panel}><SectionTitle title="集中度检查" note="单一资产占比超过25%时提示集中风险；该阈值可作为提醒，不是监管标准。"/>{data.assets.length === 0 ? <p className="text-xs text-slate-400">添加资产后开始诊断。</p> : <div className="space-y-3">{[...data.assets].sort((a,b) => b.value-a.value).map(a => { const w = totalAssets > 0 ? a.value/totalAssets*100 : 0; return <div key={a.id}><div className="mb-1 flex justify-between text-xs"><span>{a.name}</span><span className={w >= 25 ? "font-semibold text-amber-700" : "text-slate-500"}>{w.toFixed(1)}%</span></div><Bar value={w} color={w >= 25 ? "#d97706" : "#64748b"}/></div>; })}</div>}</section>
            <section className={panel}><SectionTitle title="压力测试" note="假设不同资产类别同时发生一次冲击，估算组合价值变化；不是未来走势预测。"/><div className="space-y-3">{actualByClass.filter(c => c.value > 0).map(c => <div key={c.key} className="flex items-center justify-between gap-3 text-xs"><span>{c.label}</span><span className="text-slate-400">{pct(c.shock)} 冲击</span><b className="text-emerald-700">{money(c.value*c.shock/100)}</b></div>)}</div><div className="mt-4 rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">压力后组合估算市值</p><p className="mt-1 text-2xl font-semibold">{money(totalAssets + stressLoss)}</p><p className="mt-1 text-[10px] text-slate-400">未考虑资产间相关性变化、汇率联动、流动性折价和非线性风险。</p></div></section>
          </div>
          <section className={panel + " mt-4"}><SectionTitle title="数据质量与风险提醒"/><div className="space-y-2 text-xs leading-5">{totalAssets === 0 && <p className="rounded-lg bg-amber-50 p-3 text-amber-800">尚未录入资产，无法开展组合风险分析。</p>}{maxAssetWeight >= 25 && <p className="rounded-lg bg-amber-50 p-3 text-amber-800">单项资产集中度较高：{maxAsset?.name} 占组合 {maxAssetWeight.toFixed(1)}%。</p>}{staleAssets.length > 0 && <p className="rounded-lg bg-amber-50 p-3 text-amber-800">{staleAssets.length} 项资产超过30天未更新估值。</p>}{emergencyCoverage != null && emergencyCoverage < data.profile.emergencyMonths && <p className="rounded-lg bg-amber-50 p-3 text-amber-800">现金储备覆盖 {emergencyCoverage.toFixed(1)} 个月，低于你设置的 {data.profile.emergencyMonths} 个月目标。</p>}{data.assets.some(a => a.category === "globalEquity") && <p className="rounded-lg bg-blue-50 p-3 text-blue-800">海外资产应关注币种、汇率、市场时区和税务差异。请以人民币折算市值进行组合比较。</p>}<p className="rounded-lg bg-slate-50 p-3 text-slate-600">底层基金穿透、资产相关性、历史波动率和完整时间加权收益尚未全部接入统一数据源；当前未计算的项目会明确留空。可继续使用原有<Link href="/finance/markets" className="font-semibold text-indigo-600">市场与基金研究</Link>模块进行行情和基金研究。</p></div></section>
        </>}
        <footer className="mt-6 rounded-xl border border-slate-200 bg-white p-4 text-[10px] leading-5 text-slate-400">数据口径说明：本模块以手动录入的人民币折算市值为基础；交易流水和估值需要用户维护。复利与配置结果是基于用户输入假设的规划工具，不构成个性化投资建议，不提供交易执行。所有计算均可能受到遗漏流水、错误估值、费用、税务、汇率和市场波动影响。</footer>
      </div>
    </main>
  );
}
