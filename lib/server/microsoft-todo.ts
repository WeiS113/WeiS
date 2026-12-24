import { randomUUID } from "node:crypto";
import { adminClient, decryptSecret, encryptSecret } from "./tasks-security";

type AnyRow = Record<string, any>;
const GRAPH = "https://graph.microsoft.com/v1.0";

async function graph(token: string, url: string, method = "GET", body?: unknown) {
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
      Prefer: 'outlook.timezone="China Standard Time"'
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store"
  });
  if (response.status === 204) return null;
  const text = await response.text();
  const payload = text ? JSON.parse(text) : null;
  if (!response.ok) {
    const message = payload?.error?.message || ("Microsoft Graph request failed (" + response.status + ").");
    const apiError = new Error(message) as Error & { status?: number; code?: string };
    apiError.status = response.status;
    apiError.code = payload?.error?.code;
    throw apiError;
  }
  return payload;
}

async function graphPages(token: string, firstUrl: string) {
  const items: AnyRow[] = [];
  let next: string | undefined = firstUrl;
  let deltaLink: string | null = null;
  while (next) {
    const page = await graph(token, next);
    items.push(...(page?.value ?? []));
    next = page?.["@odata.nextLink"] || undefined;
    deltaLink = page?.["@odata.deltaLink"] || deltaLink;
  }
  return { items, deltaLink };
}

function toLocal(remote: AnyRow, listName: string) {
  const due = remote.dueDateTime?.dateTime as string | undefined;
  const dueDate = due ? due.slice(0, 10) : null;
  const time = due && due.length >= 16 ? due.slice(11, 16) : null;
  const reminder = remote.reminderDateTime?.dateTime as string | undefined;
  return {
    title: String(remote.title || "未命名任务").slice(0, 200),
    completed: remote.status === "completed",
    due_date: dueDate,
    due_time: time && time !== "00:00" ? time : null,
    priority: remote.importance === "high" ? "high" : remote.importance === "low" ? "low" : "normal",
    project: listName || "Microsoft To Do",
    notes: String(remote.body?.content || "").slice(0, 4000),
    reminder_at: reminder ? new Date(reminder).toISOString() : null
  };
}

function toRemote(local: AnyRow) {
  const date = local.due_date ? String(local.due_date) : null;
  const time = local.due_time ? String(local.due_time).slice(0, 5) : "00:00";
  const payload: AnyRow = {
    title: String(local.title || "未命名任务"),
    status: local.completed ? "completed" : "notStarted",
    importance: local.priority === "high" ? "high" : local.priority === "low" ? "low" : "normal"
  };
  if (date) {
    payload.dueDateTime = {
      dateTime: date + "T" + time + ":00",
      timeZone: "China Standard Time"
    };
  } else {
    payload.dueDateTime = null;
  }
  payload.body = { contentType: "text", content: String(local.notes || "") };
  if (local.reminder_at) {
    payload.isReminderOn = true;
    payload.reminderDateTime = {
      dateTime: new Date(local.reminder_at).toISOString().replace("Z", ""),
      timeZone: "UTC"
    };
  } else {
    payload.isReminderOn = false;
  }
  return payload;
}

