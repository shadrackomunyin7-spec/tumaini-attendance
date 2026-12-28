// Timetable upload and lesson attendance. Save as js/lessons.js
import { supabase } from './supabase.js'

const $ = (id) => document.getElementById(id)
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi' }).format(new Date())
const HEAD = 'Teacher phone,Subject,Class,Classroom,Day,Start,End'

$('dashView').querySelector('.grid').insertAdjacentHTML('afterend', `
  <div class="card"><h2>Lesson attendance</h2>
    <label for="lesDate">Date</label><input id="lesDate" type="date">
    <p id="lesSummary" class="msg"></p><ul id="lesList"></ul></div>`)

$('ttForm').insertAdjacentHTML('beforeend', `
  <label for="ttFile">Or upload the whole timetable (CSV)</label>
  <input id="ttFile" type="file" accept=".csv">
  <button id="ttBlank" class="secondary">Download blank timetable</button>
  <button id="ttUpload">Upload timetable</button>
  <p id="ttUpMsg" class="msg" style="white-space:pre-line" aria-live="polite"></p>`)

async function loadLessons() {
  const date = $('lesDate').value
  if (!date) return
  const weekday = new Date(date + 'T12:00:00+03:00').getUTCDay()
  const [slots, scans, settings] = await Promise.all([
    supabase.from('timetable_slots')
      .select('id, teacher_id, start_time, end_time, profiles(full_name), subjects(name), classes(name)')
      .eq('day_of_week', weekday).lte('effective_from', date).order('start_time'),
    supabase.from('lesson_scans').select('slot_id, status').eq('kind', 'in')
      .gte('scanned_at', date + 'T00:00:00+03:00').lte('scanned_at', date + 'T23:59:59+03:00'),
    supabase.from('settings').select('grace_minutes').eq('id', 1).single()
  ])
  const { data: off } = await supabase.from('closures').select('name')
    .lte('start_date', date).gte('end_date', date).limit(1)
  const { data: leave } = await supabase.from('leave_requests').select('teacher_id')
    .eq('status', 'approved').lte('start_date', date).gte('end_date', date)
  const list = $('lesList')
  list.textContent = ''
  const failed = slots.error || scans.error || settings.error
  if (failed) { $('lesSummary').textContent = 'Could not load lessons: ' + failed.message; return }

  if (off?.length) { $('lesSummary').textContent = 'School closed: ' + off[0].name; return }

  const count = {}
  slots.data.forEach((s) => {
    const mine = scans.data.filter((x) => x.slot_id === s.id)
    const start = new Date(date + 'T' + s.start_time + '+03:00').getTime()
    const late = start + settings.data.grace_minutes * 60000
    let state = ['Missed', 'warn']
    if (mine.some((x) => x.status === 'ok' || x.status === 'approved')) state = ['Attended', 'ok']
    else if (mine.some((x) => x.status === 'flagged')) state = ['Needs review', 'warn']
    else if (Date.now() < start) state = ['Coming', 'off']
    else if (Date.now() < late) state = ['Due now', 'off']
    else if (Date.now() < new Date(date + 'T' + s.end_time + '+03:00').getTime()) state = ['Not in yet', 'warn']
    if (state[0] !== 'Attended' && leave?.some((l) => l.teacher_id === s.teacher_id)) state = ['Excused', 'off']
    count[state[0]] = (count[state[0]] || 0) + 1

    const li = document.createElement('li')
    li.className = 'line'
    const text = document.createElement('span')
    const badge = document.createElement('span')
    text.textContent = `${s.start_time.slice(0, 5)} ${s.subjects?.name}, ${s.classes?.name}, ${s.profiles?.full_name}`
    badge.textContent = state[0]
    badge.className = 'badge ' + state[1]
    li.append(text, badge)
    list.append(li)
  })
  $('lesSummary').textContent = slots.data.length
    ? Object.entries(count).map(([k, v]) => `${k}: ${v}`).join(', ')
    : 'No lessons in the timetable for this day.'
}

