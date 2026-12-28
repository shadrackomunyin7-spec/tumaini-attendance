// Playground duty roster. Save as js/duty.js
import { supabase } from './supabase.js'

const $ = (id) => document.getElementById(id)
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi' }).format(new Date())
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']
const at = (time) => new Date(today() + 'T' + time + '+03:00').getTime()

$('dashView').querySelector('.grid').insertAdjacentHTML('afterend', `
  <div class="card"><h2>Playground duty</h2><ul id="duList"></ul><p id="duMsg" class="msg"></p>
    <div id="duForm" class="hidden">
      <label for="duWho">Teacher</label><select id="duWho" style="width:100%;padding:12px"></select>
      <label for="duDay">Day</label><select id="duDay" style="width:100%;padding:12px">${DAYS.map((d, i) => `<option value="${i + 1}">${d}</option>`).join('')}</select>
      <label for="duStart">Starts</label><input id="duStart" type="time">
      <label for="duEnd">Ends</label><input id="duEnd" type="time">
      <button id="duAdd">Add duty</button>
    </div></div>`)
$('logoutBtn').insertAdjacentHTML('beforebegin', '<div class="card"><h2>My playground duty</h2><ul id="duMine"></ul></div>')

function row(list, text) {
  const li = list.appendChild(document.createElement('li'))
  li.textContent = text + ' '
  return li
}

async function load(manager) {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return
  let query = supabase.from('duty_roster').select('*, profiles(full_name)').order('day_of_week').order('start_time')
  if (!manager) query = query.eq('teacher_id', user.id)
  const { data, error } = await query
  const list = $(manager ? 'duList' : 'duMine')
  list.textContent = error ? 'Not set up yet: ' + error.message : data.length ? '' : 'No duty set.'
  if (error) return

  if (!manager) {
    data.forEach((d) => row(list, `${DAYS[d.day_of_week - 1]} ${d.start_time.slice(0, 5)} to ${d.end_time.slice(0, 5)}. Scan the Playground code when you arrive.`))
    return
  }
  const [me, scans, off, teachers] = await Promise.all([
    supabase.from('profiles').select('role').eq('id', user.id).single(),
    supabase.from('lesson_scans').select('teacher_id, scanned_at, status, flag_reason, rooms(name)').eq('kind', 'in').gte('scanned_at', today() + 'T00:00:00+03:00'),
    supabase.from('closures').select('name').lte('start_date', today()).gte('end_date', today()),
    supabase.from('profiles').select('id, full_name').eq('role', 'teacher').eq('active', true).order('full_name')
  ])
  const director = me.data?.role === 'director'
  const weekday = new Date(today() + 'T12:00:00+03:00').getUTCDay()
  data.forEach((d) => {
    let state = ''
    if (d.day_of_week === weekday && !off.data?.length) {
      const came = (scans.data || []).some((s) => s.teacher_id === d.teacher_id && /playground/i.test(s.rooms?.name)
        && s.status !== 'rejected' && (!s.flag_reason || s.status === 'approved' || s.flag_reason === 'No lesson scheduled here now')
        && new Date(s.scanned_at) >= at(d.start_time) - 600000 && new Date(s.scanned_at) <= at(d.end_time))
      state = came ? ' - ON DUTY (scanned)' : Date.now() < at(d.start_time) ? ' - later today'
        : Date.now() < at(d.end_time) ? ' - NOT THERE YET' : ' - MISSED'
    }
    const li = row(list, `${DAYS[d.day_of_week - 1]} ${d.start_time.slice(0, 5)} to ${d.end_time.slice(0, 5)}: ${d.profiles?.full_name}${state}`)
    if (director) {
      const b = li.appendChild(document.createElement('button'))
      b.textContent = 'Remove'
      b.className = 'small secondary'
      b.addEventListener('click', async () => { await supabase.from('duty_roster').delete().eq('id', d.id); load(true) })
    }
  })
  $('duForm').classList.toggle('hidden', !director)
  const chosen = $('duWho').value
  $('duWho').replaceChildren(...(teachers.data || []).map((t) => new Option(t.full_name, t.id)))
  if (chosen) $('duWho').value = chosen
}

$('duAdd').addEventListener('click', async () => {
  const start_time = $('duStart').value
  const end_time = $('duEnd').value
  if (!start_time || end_time <= start_time) { $('duMsg').textContent = 'Enter a start and a later end time.'; return }
  const { error } = await supabase.from('duty_roster').insert({ teacher_id: $('duWho').value, day_of_week: Number($('duDay').value), start_time, end_time })
  $('duMsg').textContent = error ? error.message : 'Duty added.'
  load(true)
})
new MutationObserver(() => load(true)).observe($('updated'), { childList: true })
new MutationObserver(() => load(false)).observe($('welcome'), { childList: true })