async function getFreshToken(userId: string, admin: ReturnType<typeof adminClient>) {
  const { data: integration, error } = await admin
    .from("task_integrations")
    .select("*")
    .eq("user_id", userId)
    .eq("provider", "microsoft")
    .maybeSingle();
  if (error) throw error;
  if (!integration) throw new Error("Microsoft To Do 尚未连接。");

  let accessToken = decryptSecret(integration.access_token_ciphertext);
  const refreshToken = decryptSecret(integration.refresh_token_ciphertext);
  if (new Date(integration.token_expires_at).getTime() > Date.now() + 90_000) {
    return { accessToken, integration };
  }

  const tenant = process.env.MICROSOFT_TENANT_ID || "common";
  const response = await fetch("https://login.microsoftonline.com/" + tenant + "/oauth2/v2.0/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.MICROSOFT_CLIENT_ID || "",
      client_secret: process.env.MICROSOFT_CLIENT_SECRET || "",
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      scope: "openid profile offline_access User.Read Tasks.ReadWrite"
    })
  });
  const payload = await response.json();
  if (!response.ok || !payload.access_token || !payload.refresh_token) {
    throw new Error(payload?.error_description || "Microsoft 登录凭据已失效，请重新连接。");
  }
  accessToken = payload.access_token;
  const { error: saveError } = await admin.from("task_integrations").update({
    access_token_ciphertext: encryptSecret(payload.access_token),
    refresh_token_ciphertext: encryptSecret(payload.refresh_token),
    token_expires_at: new Date(Date.now() + Number(payload.expires_in || 3600) * 1000).toISOString(),
    last_error: null
  }).eq("id", integration.id);
  if (saveError) throw saveError;
  return { accessToken, integration };
}

