// "Turn on lesson reminders" button. Save as js/notify.js
import { supabase } from './supabase.js'

const VAPID_PUBLIC_KEY = 'BKrbZp1ZhzcuwbUbTL_8o_wmvXjVnhCYc2U1L-QmR59Z8IRpOz3isthAXrQFVd10lRYofRrPV5oPPErddoDQRdUnIxI4svs2xi64'

const button = document.createElement('button')
button.className = 'secondary'
button.textContent = 'Turn on lesson reminders'
button.style.marginBottom = '16px'
document.getElementById('logoutBtn').before(button)

button.addEventListener('click', async () => {
  try {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      throw new Error('This browser cannot receive reminders. On iPhone, add the site to the Home Screen first.')
    }
    if (await Notification.requestPermission() !== 'granted') throw new Error('Notifications were not allowed.')
    await navigator.serviceWorker.register('./sw.js')
    const reg = await navigator.serviceWorker.ready
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: VAPID_PUBLIC_KEY })
    const { error } = await supabase.rpc('save_push', { p_sub: sub.toJSON() })
    if (error) throw new Error(error.message)
    await reg.showNotification('Reminders are on', { body: 'You will be reminded before each lesson.' })
    button.textContent = 'Lesson reminders are on'
  } catch (err) {
    window.alert(err.message)
  }
})

// on a shared phone, stop reminders when the teacher signs out
for (const id of ['logoutBtn', 'scanLogoutBtn']) {
  document.getElementById(id).addEventListener('click', async () => {
    const reg = await navigator.serviceWorker?.getRegistration()
    const sub = await reg?.pushManager.getSubscription()
    await sub?.unsubscribe()
    button.textContent = 'Turn on lesson reminders'
  })
}
const copy = button.cloneNode(true)
copy.addEventListener('click', () => button.click())
document.getElementById('dashLogoutBtn').before(copy)