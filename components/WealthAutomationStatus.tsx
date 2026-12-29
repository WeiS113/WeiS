"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { formatMarketTime, MARKET_SCHEDULES, type MarketRegion } from "../lib/wealth-market-scheduler";

type Status = {
  service_configured: boolean;
  job_log_table_ready: boolean;
  job_log_error: string | null;
  last_run: { run_date: string; status: "success" | "partial" | "failed"; completed_at: string | null; summary: Record<string, unknown> | null } | null;
  latest_snapshot: { snapshot_date: string; data_status: "complete" | "partial" | "stale"; net_worth: number; created_at: string } | null;
  quote_summary: {
    supported_assets: number;
    priced_assets: number;
    stale_assets?: number;
    missing_assets?: number;
    latest_price_as_of: string | null;
    markets?: { region: MarketRegion; label: string; timezone: string; equity_refresh: string; fund_polls: string[]; equity_hours: string; total_assets: number; priced_assets: number; stale_assets: number; missing_assets: number; latest_price_as_of: string | null; market_open: boolean; live_eligible_assets: number; live_fresh_assets: number; live_stale_assets: number }[];
  };
};

const dateTime = (value: string | null | undefined) => value
  ? new Date(value).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false })
  : "暂无记录";
const money = (value: number) => "¥" + Number(value || 0).toLocaleString("zh-CN", { maximumFractionDigits: 2 });

