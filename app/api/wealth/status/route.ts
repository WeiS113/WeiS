import { createClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { isMarketTradingNow, MARKET_SCHEDULES, type MarketRegion } from "../../../../lib/wealth-market-scheduler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type JobRun = {
  run_date: string;
  status: "success" | "partial" | "failed";
  completed_at: string | null;
  summary: Record<string, unknown> | null;
};

export async function GET(request: NextRequest) {
  const authorization = request.headers.get("authorization") ?? "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!url || !anonKey) return NextResponse.json({ error: "Supabase public configuration is missing" }, { status: 503 });

  const userClient = createClient(url, anonKey, {
    global: { headers: { Authorization: "Bearer " + token } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser(token);
  if (authError || !authData.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const userId = authData.user.id;
  const snapshotPromise = userClient.from("wealth_daily_snapshots")
    .select("snapshot_date,data_status,net_worth,created_at")
    .eq("user_id", userId).order("snapshot_date", { ascending: false }).limit(1).maybeSingle();

  // Supabase REST responses are capped; page the user's full asset list instead of silently
  // omitting assets after the default row limit.
  const assets: { id: string; asset_type: string; market_region: MarketRegion; ticker: string | null; current_price: number | string; price_as_of: string | null }[] = [];
  let assetsError: { message: string } | null = null;
  const pageSize = 500;
  for (let offset = 0; offset < 1000000; offset += pageSize) {
    const page = await userClient.from("wealth_assets")
      .select("id,asset_type,market_region,ticker,current_price,price_as_of,archived")
      .eq("user_id", userId).eq("archived", false)
      .order("id", { ascending: true }).range(offset, offset + pageSize - 1);
    if (page.error) { assetsError = page.error; break; }
    const rows = page.data ?? [];
    assets.push(...rows);
    if (rows.length < pageSize) break;
  }
  const snapshotResult = await snapshotPromise;

  if (assetsError || snapshotResult.error) {
    return NextResponse.json({
      error: "Unable to read wealth status",
      detail: assetsError?.message ?? snapshotResult.error?.message,
    }, { status: 500 });
  }

  const marketAssets = assets.filter(a => a.ticker && ["fund", "stock", "etf", "overseas"].includes(a.asset_type));
  const pricedAssets = marketAssets.filter(a => a.price_as_of && Number(a.current_price) > 0);
  const now = Date.now();
  const staleAssets = marketAssets.filter(a => {
    if (!a.price_as_of || Number(a.current_price) <= 0) return true;
    const timestamp = new Date(a.price_as_of).getTime();
    return !Number.isFinite(timestamp) || (now - timestamp) / 86400000 > 7;
  });
  const timestamps = marketAssets.map(a => a.price_as_of).filter((v): v is string => Boolean(v)).sort();
  const marketBreakdown = MARKET_SCHEDULES.map(market => {
    const rows = marketAssets.filter(asset => asset.market_region === market.region);
    const priced = rows.filter(asset => asset.price_as_of && Number(asset.current_price) > 0);
    const stale = rows.filter(asset => {
      if (!asset.price_as_of || Number(asset.current_price) <= 0) return true;
      const age = (now - new Date(asset.price_as_of).getTime()) / 86400000;
      return !Number.isFinite(age) || age > 7;
    });
    const latest = rows.map(asset => asset.price_as_of).filter((value): value is string => Boolean(value)).sort().at(-1) ?? null;
    const marketOpen = isMarketTradingNow(market.region);
    const liveEligible = rows.filter(asset => asset.asset_type !== "fund" || market.region === "CN");
    const liveFresh = liveEligible.filter(asset => {
      if (!asset.price_as_of || Number(asset.current_price) <= 0) return false;
      const ageMs = now - new Date(asset.price_as_of).getTime();
      return Number.isFinite(ageMs) && ageMs >= -60000 && ageMs <= 5 * 60 * 1000;
    });
    return {
      region: market.region,
      market_open: marketOpen,
      live_eligible_assets: liveEligible.length,
      live_fresh_assets: liveFresh.length,
      live_stale_assets: marketOpen ? Math.max(0, liveEligible.length - liveFresh.length) : 0,
      label: market.label,
      timezone: market.timezone,
      equity_refresh: market.equityRefresh,
      fund_polls: market.fundPolls,
      equity_hours: market.equityHours,
      total_assets: rows.length,
      priced_assets: priced.length,
      stale_assets: stale.length,
      missing_assets: rows.length - priced.length,
      latest_price_as_of: latest
    };
  });

  let jobLogTableReady = false;
  let lastRun: JobRun | null = null;
  let jobLogError: string | null = null;
  if (serviceKey) {
    const admin = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await admin.from("wealth_job_runs")
      .select("run_date,status,completed_at,summary")
      .order("completed_at", { ascending: false }).limit(1).maybeSingle();
    if (error) {
      jobLogError = error.code === "42P01" || error.code === "PGRST205"
        ? "任务日志表尚未创建，请执行 202612110003_wealth_job_runs.sql"
        : error.message;
    } else {
      jobLogTableReady = true;
      lastRun = (data as JobRun | null) ?? null;
    }
  }

  return NextResponse.json({
    service_configured: Boolean(serviceKey),
    job_log_table_ready: jobLogTableReady,
    job_log_error: jobLogError,
    last_run: lastRun,
    latest_snapshot: snapshotResult.data ?? null,
    quote_summary: {
      supported_assets: marketAssets.length,
      priced_assets: pricedAssets.length,
      stale_assets: staleAssets.length,
      missing_assets: marketAssets.length - pricedAssets.length,
      latest_price_as_of: timestamps.at(-1) ?? null,
      markets: marketBreakdown,
    },
  }, { headers: { "Cache-Control": "no-store, max-age=0" } });
}
