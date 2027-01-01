import { supabase } from './supabase.js'

const $ = (id) => document.getElementById(id)
const read = () => JSON.parse(localStorage.getItem('queue') || '[]')
const write = (q) => localStorage.setItem('queue', JSON.stringify(q))
const say = (t) => speechSynthesis?.speak(new SpeechSynthesisUtterance(t))
navigator.serviceWorker?.register('./sw.js')

$('mainWrap').querySelector('h1').insertAdjacentHTML('afterend', `
  <div id="ofCard" class="card hidden"><h2>Offline check in and out</h2>
    <button data-kind="in">Check in offline</button><button data-kind="out">Check out offline</button>
    <p id="ofMsg" class="msg"></p></div>`)
$('dashView').querySelector('.grid').insertAdjacentHTML('afterend', '<div class="card"><h2>Alerts</h2><ul id="alList"></ul></div>')

async function photo() {
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } })
  const video = Object.assign(document.createElement('video'), { muted: true, playsInline: true, srcObject: stream, className: 'cam' })
  $('ofMsg').after(video)
  await video.play()
  await new Promise((r) => setTimeout(r, 1200))
  const canvas = Object.assign(document.createElement('canvas'), { width: 320, height: 320 * video.videoHeight / video.videoWidth })
  canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height)
  stream.getTracks().forEach((t) => t.stop())
  video.remove()
  return canvas.toDataURL('image/jpeg', 0.5)
}

for (const button of $('ofCard').querySelectorAll('button')) {
  button.addEventListener('click', async () => {
    const user = localStorage.getItem('lastUser')
    if (!user) { $('ofMsg').textContent = 'Sign in once with internet first.'; return }
    button.disabled = true
    try {
      const image = await photo()
      const { coords } = await new Promise((ok, no) => navigator.geolocation.getCurrentPosition(ok, no, { enableHighAccuracy: true, timeout: 40000 }))
      write([...read(), { user, kind: button.dataset.kind, image, lat: coords.latitude, lng: coords.longitude, at: new Date().toISOString() }])
      $('ofMsg').textContent = 'Saved on this phone. It will send when internet returns and you are signed in.'
      say('Saved offline.')
    } catch (_e) {
      $('ofMsg').textContent = 'Not saved. Allow the camera and location, then try again.'
    }
    button.disabled = false
  })
}

let busy = false
async function sync() {
  $('ofCard').classList.toggle('hidden', navigator.onLine)
  if (!navigator.onLine || busy) return
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) return
  busy = true
  const id = session.user.id
  localStorage.setItem('lastUser', id)
  for (const r of read().filter((x) => x.user === id)) {
    const path = `${id}/${Date.parse(r.at)}-offline-${r.kind}.jpg`
    const up = await supabase.storage.from('selfies').upload(path, await (await fetch(r.image)).blob(), { contentType: 'image/jpeg' })
    if (up.error && !/exist|duplicate/i.test(up.error.message)) break
    const { error } = await supabase.rpc('record_offline', { p_kind: r.kind, p_lat: r.lat, p_lng: r.lng, p_selfie: path, p_at: r.at })
    if (error && !/too old/.test(error.message)) break
    write(read().filter((x) => x.at !== r.at))
  }
  busy = false
}

async function device() {
  let d = localStorage.getItem('device')
  if (!d) { d = crypto.randomUUID(); localStorage.setItem('device', d) }
  const { data } = await supabase.rpc('register_device', { p_device: d })
  if (data) say('Please note. This phone has been used by another account. The Director has been informed.')
}
new MutationObserver(() => { if (/^Checked/.test($('actionMsg').textContent)) device() }).observe($('actionMsg'), { childList: true })
new MutationObserver(async () => {
  const { data } = await supabase.from('alerts').select('body, created_at').order('id', { ascending: false }).limit(10)
  $('alList').replaceChildren(...(data || []).map((a) => Object.assign(document.createElement('li'), { textContent: `${new Date(a.created_at).toLocaleString('en-KE')}: ${a.body}` })))
}).observe($('updated'), { childList: true })
window.addEventListener('online', sync)
window.addEventListener('offline', sync)
setInterval(sync, 30000)
sync()