import { NextResponse } from "next/server";
import { adminClient, authenticatedUserId, jsonError } from "../../../../lib/server/tasks-security";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const userId = await authenticatedUserId(request);
    const admin = adminClient();
    const { data, error } = await admin.from("task_devices")
      .select("id,name,created_at,last_seen_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false });
    if (error) throw error;
    return NextResponse.json({ devices: data ?? [] });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const userId = await authenticatedUserId(request);
    const body = await request.json() as { id?: string };
    const id = String(body.id ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
      return NextResponse.json({ error: "设备 ID 无效。" }, { status: 400 });
    }
    const admin = adminClient();
    const { data, error } = await admin.from("task_devices")
      .delete().eq("id", id).eq("user_id", userId).select("id").maybeSingle();
    if (error) throw error;
    if (!data) return NextResponse.json({ error: "设备不存在或已撤销。" }, { status: 404 });
    return NextResponse.json({ revoked: true });
  } catch (error) {
    return jsonError(error);
  }
}
