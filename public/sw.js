const DB_NAME = "weis-tasks-widget";
const STORE = "session";
const TOKEN_KEY = "access-token";
function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function storeToken(token) {
  const db = await openDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(token, TOKEN_KEY);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}
async function clearToken() {
  const db = await openDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(TOKEN_KEY);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}
async function readToken() {
  const db = await openDb();
  const value = await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const request = tx.objectStore(STORE).get(TOKEN_KEY);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error);
  });
  db.close();
  return value;
}
async function renderWidget(widget) {
  if (!self.widgets || !widget) return;
  const templateResponse = await fetch(widget.definition.msAcTemplate, { cache: "no-store" });
  const template = await templateResponse.text();
  const token = await readToken();
  let data = { title: "WeiS Tasks", summary: "请打开 WeiS 并登录以同步任务。", tasks: [], openUrl: self.registration.scope + "planner/widget" };
  if (token) {
    const response = await fetch(widget.definition.data, { headers: { Authorization: "Bearer " + token }, cache: "no-store" });
    if (response.ok) data = await response.json();
    else if (response.status === 401) data.summary = "登录已过期，请重新打开 WeiS。";
  }
  await self.widgets.updateByTag(widget.definition.tag, { template, data: JSON.stringify(data) });
}
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    await self.clients.claim();
    if (self.widgets) { const widget = await self.widgets.getByTag("weis-tasks-today"); if (widget) await renderWidget(widget); }
  })());
});
self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "WEIS_CLEAR_AUTH_TOKEN") {
    event.waitUntil((async () => {
      await clearToken();
      if (self.widgets) {
        const widget = await self.widgets.getByTag("weis-tasks-today");
        if (widget) await renderWidget(widget);
      }
    })());
    return;
  }
  if (event.data && event.data.type === "WEIS_AUTH_TOKEN" && typeof event.data.token === "string") {
    event.waitUntil((async () => {
      await storeToken(event.data.token);
      if (self.widgets) { const widget = await self.widgets.getByTag("weis-tasks-today"); if (widget) await renderWidget(widget); }
    })());
  }
});
self.addEventListener("widgetinstall", (event) => {
  event.waitUntil((async () => {
    const tag = event.widget.definition.tag;
    try {
      const tags = await self.registration.periodicSync.getTags();
      if (!tags.includes(tag)) {
        await self.registration.periodicSync.register(tag, {
          minInterval: Number(event.widget.definition.update || 900) * 1000
        });
      }
    } catch (error) {
      // Periodic Background Sync is optional and may be unavailable or permission-gated.
    }
    await renderWidget(event.widget);
  })());
});
self.addEventListener("widgetresume", (event) => event.waitUntil(renderWidget(event.widget)));
self.addEventListener("widgetuninstall", (event) => {
  event.waitUntil((async () => { if (event.widget.instances.length === 1 && self.registration.periodicSync) await self.registration.periodicSync.unregister(event.widget.definition.tag); })());
});
self.addEventListener("periodicsync", (event) => {
  event.waitUntil((async () => { if (!self.widgets) return; const widget = await self.widgets.getByTag(event.tag); if (widget) await renderWidget(widget); })());
});
self.addEventListener("widgetclick", (event) => event.waitUntil(self.clients.openWindow("/planner/widget")));