export async function syncMicrosoftTasks(userId: string) {
  const admin = adminClient();
  let lockToken: string | null = null;
  let integrationId: string | null = null;
  let lockAcquired = false;
  try {
    const { data: integrationMeta, error: metaError } = await admin.from("task_integrations")
      .select("id").eq("user_id", userId).eq("provider", "microsoft").maybeSingle();
    if (metaError) throw metaError;
    if (!integrationMeta) throw new Error("Microsoft To Do 尚未连接。");
    integrationId = integrationMeta.id;
    lockToken = randomUUID();
    const lockUntil = new Date(Date.now() + 2 * 60 * 1000).toISOString();
    const now = new Date().toISOString();
    const { data: nullLock, error: nullLockError } = await admin.from("task_integrations")
      .update({ sync_lock_token: lockToken, sync_lock_until: lockUntil })
      .eq("id", integrationId).is("sync_lock_until", null).select("id").maybeSingle();
    if (nullLockError) throw nullLockError;
    let acquired = Boolean(nullLock);
    if (!acquired) {
      const { data: expiredLock, error: expiredLockError } = await admin.from("task_integrations")
        .update({ sync_lock_token: lockToken, sync_lock_until: lockUntil })
        .eq("id", integrationId).lt("sync_lock_until", now).select("id").maybeSingle();
      if (expiredLockError) throw expiredLockError;
      acquired = Boolean(expiredLock);
    }
    if (!acquired) throw new Error("Microsoft To Do 正在同步，请稍后再试。");
    lockAcquired = true;
    const { accessToken, integration } = await getFreshToken(userId, admin);
    const listsResult = await graphPages(accessToken, GRAPH + "/me/todo/lists?$top=100");
    const lists = listsResult.items;
    const listById = new Map<string, AnyRow>(lists.map((item) => [item.id, item]));
    const activeListIds = new Set<string>(lists.map((item) => String(item.id)));
    // If a Microsoft list was deleted, keep its WeiS tasks and recreate the mapping/list below.
    const { data: staleListLinks, error: staleListError } = await admin.from("task_external_links")
      .select("id,external_list_id").eq("user_id", userId).eq("provider", "microsoft");
    if (staleListError) throw staleListError;
    for (const staleLink of staleListLinks ?? []) {
      if (!activeListIds.has(String(staleLink.external_list_id))) {
        const { error: unlinkError } = await admin.from("task_external_links").delete().eq("id", staleLink.id);
        if (unlinkError) throw unlinkError;
      }
    }
    const { data: cursors, error: cursorError } = await admin
      .from("task_sync_cursors")
      .select("*")
      .eq("user_id", userId)
      .eq("provider", "microsoft");
    if (cursorError) throw cursorError;
    const cursorByList = new Map<string, AnyRow>((cursors ?? []).map((item: AnyRow) => [item.external_list_id, item]));

    let imported = 0;
    let updated = 0;
    let exported = 0;
    let removed = 0;

    for (const list of lists) {
      const existingCursor = cursorByList.get(list.id);
      const initialDeltaUrl = GRAPH + "/me/todo/lists/" + encodeURIComponent(list.id) + "/tasks/delta";
      const startUrl = existingCursor?.delta_link || initialDeltaUrl;
      let changes: { items: AnyRow[]; deltaLink: string | null };
      try {
        changes = await graphPages(accessToken, startUrl);
      } catch (deltaError) {
        const graphError = deltaError as Error & { status?: number; code?: string };
        if (existingCursor && (graphError.status === 410 || graphError.code === "syncStateNotFound")) {
          await admin.from("task_sync_cursors").delete().eq("id", existingCursor.id);
          changes = await graphPages(accessToken, initialDeltaUrl);
        } else {
          throw deltaError;
        }
      }

      for (const remote of changes.items) {
        const { data: mapping, error: mappingError } = await admin
          .from("task_external_links")
          .select("*")
          .eq("user_id", userId)
          .eq("provider", "microsoft")
          .eq("external_task_id", remote.id)
          .maybeSingle();
        if (mappingError) throw mappingError;

        if (remote["@removed"]) {
          if (mapping) {
            await admin.from("tasks").delete().eq("id", mapping.local_task_id).eq("user_id", userId);
            await admin.from("task_external_links").delete().eq("id", mapping.id);
            removed += 1;
          }
          continue;
        }

        if (!mapping) {
          const payload = { ...toLocal(remote, list.displayName), user_id: userId };
          const { data: created, error: createError } = await admin.from("tasks").insert(payload).select("*").single();
          if (createError) throw createError;
          const { error: linkError } = await admin.from("task_external_links").insert({
            user_id: userId,
            provider: "microsoft",
            local_task_id: created.id,
            external_list_id: list.id,
            external_task_id: remote.id,
            last_synced_local_updated_at: created.updated_at,
            last_synced_remote_updated_at: remote.lastModifiedDateTime || new Date().toISOString()
          });
          if (linkError) throw linkError;
          imported += 1;
        } else {
          const { data: local, error: localError } = await admin.from("tasks")
            .select("*").eq("id", mapping.local_task_id).eq("user_id", userId).maybeSingle();
          if (localError) throw localError;
          if (!local) continue;

          const localTime = new Date(local.updated_at || local.created_at).getTime();
          const remoteTime = new Date(remote.lastModifiedDateTime || 0).getTime();
          const localSnapshot = new Date(mapping.last_synced_local_updated_at || mapping.updated_at).getTime();
          const remoteSnapshot = new Date(mapping.last_synced_remote_updated_at || 0).getTime();
          const localChanged = Number.isFinite(localTime) && localTime > localSnapshot + 1000;
          const remoteChanged = Number.isFinite(remoteTime) && remoteTime > remoteSnapshot + 1000;

          if (remoteChanged && (!localChanged || remoteTime >= localTime)) {
            const { data: saved, error: updateError } = await admin.from("tasks")
              .update(toLocal(remote, list.displayName))
              .eq("id", local.id).eq("user_id", userId).select("*").single();
            if (updateError) throw updateError;
            await admin.from("task_external_links").update({
              last_synced_local_updated_at: saved.updated_at,
              last_synced_remote_updated_at: remote.lastModifiedDateTime || new Date().toISOString(),
              sync_status: "synced"
            }).eq("id", mapping.id);
            updated += 1;
          }
        }
      }

      if (changes.deltaLink) {
        const { error: saveCursorError } = await admin.from("task_sync_cursors").upsert({
          user_id: userId,
          provider: "microsoft",
          external_list_id: list.id,
          delta_link: changes.deltaLink
        }, { onConflict: "user_id,provider,external_list_id" });
        if (saveCursorError) throw saveCursorError;
      }
    }

    const { data: localTasks, error: taskError } = await admin.from("tasks")
      .select("*").eq("user_id", userId);
    if (taskError) throw taskError;
    const { data: links, error: linksError } = await admin.from("task_external_links")
      .select("*").eq("user_id", userId).eq("provider", "microsoft");
    if (linksError) throw linksError;

    const taskById = new Map<string, AnyRow>((localTasks ?? []).map((task: AnyRow) => [String(task.id), task]));
    const linkByTask = new Map<string, AnyRow>((links ?? []).map((link: AnyRow) => [String(link.local_task_id), link]));
    const listByName = new Map<string, AnyRow>(lists.map((list) => [String(list.displayName || "").toLocaleLowerCase(), list]));

    // A task removed in WeiS is removed from its mapped Microsoft list.
    for (const link of links ?? []) {
      if (taskById.has(String(link.local_task_id))) continue;
      await graph(accessToken, GRAPH + "/me/todo/lists/" + encodeURIComponent(link.external_list_id) + "/tasks/" + encodeURIComponent(link.external_task_id), "DELETE");
      await admin.from("task_external_links").delete().eq("id", link.id);
      removed += 1;
    }

    for (const task of localTasks ?? []) {
      const link = linkByTask.get(String(task.id));
      if (!link) {
        const desiredName = String(task.project || "WeiS").trim() || "WeiS";
        let targetList = listByName.get(desiredName.toLocaleLowerCase());
        if (!targetList) {
          const createdList = await graph(accessToken, GRAPH + "/me/todo/lists", "POST", { displayName: desiredName.slice(0, 64) }) as AnyRow;
          if (!createdList?.id) throw new Error("无法创建 Microsoft To Do 任务列表：" + desiredName);
          targetList = createdList;
          lists.push(createdList);
          listById.set(createdList.id, createdList);
          listByName.set(String(createdList.displayName).toLocaleLowerCase(), createdList);
        }
        const resolvedList = targetList as AnyRow;
        if (!resolvedList.id) throw new Error("无法定位 Microsoft To Do 任务列表：" + desiredName);
        const created = await graph(accessToken, GRAPH + "/me/todo/lists/" + encodeURIComponent(resolvedList.id) + "/tasks", "POST", toRemote(task));
        const { error: linkError } = await admin.from("task_external_links").insert({
          user_id: userId,
          provider: "microsoft",
          local_task_id: task.id,
          external_list_id: resolvedList.id,
          external_task_id: created.id,
          last_synced_local_updated_at: task.updated_at,
          last_synced_remote_updated_at: created.lastModifiedDateTime || new Date().toISOString()
        });
        if (linkError) throw linkError;
        exported += 1;
        continue;
      }

      const localTime = new Date(task.updated_at || task.created_at).getTime();
      const snapshot = new Date(link.last_synced_local_updated_at || link.updated_at).getTime();
      if (Number.isFinite(localTime) && localTime > snapshot + 1000) {
        const remote = await graph(accessToken,
          GRAPH + "/me/todo/lists/" + encodeURIComponent(link.external_list_id) + "/tasks/" + encodeURIComponent(link.external_task_id),
          "PATCH", toRemote(task));
        await admin.from("task_external_links").update({
          last_synced_local_updated_at: task.updated_at,
          last_synced_remote_updated_at: remote?.lastModifiedDateTime || new Date().toISOString(),
          sync_status: "synced"
        }).eq("id", link.id);
        exported += 1;
      }
    }

    const completedAt = new Date().toISOString();
    const { error: integrationError } = await admin.from("task_integrations").update({
      last_sync_at: completedAt,
      last_error: null
    }).eq("id", integration.id);
    if (integrationError) throw integrationError;

    return { imported, updated, exported, removed, syncedAt: completedAt, lists: lists.length };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown sync error";
    await admin.from("task_integrations").update({ last_error: message }).eq("user_id", userId).eq("provider", "microsoft");
    throw error;
  } finally {
    if (lockAcquired && lockToken && integrationId) {
      await admin.from("task_integrations").update({ sync_lock_token: null, sync_lock_until: null })
        .eq("id", integrationId).eq("sync_lock_token", lockToken);
    }
  }
}
