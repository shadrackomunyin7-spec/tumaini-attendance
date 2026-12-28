// Spreadsheet tools: attendance report, teacher list, add many teachers.
// Save as js/sheets.js. It adds its own parts to the dashboard.
import { supabase } from './supabase.js'

const $ = (id) => document.getElementById(id)
const TZ = 'Africa/Nairobi'
const day = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d)
const clock = (iso) => new Date(iso).toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' })
const say = (id, text, bad) => { $(id).textContent = text; $(id).classList.toggle('error', Boolean(bad)) }

// ---------- CSV ----------

function cell(value) {
  let s = String(value ?? '')
  if (/^0\d{9}$/.test(s)) return '="' + s + '"'      // keep the leading 0 in Excel
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s             // stop text running as a formula
  return '"' + s.replace(/"/g, '""') + '"'
}

function download(name, rows) {
  const text = '\uFEFF' + rows.map((r) => r.map(cell).join(',')).join('\r\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

function parseCsv(text) {
  const clean = text.replace(/^\uFEFF/, '').replace(/="(\d+)"/g, '$1')
  const sep = clean.split('\n')[0].includes(';') ? ';' : ','
  const rows = [[]]
  let value = ''
  let quoted = false
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i]
    if (quoted) {
      if (c === '"' && clean[i + 1] === '"') { value += '"'; i++ }
      else if (c === '"') quoted = false
      else value += c
    } else if (c === '"') quoted = true
    else if (c === sep || c === '\n') {
      rows[rows.length - 1].push(value.trim())
      value = ''
      if (c === '\n') rows.push([])
    } else value += c
  }
  rows[rows.length - 1].push(value.trim())
  return rows.filter((r) => r.some(Boolean))
}

// ---------- reports ----------

// Supabase returns at most 1000 rows at a time, so read in pages
async function readAll(makeQuery) {
  const all = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await makeQuery().range(from, from + 999)
    if (error) throw new Error(error.message)
    all.push(...data)
    if (data.length < 1000) return all
  }
}

const getTeachers = () => readAll(() => supabase.from('profiles')
  .select('id, full_name, phone, has_smartphone, active').eq('role', 'teacher').order('full_name').order('id'))

async function attendanceReport() {
  const from = $('repFrom').value
  const to = $('repTo').value
  if (!from || !to || from > to) return say('repMsg', 'Choose a start date and an end date.', true)
  say('repMsg', 'Preparing the report...')
  try {
    const teachers = await getTeachers()
    const records = await readAll(() => supabase.from('gate_records')
      .select('teacher_id, kind, recorded_at, status')
      .gte('recorded_at', from + 'T00:00:00+03:00')
      .lte('recorded_at', to + 'T23:59:59.999+03:00')
      .order('recorded_at').order('id'))

    const { data: off } = await supabase.from('closures').select('start_date, end_date')
    const closed = (date) => (off || []).some((c) => date >= c.start_date && date <= c.end_date)

    const { data: leave } = await supabase.from('leave_requests')
      .select('teacher_id, start_date, end_date').eq('status', 'approved')
    const away = (id, date) => (leave || []).some((l) => l.teacher_id === id && date >= l.start_date && date <= l.end_date)

    const byKey = new Map()
    records.forEach((r) => {
      const key = r.teacher_id + day(new Date(r.recorded_at))
      if (!byKey.has(key)) byKey.set(key, [])
      byKey.get(key).push(r)
    })

    const rows = [['Date', 'Teacher', 'Phone', 'First check in', 'Last check out', 'Result', 'Flagged awaiting review']]
    const last = to < day(new Date()) ? to : day(new Date())
    for (let d = new Date(from + 'T12:00:00+03:00'); day(d) <= last; d = new Date(d.getTime() + 86400000)) {
      const weekend = ['Sat', 'Sun'].includes(d.toLocaleDateString('en-US', { timeZone: TZ, weekday: 'short' }))
      teachers.forEach((t) => {
        const recs = byKey.get(t.id + day(d)) || []
        if (!recs.length && (weekend || closed(day(d)) || !t.active)) return
        const valid = recs.filter((r) => r.status === 'ok' || r.status === 'approved')
        const first = valid.find((r) => r.kind === 'in')
        const out = valid.filter((r) => r.kind === 'out').pop()
        const flagged = recs.filter((r) => r.status === 'flagged').length
        const result = first ? 'Present' : flagged ? 'Needs review' : away(t.id, day(d)) ? 'On leave' : 'No check-in'
        rows.push([day(d), t.full_name, t.phone, first ? clock(first.recorded_at) : '',
          out ? clock(out.recorded_at) : '', result, flagged])
      })
    }
    download('attendance_' + from + '_to_' + to + '.csv', rows)
    say('repMsg', 'Report downloaded.')
  } catch (err) {
    say('repMsg', 'Could not make the report: ' + err.message, true)
  }
}

