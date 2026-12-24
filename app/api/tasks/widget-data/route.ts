import { NextResponse } from "next/server";
import { adminClient, authenticatedUserId, jsonError } from "../../../../lib/server/tasks-security";
export const runtime = "nodejs";
export async function GET(request: Request) {
  try {
    const userId = await authenticatedUserId(request);
    const admin = adminClient();
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Shanghai" });
    const { data, error } = await admin.from("tasks").select("id,title,completed,due_date,due_time,priority,project").eq("user_id", userId).eq("completed", false).order("due_date", { ascending: true, nullsFirst: false }).order("due_time", { ascending: true, nullsFirst: false }).limit(8);
    if (error) throw error;
    const tasks = (data ?? []).map((task) => ({ id: task.id, title: task.title, dueLabel: task.due_date === today ? (task.due_time || "今天") : (task.due_date || "未安排"), priority: task.priority || "normal" }));
    return NextResponse.json({ title: "WeiS Tasks", summary: tasks.length ? "还有 " + tasks.length + " 项待办" : "今天安排已清空", tasks, openUrl: new URL("/planner/widget", request.url).toString(), updatedAt: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return jsonError(error); }
}
