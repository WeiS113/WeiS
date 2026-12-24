import { createClient } from "@supabase/supabase-js";
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error("Missing server environment variable: " + name);
  return value;
}

export function adminClient() {
  return createClient(
    required("NEXT_PUBLIC_SUPABASE_URL"),
    required("SUPABASE_SERVICE_ROLE_KEY"),
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
}

export async function authenticatedUserId(request: Request): Promise<string> {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) throw new Error("UNAUTHORIZED");
  const client = createClient(
    required("NEXT_PUBLIC_SUPABASE_URL"),
    required("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"),
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) throw new Error("UNAUTHORIZED");
  return data.user.id;
}

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export async function authenticatedDevice(request: Request) {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) throw new Error("UNAUTHORIZED");
  const admin = adminClient();
  const { data, error } = await admin
    .from("task_devices")
    .select("id,user_id")
    .eq("token_hash", sha256(token))
    .maybeSingle();
  if (error || !data) throw new Error("UNAUTHORIZED");
  await admin.from("task_devices").update({ last_seen_at: new Date().toISOString() }).eq("id", data.id);
  return { userId: data.user_id as string, deviceId: data.id as string, admin };
}

function encryptionKey(): Buffer {
  const raw = required("WEIS_TOKEN_ENCRYPTION_KEY");
  const key = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, "hex") : Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("WEIS_TOKEN_ENCRYPTION_KEY must decode to exactly 32 bytes (base64 or 64-char hex).");
  return key;
}

export function encryptSecret(value: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), encrypted.toString("base64url")].join(".");
}

export function decryptSecret(value: string): string {
  const [ivText, tagText, dataText] = value.split(".");
  if (!ivText || !tagText || !dataText) throw new Error("Invalid encrypted token payload.");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(ivText, "base64url"));
  decipher.setAuthTag(Buffer.from(tagText, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(dataText, "base64url")), decipher.final()]).toString("utf8");
}

export function signOAuthState(userId: string): string {
  const payload = Buffer.from(JSON.stringify({
    userId,
    nonce: randomBytes(16).toString("hex"),
    expiresAt: Date.now() + 10 * 60 * 1000
  })).toString("base64url");
  const signature = createHmac("sha256", required("WEIS_OAUTH_STATE_SECRET")).update(payload).digest("base64url");
  return payload + "." + signature;
}

export function verifyOAuthState(state: string): { userId: string } {
  const [payload, signature] = state.split(".");
  if (!payload || !signature) throw new Error("Invalid OAuth state.");
  const expected = createHmac("sha256", required("WEIS_OAUTH_STATE_SECRET")).update(payload).digest();
  const actual = Buffer.from(signature, "base64url");
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw new Error("Invalid OAuth state signature.");
  const decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { userId: string; expiresAt: number };
  if (!decoded.userId || decoded.expiresAt < Date.now()) throw new Error("OAuth state expired.");
  return { userId: decoded.userId };
}

export function jsonError(error: unknown, status = 500) {
  const message = error instanceof Error ? error.message : "Unexpected server error.";
  const code = message === "UNAUTHORIZED" ? 401 : status;
  return Response.json({ error: message }, { status: code });
}
