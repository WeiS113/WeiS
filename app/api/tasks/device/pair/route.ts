import { randomInt } from "node:crypto";
import { NextResponse } from "next/server";
import { adminClient, authenticatedUserId, jsonError, sha256 } from "../../../../../lib/server/tasks-security";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const userId = await authenticatedUserId(request);
    const admin = adminClient();
    const code = String(randomInt(10_000_000, 99_999_999));
    const { error } = await admin.from("task_device_pairings").insert({
      user_id: userId,
      code_hash: sha256(code),
      expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString()
    });
    if (error) throw error;
    return NextResponse.json({ code, expiresInSeconds: 600 });
  } catch (error) {
    return jsonError(error);
  }
}
