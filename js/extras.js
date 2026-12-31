// Cover, record of work, daily summary, offline warning, backup. Save as js/extras.js
import { supabase } from './supabase.js'

const $ = (id) => document.getElementById(id)
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi' }).format(new Date())
const START = '08:00' // change to the time teachers must be in
const item = (list, text) => list.appendChild(Object.assign(document.createElement('li'), { textContent: text }))
const names = (rows) => rows.map((r) => r.full_name).join(', ') || 'none'

document.body.insertAdjacentHTML('afterbegin', '<p id="offline" class="hidden" style="background:#b3261e;color:#fff;margin:0;padding:10px;text-align:center">No internet. Nothing is being saved. Reconnect and try again.</p>')
const net = () => $('offline').classList.toggle('hidden', navigator.onLine)
window.addEventListener('online', net)
window.addEventListener('offline', net)
net()

$('logoutBtn').insertAdjacentHTML('beforebegin', `
  <div class="card"><h2>My cover lessons</h2><ul id="cvMine"></ul></div>
  <div class="card"><h2>Record of work</h2>
    <label>Class</label><input id="wkClass"><label>Subject</label><input id="wkSubject">
    <label>Topic covered</label><input id="wkTopic">
    <button id="wkSave">Save</button><p id="wkMsg" class="msg"></p><ul id="wkMine"></ul></div>`)
$('dashView').querySelector('.grid').insertAdjacentHTML('afterend', `
  <div class="card"><h2>Today’s summary</h2><ul id="smList"></ul></div>
  <div class="card"><h2>Lesson cover today</h2><p id="cvMsg" class="msg"></p><ul id="cvList"></ul></div>
  <div class="card"><h2>Record of work from teachers</h2><ul id="wkAll"></ul></div>
  <div class="card"><h2>Data backup</h2><button id="bkBtn">Download backup</button><p id="bkMsg" class="msg"></p></div>`)

async function teacherLoad() {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return
  const [cover, work] = await Promise.all([
    supabase.from('covers').select('details').eq('teacher_id', user.id).eq('day', today()),
    supabase.from('work_log').select('*').eq('teacher_id', user.id).order('id', { ascending: false }).limit(5)
  ])
  for (const [id, res, line, empty] of [['cvMine', cover, (r) => r.details, 'No cover today.'],
    ['wkMine', work, (r) => `${r.done_on} ${r.class_name} ${r.subject}: ${r.topic}`, 'Nothing recorded yet.']]) {
    $(id).textContent = ''
    if (res.error || !res.data.length) item($(id), res.error ? res.error.message : empty)
    else res.data.forEach((r) => item($(id), line(r)))
  }
}

