const scope = self.registration.scope;
const cachePrefix = "sintonia:" + new URL(scope).pathname + ":";
const currentCache = cachePrefix + "__BUILD_ID__";
const files = [
  "./index.html", "./config.js", "./app.js?v=__BUILD_ID__", "./styles.css", "./manifest.webmanifest",
  "./icons/icon-192.png", "./icons/icon-512.png", "./fonts/dm-sans.woff2", "./fonts/fraunces.woff2",
];
const assetUrls = new Set(files.map((file) => new URL(file, scope).href));

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(currentCache).then((cache) =>
    cache.addAll(files.map((file) => new Request(new URL(file, scope), { cache: "reload" })))));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((names) => Promise.all(names
    .filter((name) => name.startsWith(cachePrefix) && name !== currentCache)
    .map((name) => caches.delete(name)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || !request.url.startsWith(scope)) return;
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(() => caches.open(currentCache)
      .then((cache) => cache.match(new URL("./index.html", scope))).then((cached) => cached ?? Response.error())));
  } else if (assetUrls.has(request.url)) {
    event.respondWith(caches.open(currentCache).then((cache) => cache.match(request))
      .then((cached) => cached ?? fetch(request)));
  }
});

self.addEventListener("push", (event) => {
  let payload = {};
  try { payload = event.data?.json() ?? {}; } catch {}
  const tab = payload.tab === "today" ? "today" : "duo";
  const summary = payload.summary === true;
  event.waitUntil(self.registration.showNotification("Sintonia", {
    body: typeof payload.body === "string" ? payload.body : "Tem uma novidade no seu espaço.",
    icon: new URL("./icons/icon-192.png", scope).href,
    tag: typeof payload.id === "string" ? "sintonia-" + payload.id : "sintonia",
    data: { tab, summary },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const tab = event.notification.data?.tab === "today" ? "today" : "duo";
  const summary = event.notification.data?.summary === true;
  const route = new URL("./", scope);
  route.searchParams.set("tab", tab);
  if (summary) route.searchParams.set("from", "summary");
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
    const open = windows.find((client) => client.url.startsWith(scope));
    if (!open) return self.clients.openWindow(route.href);
    open.postMessage({ type: "sintonia-push", tab, summary });
    return open.focus();
  }));
});
