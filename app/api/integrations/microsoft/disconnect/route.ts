import { NextResponse } from "next/server";
import { adminClient, authenticatedUserId, jsonError } from "../../../../../lib/server/tasks-security";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const userId = await authenticatedUserId(request);
    const admin = adminClient();
    const { error: linksError } = await admin.from("task_external_links").delete().eq("user_id", userId).eq("provider", "microsoft");
    if (linksError) throw linksError;
    const { error: cursorError } = await admin.from("task_sync_cursors").delete().eq("user_id", userId).eq("provider", "microsoft");
    if (cursorError) throw cursorError;
    const { error } = await admin.from("task_integrations").delete().eq("user_id", userId).eq("provider", "microsoft");
    if (error) throw error;
    return NextResponse.json({ success: true });
  } catch (error) {
    return jsonError(error);
  }
}
