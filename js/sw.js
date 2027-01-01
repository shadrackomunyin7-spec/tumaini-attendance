// Shows reminders, even when the site is closed. Keep in the MAIN folder.
self.addEventListener('push', (event) => {
  const data = event.data ? event.data.json() : {}
  event.waitUntil(self.registration.showNotification(data.title || 'Lesson reminder', { body: data.body || '' }))
})
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(clients.openWindow('./'))
})
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || ![location.hostname, 'cdn.jsdelivr.net'].includes(url.hostname)) return
  event.respondWith(fetch(event.request).then((response) => {
    const copy = response.clone()
    caches.open('app').then((cache) => cache.put(event.request, copy))
    return response
  }).catch(() => caches.match(event.request, { ignoreSearch: true })))
})