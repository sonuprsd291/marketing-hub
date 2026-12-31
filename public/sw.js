/* Push notifications only. No fetch handler, so pages always come from the server. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let m = {};
  try { m = event.data ? event.data.json() : {}; } catch { /* shown with the defaults below */ }
  event.waitUntil(self.registration.showNotification(m.title || "Marketing Hub", {
    body: m.body || "Open the Hub to see what's new.",
    icon: "/icon-192.png",
    badge: "/icon-badge.png",
    tag: m.tag,
    renotify: Boolean(m.tag),
    data: { url: m.url || "/dashboard" },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/dashboard", self.location.origin);
  const url = target.origin === self.location.origin ? target.href : self.location.origin;
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (open) => {
    // A Hub tab may hold unsaved work, so a new window opens unless one is already on that page.
    const same = open.find((c) => c.url === url);
    return same ? same.focus() : self.clients.openWindow(url);
  }));
});
