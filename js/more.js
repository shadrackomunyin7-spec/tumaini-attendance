// 12 extra features. Save as js/more.js and load it BEFORE menu.js
import { supabase } from './supabase.js'

const $ = (id) => document.getElementById(id)
const TZ = 'Africa/Nairobi'
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date())
const make = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstChild }

// 1. live clock  2. bigger text
const bar = make('<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:12px"><span></span><button class="secondary small" style="margin:0">Bigger text</button></div>')
$('mainWrap').querySelector('h1').after(bar)
const tick = () => { bar.firstChild.textContent = new Date().toLocaleString('en-KE', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) }
tick()
setInterval(tick, 15000)
let big = false
try { big = localStorage.getItem('big') === '1' } catch (_e) { /* not saved */ }
const size = () => { document.documentElement.style.fontSize = big ? '118%' : '' }
size()
bar.lastChild.addEventListener('click', () => { big = !big; size(); try { localStorage.setItem('big', big ? '1' : '0') } catch (_e) { /* ignore */ } })

// 3. show the PIN while typing it
const show = make('<button class="secondary small">Show PIN</button>')
$('loginSecret').after(show)
show.addEventListener('click', () => {
  const hidden = $('loginSecret').type === 'password'
  $('loginSecret').type = hidden ? 'text' : 'password'
  show.textContent = hidden ? 'Hide PIN' : 'Show PIN'
})

// 4. next lesson  5. my month  6. change my PIN
$('logoutBtn').before(
  make('<div class="card"><h2>Welcome: my day</h2><p id="moNext" class="msg"></p><p id="moMonth" class="msg"></p></div>'),
  make('<div class="card"><h2>Welcome: change my PIN</h2><input id="moPin" type="password" inputmode="numeric" maxlength="6" placeholder="New 6-digit PIN"><button id="moSave">Change PIN</button><p id="moMsg" class="msg"></p></div>'))

async function myDay() {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return
  const now = new Date()
  const time = now.toLocaleTimeString('en-GB', { timeZone: TZ })
  const weekday = new Date(today() + 'T12:00:00+03:00').getUTCDay()
  const [lesson, gate] = await Promise.all([
    supabase.from('timetable_slots').select('start_time, subjects(name), classes(name), rooms(name)')
      .eq('teacher_id', user.id).eq('day_of_week', weekday).gt('start_time', time).order('start_time').limit(1),
    supabase.from('gate_records').select('recorded_at').eq('teacher_id', user.id).eq('kind', 'in')
      .in('status', ['ok', 'approved']).gte('recorded_at', today().slice(0, 8) + '01T00:00:00+03:00')
  ])
  const n = lesson.data?.[0]
  $('moNext').textContent = n ? `Next lesson: ${n.start_time.slice(0, 5)} ${n.subjects?.name}, ${n.classes?.name}, ${n.rooms?.name}` : 'No more lessons today.'
  const days = new Set((gate.data || []).map((g) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(g.recorded_at))))
  $('moMonth').textContent = `Days checked in this month: ${days.size}`
}
new MutationObserver(myDay).observe($('welcome'), { childList: true })

$('moSave').addEventListener('click', async () => {
  const pin = $('moPin').value
  if (!/^\d{6}$/.test(pin) || /^(\d)\1{5}$/.test(pin) || ['123456', '654321', '012345', '123123', '121212'].includes(pin)) {
    $('moMsg').textContent = 'Choose 6 digits that are hard to guess.'
    return
  }
  const { error } = await supabase.auth.updateUser({ password: pin })
  $('moMsg').textContent = error ? error.message : 'PIN changed.'
  if (!error) $('moPin').value = ''
})

// 7. search staff  8. call  9. WhatsApp
const staff = make('<div class="card"><h2>Manage teachers: find and contact</h2><input id="moFind" placeholder="Type a name"><ul id="moStaff"></ul></div>')
$('dashView').append(staff)
let people = []
function listStaff() {
  const q = $('moFind').value.toLowerCase()
  $('moStaff').replaceChildren(...people.filter((p) => p.full_name.toLowerCase().includes(q)).map((p) => {
    const li = make('<li></li>')
    li.textContent = p.full_name + ' '
    if (p.phone) {
      const digits = p.phone.replace(/\D/g, '')
      for (const [text, href] of [['Call', 'tel:' + digits], ['WhatsApp', 'https://wa.me/254' + digits.slice(-9)]]) {
        const a = make('<a target="_blank" rel="noopener" style="margin-right:12px;color:var(--brand)"></a>')
        a.href = href
        a.textContent = text
        li.append(a)
      }
    }
    return li
  }))
}
$('moFind').addEventListener('input', listStaff)
new MutationObserver(async () => {
  const { data } = await supabase.from('profiles').select('full_name, phone').eq('role', 'teacher').eq('active', true).order('full_name')
  people = data || []
  listStaff()
}).observe($('updated'), { childList: true })

// 10. print the screen
const print = make('<button class="secondary">Print this screen</button>')
$('dashView').append(print)
print.addEventListener('click', () => window.print())

// 11. back to top
const top = make('<button aria-label="Back to top" style="position:fixed;right:12px;bottom:12px;width:auto;padding:10px 16px">↑</button>')
document.body.append(top)
top.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }))

// 12. sign management out after 30 minutes without use (protects shared computers)
let last = Date.now()
for (const type of ['click', 'keydown', 'touchstart', 'scroll']) window.addEventListener(type, () => { last = Date.now() }, { passive: true })
setInterval(() => {
  if (!$('dashView').classList.contains('hidden') && Date.now() - last > 30 * 60000) $('dashLogoutBtn').click()
}, 60000)