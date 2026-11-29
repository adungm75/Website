// Service worker for Web Push to teachers (US-37, section 8.13). It only shows the push and
// opens the monitor page on a tap; it caches nothing.

/** A path of this site only: anything else (another origin, `/\evil`) becomes `/`. */
function sameSitePath(value) {
  try {
    const url = new URL(typeof value === 'string' ? value : '/', self.location.origin);
    return url.origin === self.location.origin ? url.pathname + url.search : '/';
  } catch {
    return '/';
  }
}

self.addEventListener('push', (event) => {
  let message = { title: 'Thi trắc nghiệm', body: '', url: '/', tag: '' };
  try {
    message = { ...message, ...event.data.json() };
  } catch {
    // A push without a readable body still says something.
  }
  const url = sameSitePath(message.url);
  event.waitUntil(
    self.registration.showNotification(message.title, {
      body: message.body,
      icon: '/favicon.svg',
      // One per attempt: the alert of one learner does not replace another's.
      tag: message.tag || url,
      renotify: true,
      data: { url },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = sameSitePath(event.notification.data && event.notification.data.url);
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      for (const client of windows) {
        const open = new URL(client.url);
        if (open.pathname + open.search === url && 'focus' in client) return client.focus();
      }
      return self.clients.openWindow(url);
    }),
  );
});
