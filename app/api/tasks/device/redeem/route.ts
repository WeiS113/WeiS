import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { adminClient, jsonError, sha256 } from "../../../../../lib/server/tasks-security";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const body = await request.json() as { code?: string; name?: string };
    const code = String(body.code ?? "").replace(/\s/g, "");
    if (!/^\d{8}$/.test(code)) return NextResponse.json({ error: "请输入有效的 8 位配对码。" }, { status: 400 });

    const admin = adminClient();
    const now = new Date().toISOString();
    const { data: pairing, error: lookupError } = await admin
      .from("task_device_pairings")
      .select("id,user_id")
      .eq("code_hash", sha256(code))
      .is("used_at", null)
      .gt("expires_at", now)
      .maybeSingle();

    if (lookupError) throw lookupError;
    if (!pairing) return NextResponse.json({ error: "配对码无效、已使用或已过期，请在 WeiS 重新生成。" }, { status: 400 });

    const { data: claimed, error: claimError } = await admin
      .from("task_device_pairings")
      .update({ used_at: now })
      .eq("id", pairing.id)
      .is("used_at", null)
      .select("id,user_id")
      .maybeSingle();

    if (claimError) throw claimError;
    if (!claimed) return NextResponse.json({ error: "配对码已被使用，请重新生成。" }, { status: 409 });

    const token = "wst_" + randomBytes(32).toString("base64url");
    const { error: insertError } = await admin.from("task_devices").insert({
      user_id: claimed.user_id,
      name: String(body.name ?? "WeiS device").slice(0, 80),
      token_hash: sha256(token)
    });
    if (insertError) throw insertError;

    return NextResponse.json({ token, message: "设备已成功连接 WeiS Tasks。" });
  } catch (error) {
    return jsonError(error);
  }
}
