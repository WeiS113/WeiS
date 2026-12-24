import { NextResponse } from "next/server";
import { adminClient, encryptSecret, verifyOAuthState } from "../../../../../lib/server/tasks-security";

export const runtime = "nodejs";

function cookieValue(request: Request, name: string) {
  const raw = request.headers.get("cookie") || "";
  const part = raw.split(";").map((item) => item.trim()).find((item) => item.startsWith(name + "="));
  return part ? decodeURIComponent(part.slice(name.length + 1)) : null;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const base = new URL("/planner/integrations", request.url);
  try {
    const error = url.searchParams.get("error");
    if (error) throw new Error(url.searchParams.get("error_description") || error);
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    const cookieState = cookieValue(request, "weis_ms_oauth_state");
    if (!code || !state || !cookieState || state !== cookieState) throw new Error("Microsoft 授权状态校验失败，请重新连接。");
    const { userId } = verifyOAuthState(state);

    const tenant = process.env.MICROSOFT_TENANT_ID || "common";
    const redirectUri = process.env.MICROSOFT_REDIRECT_URI || new URL("/api/integrations/microsoft/callback", request.url).toString();
    const tokenResponse = await fetch("https://login.microsoftonline.com/" + tenant + "/oauth2/v2.0/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: process.env.MICROSOFT_CLIENT_ID || "",
        client_secret: process.env.MICROSOFT_CLIENT_SECRET || "",
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri,
        scope: "openid profile offline_access User.Read Tasks.ReadWrite"
      })
    });
    const token = await tokenResponse.json();
    if (!tokenResponse.ok || !token.access_token || !token.refresh_token) {
      throw new Error(token.error_description || "无法取得 Microsoft 授权令牌。");
    }

    const profileResponse = await fetch("https://graph.microsoft.com/v1.0/me?$select=displayName,mail,userPrincipalName", {
      headers: { Authorization: "Bearer " + token.access_token },
      cache: "no-store"
    });
    const profile = profileResponse.ok ? await profileResponse.json() : {};
    const admin = adminClient();
    const { error: saveError } = await admin.from("task_integrations").upsert({
      user_id: userId,
      provider: "microsoft",
      account_email: profile.mail || profile.userPrincipalName || null,
      access_token_ciphertext: encryptSecret(token.access_token),
      refresh_token_ciphertext: encryptSecret(token.refresh_token),
      token_expires_at: new Date(Date.now() + Number(token.expires_in || 3600) * 1000).toISOString(),
      connected_at: new Date().toISOString(),
      last_error: null
    }, { onConflict: "user_id,provider" });
    if (saveError) throw saveError;

    base.searchParams.set("microsoft", "connected");
  } catch (error) {
    base.searchParams.set("microsoft", "error");
    base.searchParams.set("message", error instanceof Error ? error.message.slice(0, 180) : "连接失败");
  }

  const response = NextResponse.redirect(base);
  response.cookies.delete("weis_ms_oauth_state");
  return response;
}
