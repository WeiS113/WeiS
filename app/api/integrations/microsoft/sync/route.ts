import { NextResponse } from "next/server";
import { authenticatedUserId, jsonError } from "../../../../../lib/server/tasks-security";
import { syncMicrosoftTasks } from "../../../../../lib/server/microsoft-todo";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    const userId = await authenticatedUserId(request);
    const result = await syncMicrosoftTasks(userId);
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    return jsonError(error);
  }
}
