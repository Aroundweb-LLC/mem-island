// The board's service worker: it shows the notifications the board pushes (cloud/notify.mjs)
// and opens the page where one points when it is clicked. It keeps nothing.
self.addEventListener('push', (event) => {
  let message = { title: 'Mem-Island', body: '' };
  try {
    message = { ...message, ...event.data.json() };
  } catch {
    // Not ours, or empty: the bare title.
  }
  event.waitUntil(
    self.registration.showNotification(message.title, {
      body: message.body,
      icon: '/icon-192.png',
      badge: '/badge-96.png',
      tag: message.tag || 'mem-island',
      renotify: true,
      data: { url: message.url || '/' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/', self.location.origin);
  // Only the board's own pages.
  if (url.origin !== self.location.origin) return;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const open = windows.find((w) => new URL(w.url).origin === url.origin);
      if (open) {
        await open.focus();
        return open.navigate(url.href);
      }
      return self.clients.openWindow(url.href);
    })(),
  );
});
