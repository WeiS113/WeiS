"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import Sidebar from "../../../components/Sidebar";
import { supabase } from "../../../lib/supabase";

type MicrosoftStatus = { connected: boolean; accountEmail: string | null; connectedAt: string | null; lastSyncAt: string | null; lastError: string | null };
type PairedDevice = { id: string; name: string; created_at: string; last_seen_at: string | null };

export default function TaskIntegrationsPage() {
  const [status, setStatus] = useState<MicrosoftStatus>({ connected: false, accountEmail: null, connectedAt: null, lastSyncAt: null, lastError: null });
  const [devices, setDevices] = useState<PairedDevice[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [pairCode, setPairCode] = useState("");
  const [pairExpiry, setPairExpiry] = useState(0);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const authHeaders = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    if (!data.session?.access_token) throw new Error("登录状态已失效，请重新登录。");
    return { Authorization: "Bearer " + data.session.access_token, "Content-Type": "application/json" };
  }, []);

  const loadStatus = useCallback(async () => {
    try {
      const headers = await authHeaders();
      const response = await fetch("/api/integrations/microsoft/status", { headers, cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "读取同步状态失败。");
      setStatus(result);
    } catch (e) { setError(e instanceof Error ? e.message : "读取状态失败。"); }
    finally { setLoading(false); }
  }, [authHeaders]);

  const loadDevices = useCallback(async () => {
    try {
      const headers = await authHeaders();
      const response = await fetch("/api/tasks/devices", { headers, cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "读取设备列表失败。");
      setDevices(result.devices ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "读取设备列表失败。");
    }
  }, [authHeaders]);

  useEffect(() => {
    void loadStatus();
    void loadDevices();
    const params = new URLSearchParams(window.location.search);
    if (params.get("microsoft") === "connected") setMessage("Microsoft To Do 已连接。");
    if (params.get("microsoft") === "error") setError(params.get("message") || "Microsoft 连接失败。");
  }, [loadStatus, loadDevices]);

  async function connectMicrosoft() {
    setBusy("connect"); setError(""); setMessage("");
    try {
      const headers = await authHeaders();
      const response = await fetch("/api/integrations/microsoft/connect", { method: "POST", headers });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "无法启动 Microsoft 授权。");
      window.location.assign(result.authorizationUrl);
    } catch (e) { setError(e instanceof Error ? e.message : "连接失败。"); setBusy(""); }
  }

  async function syncMicrosoft() {
    setBusy("sync"); setError(""); setMessage("");
    try {
      const headers = await authHeaders();
      const response = await fetch("/api/integrations/microsoft/sync", { method: "POST", headers });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "同步失败。");
      setMessage("同步完成：从 Microsoft 导入 " + result.imported + " 项，更新 " + result.updated + " 项，推送 " + result.exported + " 项。");
      await loadStatus();
    } catch (e) { setError(e instanceof Error ? e.message : "同步失败。"); }
    finally { setBusy(""); }
  }

  async function disconnectMicrosoft() {
    if (!window.confirm("断开 Microsoft To Do 后，WeiS 内任务不会删除，Microsoft 中的任务也不会删除。确定继续吗？")) return;
    setBusy("disconnect"); setError(""); setMessage("");
    try {
      const headers = await authHeaders();
      const response = await fetch("/api/integrations/microsoft/disconnect", { method: "POST", headers });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "断开失败。");
      setMessage("Microsoft To Do 已断开。");
      await loadStatus();
    } catch (e) { setError(e instanceof Error ? e.message : "断开失败。"); }
    finally { setBusy(""); }
  }

  async function createPairCode() {
    setBusy("pair"); setError(""); setMessage("");
    try {
      const headers = await authHeaders();
      const response = await fetch("/api/tasks/device/pair", { method: "POST", headers });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "生成配对码失败。");
      setPairCode(result.code);
      setPairExpiry(Date.now() + result.expiresInSeconds * 1000);
      setMessage("配对码已生成，请在 10 分钟内输入到 iPhone 或 Windows 桌面伴侣程序。");
    } catch (e) { setError(e instanceof Error ? e.message : "生成配对码失败。"); }
    finally { setBusy(""); }
  }

  async function copyPairCode() {
    if (!pairCode) return;
    await navigator.clipboard.writeText(pairCode);
    setMessage("配对码已复制。");
  }

  async function revokeDevice(device: PairedDevice) {
    if (!window.confirm("确定撤销设备「" + device.name + "」吗？该设备将立即失去访问 WeiS Tasks 的权限。")) return;
    setBusy("revoke:" + device.id); setError(""); setMessage("");
    try {
      const headers = await authHeaders();
      const response = await fetch("/api/tasks/devices", {
        method: "DELETE", headers, body: JSON.stringify({ id: device.id })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "撤销设备失败。");
      setMessage("设备已撤销。");
      await loadDevices();
    } catch (e) { setError(e instanceof Error ? e.message : "撤销设备失败。"); }
    finally { setBusy(""); }
  }

  return (
    <main className="min-h-screen bg-[#f7f7f9] text-slate-900">
      <div className="flex min-h-screen">
        <Sidebar />
        <section className="min-w-0 flex-1 px-5 py-8 md:px-10">
          <div className="mx-auto max-w-5xl">
            <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
              <div><p className="mb-2 text-xs font-semibold tracking-[0.22em] text-slate-400">WEIS PLANNER / CONNECT</p><h1 className="text-3xl font-semibold tracking-tight md:text-4xl">WeiS Tasks</h1><p className="mt-2 text-sm text-slate-500">统一管理任务，并连接 Microsoft To Do、Apple 提醒事项与桌面组件。</p></div>
              <Link href="/planner/widget" className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-700">打开桌面待办窗口 ↗</Link>
            </div>
            {(message || error) && <div className={"mb-5 rounded-xl border px-4 py-3 text-sm " + (error ? "border-rose-200 bg-rose-50 text-rose-700" : "border-emerald-200 bg-emerald-50 text-emerald-800")}>{error || message}</div>}
            <div className="grid gap-5 lg:grid-cols-2">
              <article className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
                <div className="flex items-start justify-between gap-4"><div><div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-blue-50 text-xl text-blue-700">M</div><h2 className="text-xl font-semibold">Microsoft To Do</h2><p className="mt-1 text-sm text-slate-500">通过 Microsoft Graph 实现任务列表、截止日期和完成状态双向同步。</p></div><span className={"rounded-full px-3 py-1 text-xs font-medium " + (status.connected ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500")}>{loading ? "检查中" : status.connected ? "已连接" : "未连接"}</span></div>
                {status.connected ? <div className="mt-5 rounded-2xl bg-slate-50 p-4"><p className="text-sm font-medium">{status.accountEmail || "Microsoft 账户"}</p><p className="mt-1 text-xs text-slate-500">上次同步：{status.lastSyncAt ? new Date(status.lastSyncAt).toLocaleString() : "尚未同步"}</p>{status.lastError && <p className="mt-2 text-xs text-rose-600">{status.lastError}</p>}</div> : <div className="mt-5 rounded-2xl bg-slate-50 p-4 text-sm text-slate-600">连接后可以将 WeiS 任务推送到 Microsoft To Do，也可以将 Microsoft 中的任务导入 WeiS。</div>}
                <div className="mt-5 flex flex-wrap gap-2">{status.connected ? <><button disabled={!!busy} onClick={syncMicrosoft} className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white disabled:opacity-50">{busy === "sync" ? "同步中…" : "立即双向同步"}</button><button disabled={!!busy} onClick={disconnectMicrosoft} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm text-slate-600 disabled:opacity-50">断开连接</button></> : <button disabled={!!busy || loading} onClick={connectMicrosoft} className="rounded-xl bg-[#2563eb] px-4 py-2.5 text-sm font-medium text-white disabled:opacity-50">{busy === "connect" ? "正在跳转…" : "连接 Microsoft To Do"}</button>}</div>
              </article>
              <article className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
                <div className="flex items-start justify-between gap-4"><div><div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-100 text-xl"></div><h2 className="text-xl font-semibold">Apple 提醒事项</h2><p className="mt-1 text-sm text-slate-500">通过 iPhone 原生 EventKit 连接系统提醒事项，并由 WidgetKit 显示主屏幕组件。</p></div><span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-medium text-amber-700">原生伴侣程序</span></div>
                <div className="mt-5 space-y-2 rounded-2xl bg-slate-50 p-4 text-sm text-slate-600"><p>• 在提醒事项中创建专属「WeiS」列表。</p><p>• 仅同步这个列表，不会擅自读取或修改其他私人清单。</p><p>• iPhone 伴侣程序需要你在设备上授权提醒事项访问权限。</p></div>
                <div className="mt-5 flex flex-wrap gap-2"><button disabled={!!busy} onClick={createPairCode} className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white disabled:opacity-50">{busy === "pair" ? "生成中…" : "生成 iPhone 配对码"}</button><a href="https://github.com/WeiS113/WeiS/tree/main/native/ios/WeiSTasks" target="_blank" rel="noreferrer" className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm text-slate-600">iOS 伴侣程序源码 ↗</a></div>
              </article>
              <article className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
                <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-violet-50 text-xl text-violet-700">▣</div><h2 className="text-xl font-semibold">Windows 桌面悬浮窗口</h2><p className="mt-1 text-sm text-slate-500">独立小窗、置顶显示、拖动定位，支持快速完成任务；关闭窗口不会影响后台任务同步。</p>
                <div className="mt-5 rounded-2xl bg-slate-50 p-4 text-sm text-slate-600">使用配对码连接 WeiS 账号。桌面程序采用 Windows 原生窗口，不依赖浏览器一直打开。</div>
                <div className="mt-5 flex flex-wrap gap-2"><button onClick={createPairCode} disabled={!!busy} className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white disabled:opacity-50">生成 Windows 配对码</button><a href="https://github.com/WeiS113/WeiS/actions/workflows/validate-native-task-clients.yml" target="_blank" rel="noreferrer" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">下载 Windows 已构建版本 ↗</a><a href="https://github.com/WeiS113/WeiS/tree/main/native/windows/WeiSTasks.Desktop" target="_blank" rel="noreferrer" className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm text-slate-600">Windows 程序源码 ↗</a></div>
              </article>
              <article className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
                <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-50 text-xl text-emerald-700">▤</div><h2 className="text-xl font-semibold">系统小组件与网页窗口</h2><p className="mt-1 text-sm text-slate-500">iPhone 主屏幕 Widget、Windows 11 小组件板，以及可单独打开的网页待办窗口。</p>
                <div className="mt-5 flex flex-wrap gap-2"><Link href="/planner/widget" className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white">预览待办窗口</Link><button onClick={() => window.open("/planner/widget", "weis-tasks-floating", "width=390,height=680,resizable=yes")} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm text-slate-600">弹出独立小窗</button><a href="https://github.com/WeiS113/WeiS/tree/main/native/ios/WeiSTasks" target="_blank" rel="noreferrer" className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm text-slate-600">iPhone 伴侣源码 ↗</a><a href="https://github.com/WeiS113/WeiS/actions/workflows/build-signed-ios.yml" target="_blank" rel="noreferrer" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">签名构建 iPhone IPA ↗</a></div>
              </article>
            </div>
            {pairCode && <div className="mt-5 rounded-3xl border border-blue-200 bg-blue-50 p-6"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-sm font-semibold text-blue-950">一次性设备配对码</p><p className="mt-1 text-xs text-blue-800">仅能使用一次，10 分钟后过期。不要分享给他人。</p></div><button onClick={copyPairCode} className="rounded-xl border border-blue-200 bg-white px-3 py-2 text-sm text-blue-800">复制配对码</button></div><p className="mt-4 font-mono text-4xl font-semibold tracking-[0.22em] text-blue-950">{pairCode}</p><p className="mt-2 text-xs text-blue-800">有效期至 {new Date(pairExpiry).toLocaleTimeString()}</p></div>}
            <section className="mt-6 rounded-3xl border border-slate-200 bg-white p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div><h2 className="text-lg font-semibold">已连接设备</h2><p className="mt-1 text-sm text-slate-500">查看已授权的 iPhone 和 Windows 设备；丢失设备时可在这里立即撤销访问权限。</p></div>
                <div className="flex items-center gap-2"><span className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-600">{devices.length} 台设备</span><button onClick={loadDevices} disabled={!!busy} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-600 disabled:opacity-50">刷新</button></div>
              </div>
              {devices.length === 0 ? <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">暂时没有已配对设备。生成配对码后，在 iPhone 或 Windows 伴侣程序中连接即可。</p> :
                <div className="mt-4 divide-y divide-slate-100">
                  {devices.map((device) => <div key={device.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div><p className="text-sm font-medium text-slate-800">{device.name}</p><p className="mt-1 text-xs text-slate-500">添加于 {new Date(device.created_at).toLocaleString()} · 最近活动 {device.last_seen_at ? new Date(device.last_seen_at).toLocaleString() : "尚无记录"}</p></div>
                    <button disabled={!!busy} onClick={() => revokeDevice(device)} className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50">{busy === "revoke:" + device.id ? "撤销中…" : "撤销设备"}</button>
                  </div>)}
                </div>}
            </section>
            <section className="mt-6 rounded-3xl border border-slate-200 bg-white p-6"><h2 className="text-lg font-semibold">首次部署需要配置的服务端环境变量</h2><p className="mt-1 text-sm text-slate-500">密钥只保存在服务器环境变量中，不要放进 NEXT_PUBLIC_ 变量或提交到 GitHub。</p><div className="mt-4 grid gap-2 text-sm sm:grid-cols-2">{["SUPABASE_SERVICE_ROLE_KEY","WEIS_TOKEN_ENCRYPTION_KEY","WEIS_OAUTH_STATE_SECRET","MICROSOFT_CLIENT_ID","MICROSOFT_CLIENT_SECRET","MICROSOFT_TENANT_ID","MICROSOFT_REDIRECT_URI","CRON_SECRET"].map((name) => <code key={name} className="rounded-lg bg-slate-50 px-3 py-2 text-slate-700">{name}</code>)}</div><p className="mt-4 text-xs leading-6 text-slate-500">还需要在 Supabase SQL Editor 执行仓库中的 supabase/migrations/202612240001_weis_tasks_integrations.sql 和 supabase/migrations/202612240002_weis_tasks_pairing_rate_limit.sql，并在 Microsoft Entra 应用注册中添加 Web Redirect URI：你的站点域名/api/integrations/microsoft/callback；API 权限选择委托权限 Tasks.ReadWrite、User.Read。</p></section>
          </div>
        </section>
      </div>
    </main>
  );
}