async function upload() {
  const say = (t) => { $('ttUpMsg').textContent = t }
  const file = $('ttFile').files[0]
  if (!file) return say('Choose your CSV file first.')
  const rows = (await file.text()).split(/\r?\n/).slice(1)
    .map((line) => line.split(/[,;]/).map((v) => v.replace(/["=]/g, '').trim()))
    .filter((r) => r.some(Boolean))
  if (!rows.length) return say('The file has no lessons.')
  $('ttUpload').disabled = true
  try {
    const get = async (query) => {
      const { data, error } = await query
      if (error) throw new Error(error.message)
      return data
    }
    const teachers = await get(supabase.from('profiles').select('id, phone').eq('role', 'teacher').eq('active', true))
    const rooms = await get(supabase.from('rooms').select('id, name'))
    const old = await get(supabase.from('timetable_slots').select('teacher_id, class_id, room_id, day_of_week, start_time, end_time'))
    const classes = await get(supabase.from('classes').select('id, name'))
    const last9 = (p) => String(p || '').replace(/\D/g, '').slice(-9)
    const time = (t) => /^([01]?\d|2[0-3]):[0-5]\d(:00)?$/.test(t) ? t.slice(0, t.indexOf(':') + 3).padStart(5, '0') : null

    const problems = []
    const lessons = []
    rows.forEach(([phone, subject, klass, room, dayName, from, to], i) => {
      const t = teachers.find((x) => last9(x.phone) === last9(phone))
      const r = rooms.find((x) => x.name.toLowerCase() === String(room).toLowerCase())
      const d = ['mon', 'tue', 'wed', 'thu', 'fri'].indexOf(String(dayName).slice(0, 3).toLowerCase()) + 1
      const start = time(from || '')
      const end = time(to || '')
      const bad = !t ? 'unknown teacher phone' : !r ? 'unknown classroom' : !d ? 'bad day'
        : !subject || !klass ? 'missing subject or class' : !start || !end || end <= start ? 'bad time (use 24 hour, like 14:00)' : ''
      if (bad) problems.push(`Row ${i + 2}: ${bad}`)
      else lessons.push({ row: i + 2, teacher_id: t.id, room_id: r.id, subject, klass, day_of_week: d, start_time: start, end_time: end })
    })

    const classKey = (id) => classes.find((c) => c.id === id)?.name.toLowerCase()
    const taken = old.map((o) => ({ ...o, klass: classKey(o.class_id) }))
    lessons.forEach((a) => {
      const clash = taken.some((b) => a.day_of_week === b.day_of_week
        && a.start_time < b.end_time.slice(0, 5) && a.end_time > b.start_time.slice(0, 5)
        && (a.teacher_id === b.teacher_id || a.room_id === b.room_id || a.klass.toLowerCase() === b.klass?.toLowerCase()))
      if (clash) problems.push(`Row ${a.row}: clashes with another lesson`)
      taken.push(a)
    })
    if (problems.length) throw new Error('Nothing was uploaded.\n' + problems.slice(0, 10).join('\n'))

    const idFor = async (table, names) => {
      const unique = [...new Set(names)].map((name) => ({ name }))
      const data = await get(supabase.from(table).upsert(unique, { onConflict: 'name' }).select('id, name'))
      return Object.fromEntries(data.map((x) => [x.name, x.id]))
    }
    const subjectIds = await idFor('subjects', lessons.map((l) => l.subject))
    const classIds = await idFor('classes', lessons.map((l) => l.klass))
    await get(supabase.from('timetable_slots').insert(lessons.map(({ row, subject, klass, ...l }) =>
      ({ ...l, subject_id: subjectIds[subject], class_id: classIds[klass] }))))
    say(lessons.length + ' lessons uploaded. Tap Back to see the dashboard.')
    $('ttFile').value = ''
    loadLessons()
  } catch (err) {
    say(err.message)
  } finally {
    $('ttUpload').disabled = false
  }
}

$('lesDate').value = today()
$('lesDate').addEventListener('change', loadLessons)
$('ttUpload').addEventListener('click', upload)
$('ttBlank').addEventListener('click', () => {
  const a = document.createElement('a')
  a.href = 'data:text/csv;charset=utf-8,' + encodeURIComponent(HEAD + '\r\n')
  a.download = 'timetable.csv'
  a.click()
})
new MutationObserver(loadLessons).observe($('updated'), { childList: true })