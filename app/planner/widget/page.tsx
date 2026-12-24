"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { supabase } from "../../../../lib/supabase";
type Task = { id: number; title: string; completed: boolean; due_date: string | null; due_time: string | null; priority: string | null; project: string | null };
function localDate() { const now = new Date(); return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-"); }
export default function PlannerWidgetPage() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const today = useMemo(localDate, []);
  const load = useCallback(async () => {
    const { data, error: authError } = await supabase.auth.getSession();
    if (authError || !data.session) { setError("请先登录 WeiS，再打开待办窗口。"); setLoading(false); return; }
    const { data: rows, error: queryError } = await supabase.from("tasks").select("id,title,completed,due_date,due_time,priority,project").eq("completed", false).order("due_date", { ascending: true, nullsFirst: false }).order("due_time", { ascending: true, nullsFirst: false }).limit(30);
    if (queryError) setError(queryError.message); else { setTasks(rows ?? []); setError(""); }
    setLoading(false);
  }, []);
  useEffect(() => { void load(); const timer = window.setInterval(() => { void load(); }, 30000); return () => window.clearInterval(timer); }, [load]);
  async function toggle(task: Task) {
    const { error: updateError } = await supabase.from("tasks").update({ completed: !task.completed }).eq("id", task.id);
    if (updateError) setError(updateError.message); else setTasks((current) => current.filter((item) => item.id !== task.id));
  }
  async function addTask(event: React.FormEvent) {
    event.preventDefault(); const clean = title.trim(); if (!clean) return; setSaving(true);
    const { data, error: insertError } = await supabase.from("tasks").insert({ title: clean, completed: false, due_date: today, priority: "normal", project: "未分类", tags: [] }).select("id,title,completed,due_date,due_time,priority,project").single();
    if (insertError) setError(insertError.message); else { setTasks((current) => [...current, data]); setTitle(""); }
    setSaving(false);
  }
  return (
    <main className="min-h-screen bg-[#10131a] p-4 text-white sm:p-5">
      <div className="mx-auto max-w-md overflow-hidden rounded-[28px] border border-white/10 bg-[#191e28] shadow-2xl">
        <header className="flex items-center justify-between border-b border-white/10 px-5 py-4"><div><p className="text-[10px] font-semibold tracking-[0.25em] text-slate-400">WEIS / PLANNER</p><h1 className="mt-1 text-xl font-semibold">今日待办</h1></div><div className="rounded-xl bg-white/10 px-3 py-2 text-xs text-slate-300">{today}</div></header>
        <div className="px-5 py-4">
          <div className="mb-4 flex items-end justify-between"><div><p className="text-3xl font-semibold">{tasks.length}</p><p className="text-xs text-slate-400">待完成任务</p></div><button onClick={() => void load()} className="rounded-lg border border-white/10 px-3 py-2 text-xs text-slate-300">刷新</button></div>
          <form onSubmit={addTask} className="mb-4 flex gap-2"><input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="快速添加一个待办…" className="min-w-0 flex-1 rounded-xl border border-white/10 bg-black/20 px-3 py-3 text-sm outline-none placeholder:text-slate-500 focus:border-white/30"/><button disabled={saving || !title.trim()} className="rounded-xl bg-white px-4 text-sm font-semibold text-slate-900 disabled:opacity-40">{saving ? "…" : "添加"}</button></form>
          {error && <p className="mb-3 rounded-xl bg-rose-500/10 px-3 py-2 text-xs text-rose-300">{error}</p>}
          {loading ? <p className="py-10 text-center text-sm text-slate-400">正在加载任务…</p> : tasks.length === 0 ? <div className="py-12 text-center"><p className="text-2xl">✓</p><p className="mt-2 text-sm text-slate-300">今天没有待完成任务</p></div> : <div className="space-y-2">{tasks.map((task) => <div key={task.id} className="flex items-start gap-3 rounded-2xl border border-white/5 bg-white/[0.035] p-3"><button onClick={() => void toggle(task)} aria-label="完成任务" className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-slate-500 text-xs hover:border-emerald-400 hover:bg-emerald-400/20"></button><div className="min-w-0 flex-1"><p className="break-words text-sm text-slate-100">{task.title}</p><p className="mt-1 text-[11px] text-slate-500">{task.due_date === today ? "今天" : task.due_date || "未安排"}{task.due_time ? " · " + task.due_time.slice(0, 5) : ""}{task.project ? " · " + task.project : ""}</p></div>{task.priority === "high" && <span className="rounded-md bg-rose-500/10 px-2 py-1 text-[10px] text-rose-300">重要</span>}</div>)}</div>}
        </div>
        <footer className="flex items-center justify-between border-t border-white/10 px-5 py-3 text-[11px] text-slate-500"><span>WeiS Tasks · 自动刷新 30 秒</span><Link href="/planner/integrations" className="text-slate-300 hover:text-white">同步设置 ↗</Link></footer>
      </div>
    </main>
  );
}
