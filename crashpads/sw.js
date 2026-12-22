/* Alerts only. Nothing is cached here, so the app always loads fresh. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data.json(); } catch (x) {}
  const jobs = [self.registration.showNotification(d.title || 'DFW Crashpads', { body: d.body || '', tag: d.tag, icon: 'icon-192.png', data: { url: d.url || './' } })];
  if (typeof d.badge === 'number' && self.navigator.setAppBadge) jobs.push(self.navigator.setAppBadge(d.badge).catch(() => {}));
  e.waitUntil(Promise.all(jobs));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data.url, self.location.href).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((all) => {
    const app = all.find((c) => new URL(c.url).pathname.startsWith('/crashpads'));
    if (app) { app.postMessage({ open: new URL(url).hash }); return app.focus(); }
    return self.clients.openWindow(url);
  }));
});
