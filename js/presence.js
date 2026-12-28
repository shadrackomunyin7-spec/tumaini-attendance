// Presence checks and permission to step out. Save as js/presence.js
import { supabase } from './supabase.js'

const $ = (id) => document.getElementById(id)
const clock = (iso) => iso ? new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'Africa/Nairobi', hour: '2-digit', minute: '2-digit' }) : '-'
const midnight = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi' }).format(new Date()) + 'T00:00:00+03:00'
const where = () => new Promise((ok, no) => navigator.geolocation.getCurrentPosition(ok, () => no(new Error('Turn on location and try again.')), { enableHighAccuracy: true, timeout: 20000 }))

$('appView').querySelector('.card').insertAdjacentHTML('afterend', `
  <div class="card"><h2>Presence and stepping out</h2><ul id="prMine"></ul>
    <label for="prReason">Need to leave the compound? Give a short reason</label><input id="prReason" maxlength="100">
    <button id="prAsk">Ask permission</button><p id="prMsg" class="msg"></p></div>`)
$('dashView').querySelector('.grid').insertAdjacentHTML('afterend', `
  <div class="card"><h2>Who is out, and presence checks today</h2>
    <button id="prNow" class="secondary">Check everyone now</button>
    <p id="prErr" class="msg"></p><ul id="prAll"></ul></div>`)

async function run(promise, msg) {
  const { error } = await promise
  $(msg).textContent = error ? error.message : ''
  refresh()
}

function row(list, text, buttons = []) {
  const li = list.appendChild(document.createElement('li'))
  li.textContent = text + ' '
  for (const [label, action] of buttons) {
    const b = li.appendChild(document.createElement('button'))
    b.textContent = label
    b.className = 'small'
    b.addEventListener('click', async () => { b.disabled = true; await action(); b.disabled = false })
  }
}

// send the phone's location with an answer, a departure or a return
async function withLocation(fn, id, msg) {
  try {
    $(msg).textContent = 'Getting your location...'
    const { coords } = await where()
    await run(supabase.rpc(fn, { p_id: id, p_lat: coords.latitude, p_lng: coords.longitude }), msg)
  } catch (err) { $(msg).textContent = err.message }
}

async function refresh() {
  const teacher = !$('appView').classList.contains('hidden')
  const manager = !$('dashView').classList.contains('hidden')
  if (!teacher && !manager) return
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return
  let checks = supabase.from('presence_checks').select('*, profiles(full_name)').gte('asked_at', midnight()).order('id', { ascending: false })
  let exits = supabase.from('exits').select('*, profiles(full_name)').gte('asked_at', midnight()).order('id', { ascending: false })
  if (teacher) { checks = checks.eq('teacher_id', user.id); exits = exits.eq('teacher_id', user.id) }
  const [c, e, me] = await Promise.all([checks, exits, supabase.from('profiles').select('role').eq('id', user.id).single()])
  const list = $(teacher ? 'prMine' : 'prAll')
  list.textContent = c.error || e.error ? (c.error || e.error).message : ''
  const director = me.data?.role === 'director'

  ;(e.data || []).forEach((x) => {
    const who = teacher ? 'Your request' : x.profiles?.full_name
    const state = x.returned_at ? `left ${clock(x.left_at)}, back ${clock(x.returned_at)}`
      : x.left_at ? `OUT since ${clock(x.left_at)}` : x.status
    const buttons = []
    if (teacher && x.status === 'approved' && !x.returned_at) buttons.push([x.left_at ? 'I am back' : 'I am leaving', () => withLocation('move_exit', x.id, 'prMsg')])
    if (!teacher && director && x.status === 'pending') {
      for (const [label, status] of [['Approve', 'approved'], ['Refuse', 'refused']]) {
        buttons.push([label, () => run(supabase.from('exits').update({ status }).eq('id', x.id), 'prErr')])
      }
    }
    row(list, `${who}: ${x.reason} (${state})`, buttons)
  })

  ;(c.data || []).forEach((x) => {
    const open = !x.answered_at && Date.now() - new Date(x.asked_at) < 15 * 60000
    const result = x.answered_at ? (x.inside ? 'Confirmed at school' : `OUTSIDE school (${Math.round(x.distance_m)} m)`) + ' at ' + clock(x.answered_at)
      : open ? 'waiting' : 'No response'
    const who = teacher ? 'Presence check' : x.profiles?.full_name
    row(list, `${who} ${clock(x.asked_at)}: ${result}`, teacher && open ? [['I am at school', () => withLocation('answer_check', x.id, 'prMsg')]] : [])
  })
}

$('prAsk').addEventListener('click', () => {
  const reason = $('prReason').value.trim()
  if (!reason) { $('prMsg').textContent = 'Type a reason first.'; return }
  $('prReason').value = ''
  run(supabase.from('exits').insert({ reason }), 'prMsg')
})
$('prNow').addEventListener('click', () => run(supabase.rpc('check_now'), 'prErr'))
new MutationObserver(refresh).observe($('welcome'), { childList: true })
new MutationObserver(refresh).observe($('updated'), { childList: true })
setInterval(refresh, 30000)