// Shows reminders, even when the site is closed. Keep in the MAIN folder.
self.addEventListener('push', (event) => {
  const data = event.data ? event.data.json() : {}
  event.waitUntil(self.registration.showNotification(data.title || 'Lesson reminder', { body: data.body || '' }))
})
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(clients.openWindow('./index.html?staff'))
})