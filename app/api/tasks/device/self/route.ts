import { NextResponse } from "next/server";
import { authenticatedDevice, jsonError } from "../../../../../lib/server/tasks-security";

export const runtime = "nodejs";

export async function DELETE(request: Request) {
  try {
    const { deviceId, admin } = await authenticatedDevice(request);
    const { error } = await admin.from("task_devices").delete().eq("id", deviceId);
    if (error) throw error;
    return NextResponse.json({ revoked: true });
  } catch (error) {
    return jsonError(error);
  }
}
