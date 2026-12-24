import { NextResponse } from "next/server";
import { authenticatedUserId, jsonError, signOAuthState } from "../../../../../lib/server/tasks-security";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const userId = await authenticatedUserId(request);
    const clientId = process.env.MICROSOFT_CLIENT_ID;
    if (!clientId) throw new Error("尚未配置 MICROSOFT_CLIENT_ID。");
    const tenant = process.env.MICROSOFT_TENANT_ID || "common";
    const redirectUri = process.env.MICROSOFT_REDIRECT_URI || new URL("/api/integrations/microsoft/callback", request.url).toString();
    const state = signOAuthState(userId);
    const authorize = new URL("https://login.microsoftonline.com/" + tenant + "/oauth2/v2.0/authorize");
    authorize.search = new URLSearchParams({
      client_id: clientId,
      response_type: "code",
      redirect_uri: redirectUri,
      response_mode: "query",
      scope: "openid profile offline_access User.Read Tasks.ReadWrite",
      state
    }).toString();

    const response = NextResponse.json({ authorizationUrl: authorize.toString() });
    response.cookies.set("weis_ms_oauth_state", state, {
      httpOnly: true,
      secure: new URL(request.url).protocol === "https:",
      sameSite: "lax",
      path: "/api/integrations/microsoft/callback",
      maxAge: 600
    });
    return response;
  } catch (error) {
    return jsonError(error);
  }
}
