import { NextResponse } from "next/server";
import { authenticatedDevice, jsonError } from "../../../../../lib/server/tasks-security";

export const runtime = "nodejs";

function cleanText(value: unknown, max = 500) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export async function GET(request: Request) {
  try {
    const { userId, admin } = await authenticatedDevice(request);
    const url = new URL(request.url);
    const requestedOffset = Number(url.searchParams.get("offset") || 0);
    const offset = Number.isInteger(requestedOffset) ? Math.max(0, Math.min(requestedOffset, 1000000)) : 0;
    const pageSize = 250;
    const { data, error } = await admin
      .from("tasks")
      .select("id,title,completed,due_date,due_time,priority,project,tags,notes,reminder_at,created_at,updated_at")
      .eq("user_id", userId)
      .order("due_date", { ascending: true, nullsFirst: false })
      .order("due_time", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: false })
      .range(offset, offset + pageSize - 1);
    if (error) throw error;
    const rows = data ?? [];
    return NextResponse.json({
      tasks: rows,
      nextOffset: rows.length === pageSize ? offset + pageSize : null,
      serverTime: new Date().toISOString()
    });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const { userId, admin } = await authenticatedDevice(request);
    const body = await request.json() as Record<string, unknown>;
    const title = cleanText(body.title, 200);
    if (!title) return NextResponse.json({ error: "任务名称不能为空。" }, { status: 400 });

    const payload = {
      user_id: userId,
      title,
      completed: Boolean(body.completed),
      due_date: cleanText(body.due_date, 10) || null,
      due_time: cleanText(body.due_time, 8) || null,
      priority: ["high", "normal", "low"].includes(String(body.priority)) ? String(body.priority) : "normal",
      project: cleanText(body.project, 100) || "Apple 提醒事项",
      tags: Array.isArray(body.tags) ? body.tags.filter((x): x is string => typeof x === "string").slice(0, 20) : [],
      notes: cleanText(body.notes, 4000)
    };
    const { data, error } = await admin.from("tasks").insert(payload).select("*").single();
    if (error) throw error;
    return NextResponse.json({ task: data }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const { userId, admin } = await authenticatedDevice(request);
    const body = await request.json() as Record<string, unknown>;
    const id = Number(body.id);
    if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "任务 ID 无效。" }, { status: 400 });

    const patch: Record<string, unknown> = {};
    if (typeof body.title === "string") patch.title = cleanText(body.title, 200);
    if (typeof body.completed === "boolean") patch.completed = body.completed;
    if (body.due_date === null || typeof body.due_date === "string") patch.due_date = body.due_date || null;
    if (body.due_time === null || typeof body.due_time === "string") patch.due_time = body.due_time || null;
    if (["high", "normal", "low"].includes(String(body.priority))) patch.priority = body.priority;
    if (typeof body.project === "string") patch.project = cleanText(body.project, 100) || "未分类";
    if (typeof body.notes === "string") patch.notes = cleanText(body.notes, 4000);
    if (Array.isArray(body.tags)) patch.tags = body.tags.filter((x): x is string => typeof x === "string").slice(0, 20);
    if (!Object.keys(patch).length) return NextResponse.json({ error: "没有可更新的字段。" }, { status: 400 });

    const { data, error } = await admin
      .from("tasks")
      .update(patch)
      .eq("id", id)
      .eq("user_id", userId)
      .select("*")
      .single();
    if (error) throw error;
    return NextResponse.json({ task: data });
  } catch (error) {
    return jsonError(error);
  }
}
