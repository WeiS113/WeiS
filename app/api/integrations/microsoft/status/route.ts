import { NextResponse } from "next/server";
import { adminClient, authenticatedUserId, jsonError } from "../../../../../lib/server/tasks-security";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const userId = await authenticatedUserId(request);
    const admin = adminClient();
    const { data, error } = await admin.from("task_integrations")
      .select("account_email,connected_at,last_sync_at,last_error")
      .eq("user_id", userId).eq("provider", "microsoft").maybeSingle();
    if (error) throw error;
    return NextResponse.json({
      connected: Boolean(data),
      accountEmail: data?.account_email ?? null,
      connectedAt: data?.connected_at ?? null,
      lastSyncAt: data?.last_sync_at ?? null,
      lastError: data?.last_error ?? null
    });
  } catch (error) {
    return jsonError(error);
  }
}
