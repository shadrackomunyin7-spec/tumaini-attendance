const SCHOOL = { lat: 0.6038082, lng: 34.2773582 }
const box = document.createElement('div')
box.innerHTML = `
  <button id="jyBtn" style="margin-top:12px;padding:14px 18px;border:0;border-radius:8px;background:#155c3b;color:#fff;font:700 1rem system-ui">Start journey</button>
  <p id="jyMsg" aria-live="assertive" style="font-size:1.2rem;font-weight:700"></p>
  <p><small>Keep this page open with the screen on. Drivers: do not handle the phone while moving.</small></p>`
const anchor = document.querySelector('.go')
if (anchor) anchor.after(box)
else document.querySelector('main').prepend(box)

const button = box.querySelector('#jyBtn')
const message = box.querySelector('#jyMsg')
let watch = null, route = null, steps = [], next = 0, off = 0, busy = false, lastRoute = 0, audio, lock

function say(text) {
  message.textContent = text
  if (!('speechSynthesis' in window)) return
  speechSynthesis.cancel()
  speechSynthesis.speak(new SpeechSynthesisUtterance(text))
}

function alarm() {
  navigator.vibrate?.([500, 200, 500])
  const tone = audio.createOscillator()
  tone.frequency.value = 880
  tone.connect(audio.destination)
  tone.start()
  tone.stop(audio.currentTime + 0.8)
}

// metres, accurate enough over short distances
const xy = (p) => [(p.lng - SCHOOL.lng) * 111320, (p.lat - SCHOOL.lat) * 110540]
const gap = (a, b) => Math.hypot(xy(a)[0] - xy(b)[0], xy(a)[1] - xy(b)[1])
function offRoute(p) {
  const [x, y] = xy(p)
  let best = Infinity
  for (let i = 1; i < route.length; i++) {
    const [ax, ay] = xy(route[i - 1])
    const [bx, by] = xy(route[i])
    const dx = bx - ax, dy = by - ay
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)))
    best = Math.min(best, Math.hypot(x - ax - t * dx, y - ay - t * dy))
  }
  return best
}

async function getRoute(p) {
  lastRoute = Date.now()
  const url = `https://router.project-osrm.org/route/v1/driving/${p.lng},${p.lat};${SCHOOL.lng},${SCHOOL.lat}?overview=full&geometries=geojson&steps=true`
  const data = await (await fetch(url)).json()
  if (data.code !== 'Ok') throw new Error('No route')
  const r = data.routes[0]
  route = r.geometry.coordinates.map(([lng, lat]) => ({ lat, lng }))
  steps = r.legs[0].steps.slice(1).map((s) => ({
    at: { lng: s.maneuver.location[0], lat: s.maneuver.location[1] },
    text: s.maneuver.type === 'arrive' ? 'Arrive at the school' : `${s.maneuver.type} ${s.maneuver.modifier || ''}${s.name ? ' onto ' + s.name : ''}`
  }))
  next = 0
  say(`${(r.distance / 1000).toFixed(1)} kilometres to the school. Follow the road.`)
}

function stop(text) {
  navigator.geolocation.clearWatch(watch)
  watch = null
  route = null
  lock?.release()
  button.textContent = 'Start journey'
  say(text)
}

async function moved({ coords }) {
  const here = { lat: coords.latitude, lng: coords.longitude }
  if (busy || watch === null || coords.accuracy > 100) return
  if (gap(here, SCHOOL) < 60) return stop('You have arrived. Welcome to Onyunyur Tumaini Academy.')
  busy = true
  try {
    if (!route) await getRoute(here)
    off = offRoute(here) > Math.max(80, coords.accuracy) ? off + 1 : 0
    if (off >= 2) {
      alarm()
      say('Warning. You have left the route.')
      if (Date.now() - lastRoute > 30000) await getRoute(here)
    } else if (steps[next]) {
      const metres = gap(here, steps[next].at)
      const text = `In ${Math.round(metres / 10) * 10} metres: ${steps[next].text}`
      message.textContent = text
      if (metres < 100 && !steps[next].said) { steps[next].said = true; say(text) }
      if (metres < 25) next++
    }
  } catch (_err) {
    message.textContent = 'Could not get directions. Check your internet, or use the Google Maps button.'
  }
  busy = false
}

button.addEventListener('click', async () => {
  if (watch !== null) return stop('Journey stopped.')
  if (!navigator.geolocation) return say('This device cannot share its location.')
  audio = audio || new AudioContext()
  audio.resume()
  button.textContent = 'Stop journey'
  say('Finding your location.')
  watch = navigator.geolocation.watchPosition(moved, () => stop('Please allow location and try again.'), { enableHighAccuracy: true })
  try { lock = await navigator.wakeLock?.request('screen') } catch (_e) { /* screen may sleep */ }
})