export default function WealthAutomationStatus({ refreshKey = 0 }: { refreshKey?: number }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) throw new Error("登录状态不可用，请重新登录。");
      const response = await fetch("/api/wealth/status", {
        headers: { Authorization: "Bearer " + session.access_token },
        cache: "no-store"
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "读取后台估值状态失败。");
      setStatus(result as Status);
    } catch (e) {
      setStatus(null);
      setError(e instanceof Error ? e.message : "读取估值状态失败。");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => { void load(); }, 60_000);
    return () => window.clearInterval(timer);
  }, [load, refreshKey]);

  const runLabel = !status ? "状态不可用"
    : !status.service_configured ? "待配置服务端密钥"
    : !status.job_log_table_ready ? "待初始化任务日志表"
    : !status.last_run ? "尚无后台执行记录"
    : status.last_run.status === "success" ? "最近执行成功"
    : status.last_run.status === "partial" ? "最近执行部分成功" : "最近执行失败";
  const snapshotLabel = status?.latest_snapshot?.data_status === "complete" ? "数据完整"
    : status?.latest_snapshot?.data_status === "partial" ? "部分资产缺少估值"
    : status?.latest_snapshot?.data_status === "stale" ? "包含过期估值" : "尚无快照";

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_8px_28px_rgba(15,23,42,.035)]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[.18em] text-indigo-500">VALUATION AUTOMATION</p>
          <h2 className="mt-1 text-base font-semibold text-slate-950">盘中估值与后台任务</h2>
          <p className="mt-1 text-xs leading-5 text-slate-500">金融页面打开时，按当地交易时段每 60 秒获取最新可用报价；后台每 15 分钟巡检当前开市市场。股票/ETF 获取盘中行情，支持的境内基金获取盘中估算净值，其他基金保留最新正式公布净值。</p>
        </div>
        <button onClick={() => void load()} disabled={loading} className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50">
          {loading ? "检查中…" : "刷新状态"}
        </button>
      </div>
      {error && <p className="mt-3 rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-800">{error}</p>}
      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl bg-slate-50 p-3">
          <p className="text-[10px] text-slate-400">后台任务</p>
          <p className="mt-1 text-sm font-semibold text-slate-800">{loading ? "读取中…" : runLabel}</p>
          <p className="mt-1 text-[10px] text-slate-500">{dateTime(status?.last_run?.completed_at)}</p>
        </div>
        <div className="rounded-xl bg-slate-50 p-3">
          <p className="text-[10px] text-slate-400">最近净资产快照</p>
          <p className="mt-1 text-sm font-semibold text-slate-800">{status?.latest_snapshot?.snapshot_date || "暂无快照"}</p>
          <p className="mt-1 text-[10px] text-slate-500">{snapshotLabel} · {status?.latest_snapshot ? money(Number(status.latest_snapshot.net_worth)) : "等待首次生成"}</p>
        </div>
        <div className="rounded-xl bg-slate-50 p-3">
          <p className="text-[10px] text-slate-400">市场行情覆盖</p>
          <p className="mt-1 text-sm font-semibold text-slate-800">{status?.quote_summary?.priced_assets ?? 0}/{status?.quote_summary?.supported_assets ?? 0} 项已取得报价</p>
          <p className="mt-1 text-[10px] text-slate-500">过期 {status?.quote_summary?.stale_assets ?? 0} 项 · 缺失 {status?.quote_summary?.missing_assets ?? 0} 项</p>
        </div>
        <div className="rounded-xl bg-slate-50 p-3">
          <p className="text-[10px] text-slate-400">最新报价时间</p>
          <p className="mt-1 text-sm font-semibold text-slate-800">{dateTime(status?.quote_summary?.latest_price_as_of)}</p>
          <p className="mt-1 text-[10px] text-slate-500">页面打开时每 60 秒自动轮询；后台每 15 分钟巡检</p>
        </div>
      </div>
      <div className="mt-5 overflow-x-auto rounded-xl border border-slate-100">
        <div className="border-b border-slate-100 px-3 py-3">
          <p className="text-xs font-semibold text-slate-800">全球市场交易时段与估值计划</p>
          <p className="mt-1 text-[10px] leading-4 text-slate-400">页面打开时仅在当地交易时段每 60 秒自动刷新；后台任务每 15 分钟扫描开市市场。收盘时间用于每日最终价格校准，均为当地时间。</p>
        </div>
        <table className="w-full min-w-[980px] text-left text-[11px]">
          <thead className="bg-slate-50 text-[10px] text-slate-400"><tr><th className="px-3 py-2">市场</th><th className="px-3 py-2">交易时区</th><th className="px-3 py-2">收盘校准</th><th className="px-3 py-2">基金净值轮询</th><th className="px-3 py-2">市场状态</th><th className="px-3 py-2">盘中报价覆盖</th><th className="px-3 py-2">总报价覆盖</th><th className="px-3 py-2">最新数据（当地时间）</th></tr></thead>
          <tbody>{MARKET_SCHEDULES.map(market=>{
            const row=status?.quote_summary?.markets?.find(item=>item.region===market.region);
            return <tr key={market.region} className="border-t border-slate-100">
              <td className="px-3 py-2.5 font-semibold text-slate-700">{market.label}<p className="mt-1 text-[9px] font-normal text-slate-400">{market.equityHours}</p></td>
              <td className="px-3 py-2.5 text-slate-500">{market.timezone}</td>
              <td className="px-3 py-2.5 tabular-nums text-slate-600">{market.equityRefresh}</td>
              <td className="px-3 py-2.5 tabular-nums text-slate-600">{market.fundPolls.join(" / ")}</td>
              <td className="px-3 py-2.5">{row?.market_open?<span className="font-semibold text-emerald-600">交易中</span>:<span className="text-slate-400">休市</span>}</td>
              <td className="px-3 py-2.5 tabular-nums text-slate-600">{row?row.live_fresh_assets+"/"+row.live_eligible_assets:"—"}{row?.market_open&&<p className="mt-1 text-[9px] text-slate-400">待更新 {row.live_stale_assets}</p>}</td>
              <td className="px-3 py-2.5 tabular-nums text-slate-600">{row?row.priced_assets+"/"+row.total_assets:"—"}{row&&<p className="mt-1 text-[9px] text-slate-400">过期 {row.stale_assets} · 缺失 {row.missing_assets}</p>}</td>
              <td className="px-3 py-2.5 text-slate-500">{row?formatMarketTime(row.latest_price_as_of,market.region):"—"}</td>
            </tr>;
          })}</tbody>
        </table>
      </div>
      {status && (!status.service_configured || !status.job_log_table_ready) && (
        <p className="mt-3 rounded-xl border border-amber-100 bg-amber-50 p-3 text-xs leading-5 text-amber-900">
          {!status.service_configured ? "尚未配置 SUPABASE_SERVICE_ROLE_KEY，后台估值无法读取所有账户。" : status.job_log_error || "请执行 wealth_job_runs 数据库迁移。"}
        </p>
      )}
      <p className="mt-3 text-[10px] leading-5 text-slate-400">各市场交易所节假日仍会触发检查，但只有行情源返回比账本更新的有效时间戳才会写入；旧报价不会覆盖新报价。基金代码必须能被对应行情源识别，海外股票/ETF 使用 Yahoo Finance 代码格式（如 AAPL、0700.HK、7203.T、VOD.L、SAP.DE）。现金、存款、债券、黄金及其他非行情资产仍需维护估值和汇率。后台任务不会连接券商下单。</p>
    </section>
  );
}