async function managerLoad() {
  const day = today()
  const weekday = new Date(day + 'T12:00:00+03:00').getUTCDay()
  const [t, gate, leave, slots, covers, work] = await Promise.all([
    supabase.from('profiles').select('id, full_name').eq('role', 'teacher').eq('active', true).order('full_name'),
    supabase.from('gate_records').select('teacher_id, recorded_at').eq('kind', 'in').in('status', ['ok', 'approved']).gte('recorded_at', day + 'T00:00:00+03:00'),
    supabase.from('leave_requests').select('teacher_id').eq('status', 'approved').lte('start_date', day).gte('end_date', day),
    supabase.from('timetable_slots').select('id, teacher_id, start_time, end_time, subjects(name), classes(name), rooms(name)').eq('day_of_week', weekday).order('start_time'),
    supabase.from('covers').select('slot_id, teacher_id').eq('day', day),
    supabase.from('work_log').select('*, profiles(full_name)').order('id', { ascending: false }).limit(20)
  ])
  const failed = [t, gate, leave, slots, covers, work].find((r) => r.error)
  $('cvMsg').textContent = failed ? failed.error.message : ''
  if (failed) return
  const away = new Set(leave.data.map((l) => l.teacher_id))
  const late = new Set(gate.data.filter((g) => new Date(g.recorded_at) > new Date(`${day}T${START}:00+03:00`)).map((g) => g.teacher_id))
  const inside = new Set(gate.data.map((g) => g.teacher_id))
  $('smList').textContent = ''
  item($('smList'), 'On leave: ' + names(t.data.filter((p) => away.has(p.id))))
  item($('smList'), 'Not checked in: ' + names(t.data.filter((p) => !away.has(p.id) && !inside.has(p.id))))
  item($('smList'), `Checked in after ${START}: ` + names(t.data.filter((p) => late.has(p.id))))

  $('wkAll').textContent = ''
  work.data.forEach((r) => item($('wkAll'), `${r.done_on} ${r.profiles?.full_name}, ${r.class_name} ${r.subject}: ${r.topic}`))

  $('cvList').textContent = ''
  const need = slots.data.filter((s) => away.has(s.teacher_id))
  if (!need.length) item($('cvList'), 'No lessons need cover.')
  need.forEach((s) => {
    const details = `${s.start_time.slice(0, 5)} ${s.subjects?.name}, ${s.classes?.name}, ${s.rooms?.name}`
    const li = item($('cvList'), `${details} (for ${t.data.find((p) => p.id === s.teacher_id)?.full_name})`)
    const busy = new Set(slots.data.filter((o) => o.start_time < s.end_time && o.end_time > s.start_time).map((o) => o.teacher_id))
    const select = li.appendChild(document.createElement('select'))
    select.style.cssText = 'width:100%;padding:10px'
    select.add(new Option('Choose a free teacher', ''))
    t.data.filter((p) => !busy.has(p.id) && !away.has(p.id)).forEach((p) => select.add(new Option(p.full_name, p.id)))
    select.value = covers.data.find((c) => c.slot_id === s.id)?.teacher_id || ''
    select.addEventListener('change', async () => {
      if (!select.value) return
      const { error } = await supabase.from('covers').upsert({ slot_id: s.id, day, teacher_id: select.value, details }, { onConflict: 'slot_id,day' })
      $('cvMsg').textContent = error ? error.message : 'Cover saved.'
    })
  })
}

$('wkSave').addEventListener('click', async () => {
  const row = { class_name: $('wkClass').value.trim(), subject: $('wkSubject').value.trim(), topic: $('wkTopic').value.trim() }
  if (!row.class_name || !row.subject || !row.topic) { $('wkMsg').textContent = 'Fill in all three boxes.'; return }
  const { error } = await supabase.from('work_log').insert(row)
  $('wkMsg').textContent = error ? error.message : 'Saved.'
  if (!error) { $('wkTopic').value = ''; teacherLoad() }
})

$('bkBtn').addEventListener('click', async () => {
  const backup = {}
  const problems = []
  $('bkMsg').textContent = 'Preparing...'
  for (const table of ['profiles', 'settings', 'subjects', 'classes', 'rooms', 'timetable_slots', 'gate_records', 'lesson_scans', 'leave_requests', 'closures', 'exits', 'presence_checks', 'duty_roster', 'covers', 'work_log', 'exam_results', 'teacher_comments', 'news', 'testimonials']) {
    backup[table] = []
    for (let i = 0; ; i += 1000) {
      const { data, error } = await supabase.from(table).select('*').range(i, i + 999)
      if (error) { problems.push(table); break }
      backup[table].push(...data)
      if (data.length < 1000) break
    }
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([JSON.stringify(backup)], { type: 'application/json' }))
  a.download = `school_backup_${today()}.json`
  a.click()
  $('bkMsg').textContent = problems.length ? 'Downloaded, but missing: ' + problems.join(', ') : 'Downloaded. Keep it somewhere private.'
})
new MutationObserver(managerLoad).observe($('updated'), { childList: true })
new MutationObserver(teacherLoad).observe($('welcome'), { childList: true })