async function teacherList() {
  try {
    const rows = (await getTeachers()).map((t) =>
      [t.full_name, t.phone, t.has_smartphone ? 'yes' : 'no', t.active ? 'Active' : 'Switched off'])
    download('teachers.csv', [['Name', 'Phone', 'Smartphone', 'Account'], ...rows])
    say('repMsg', 'Teacher list downloaded.')
  } catch (err) {
    say('repMsg', 'Could not make the list: ' + err.message, true)
  }
}

// ---------- add many teachers (Director) ----------

function newPin() {
  let pin
  do { pin = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0') }
  while (/^(\d)\1{5}$/.test(pin) || ['123456', '654321', '012345', '123123', '121212'].includes(pin))
  return pin
}

async function addMany() {
  const file = $('bulkFile').files[0]
  if (!file) return say('bulkMsg', 'Choose your CSV file first.', true)
  const [head = [], ...rows] = parseCsv(await file.text())
  const col = (word) => head.findIndex((h) => h.toLowerCase().includes(word))
  const [n, p, k, s] = ['name', 'phone', 'pin', 'smartphone'].map(col)
  if (n < 0 || p < 0) return say('bulkMsg', 'The first row needs the headings Name and Phone.', true)
  if (!window.confirm('Add ' + rows.length + ' teachers?')) return

  $('bulkBtn').disabled = true
  const results = [['Name', 'Phone', 'PIN', 'Result']]
  let added = 0
  for (const [i, row] of rows.entries()) {
    say('bulkMsg', 'Adding ' + (i + 1) + ' of ' + rows.length + '... keep this page open.')
    let phone = (row[p] || '').replace(/\D/g, '')
    if (phone.length === 9) phone = '0' + phone
    const pin = (k >= 0 && row[k]) || newPin()
    const { error } = await supabase.functions.invoke('create-teacher', {
      body: { full_name: row[n], phone, pin, has_smartphone: !(s >= 0 && /^n/i.test(row[s] || '')) }
    })
    let why = error ? error.message : ''
    try { why = (await error.context.json()).error || why } catch (_e) { /* keep message */ }
    if (!error) added++
    results.push([row[n], phone, error ? '' : pin, error ? 'Not added: ' + why : 'Added'])
  }
  $('bulkBtn').disabled = false
  $('bulkFile').value = ''
  download('new_teacher_pins.csv', results)
  say('bulkMsg', added + ' of ' + rows.length + ' added. The downloaded file shows each PIN and any problems. Give PINs in person, then delete the file. Reload the page to see the new teachers.', added < rows.length)
}

// ---------- put the parts on the page ----------

$('dashView').insertAdjacentHTML('beforeend', `
  <div class="card">
    <h2>Spreadsheets</h2>
    <label for="repFrom">From</label><input id="repFrom" type="date">
    <label for="repTo">To</label><input id="repTo" type="date">
    <button id="repBtn">Download attendance report</button>
    <button id="listBtn" class="secondary">Download teacher list</button>
    <p id="repMsg" class="msg" aria-live="polite"></p>
  </div>`)

// inside the "Add a teacher" card, so only the Director sees it
$('addTeacherCard').insertAdjacentHTML('beforeend', `
  <label for="bulkFile">Or add many teachers from a CSV file</label>
  <input id="bulkFile" type="file" accept=".csv">
  <button id="templateBtn" class="secondary">Download blank sheet</button>
  <button id="bulkBtn">Add teachers from file</button>
  <p id="bulkMsg" class="msg" aria-live="polite"></p>`)

$('repTo').value = day(new Date())
$('repFrom').value = day(new Date()).slice(0, 8) + '01'
$('repBtn').addEventListener('click', attendanceReport)
$('listBtn').addEventListener('click', teacherList)
$('templateBtn').addEventListener('click', () => download('teachers_to_add.csv', [['Name', 'Phone', 'PIN', 'Smartphone']]))
$('bulkBtn').addEventListener('click', addMany)
$('dashLogoutBtn').addEventListener('click', () => { say('bulkMsg', ''); say('repMsg', ''); $('bulkFile').value = '' })