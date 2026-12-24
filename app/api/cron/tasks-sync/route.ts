import { NextResponse } from "next/server";
import { adminClient } from "../../../../lib/server/tasks-security";
import { syncMicrosoftTasks } from "../../../../lib/server/microsoft-todo";
export const runtime = "nodejs";
export const maxDuration = 60;
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== "Bearer " + secret) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const admin = adminClient();
  const { data, error } = await admin.from("task_integrations").select("user_id").eq("provider", "microsoft");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const results: Array<{ userId: string; success: boolean; result?: unknown; error?: string }> = [];
  for (const row of data ?? []) {
    try {
      const result = await syncMicrosoftTasks(row.user_id);
      results.push({ userId: row.user_id, success: true, result });
    } catch (syncError) {
      results.push({ userId: row.user_id, success: false, error: syncError instanceof Error ? syncError.message : "Sync failed" });
    }
  }
  return NextResponse.json({ processed: results.length, results });
}
