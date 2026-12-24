import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { adminClient, jsonError, sha256 } from "../../../../../lib/server/tasks-security";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const body = await request.json() as { code?: string; name?: string };
    const code = String(body.code ?? "").replace(/\s/g, "");
    const admin = adminClient();
    const ip = request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    const ipHash = sha256(ip + ":" + (process.env.WEIS_OAUTH_STATE_SECRET || "weis-pairing-rate-limit"));
    const nowDate = new Date();
    const { data: attempts, error: rateError } = await admin.from("task_device_pairing_attempts")
      .select("attempts,window_started_at,blocked_until").eq("ip_hash", ipHash).maybeSingle();
    if (rateError) throw rateError;
    if (attempts?.blocked_until && new Date(attempts.blocked_until).getTime() > nowDate.getTime()) {
      return NextResponse.json({ error: "配对尝试过于频繁，请稍后再试。" }, { status: 429 });
    }
    const windowExpired = !attempts || nowDate.getTime() - new Date(attempts.window_started_at).getTime() > 15 * 60 * 1000;
    if (windowExpired) {
      const { error } = await admin.from("task_device_pairing_attempts").upsert({
        ip_hash: ipHash, attempts: 1, window_started_at: nowDate.toISOString(), blocked_until: null
      }, { onConflict: "ip_hash" });
      if (error) throw error;
    } else {
      const nextAttempts = Number(attempts.attempts || 0) + 1;
      const blockedUntil = nextAttempts > 12 ? new Date(nowDate.getTime() + 15 * 60 * 1000).toISOString() : null;
      const { error } = await admin.from("task_device_pairing_attempts").update({
        attempts: nextAttempts, blocked_until: blockedUntil
      }).eq("ip_hash", ipHash);
      if (error) throw error;
      if (blockedUntil) return NextResponse.json({ error: "配对尝试过于频繁，请 15 分钟后再试。" }, { status: 429 });
    }
    if (!/^\d{8}$/.test(code)) return NextResponse.json({ error: "请输入有效的 8 位配对码。" }, { status: 400 });

    const now = nowDate.toISOString();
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
