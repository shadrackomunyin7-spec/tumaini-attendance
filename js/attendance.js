import { supabase } from './supabase.js'

const $ = (id) => document.getElementById(id)
const fmt = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi' }).format(d)
const clock = (iso) => new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'Africa/Nairobi', hour: '2-digit', minute: '2-digit' })

// ---------- speaking ----------
function speak(text) {
  if (!('speechSynthesis' in window)) return
  speechSynthesis.cancel()
  speechSynthesis.speak(Object.assign(new SpeechSynthesisUtterance(text), { lang: 'en-GB' }))
}
// some phones only allow sound that starts from a tap
for (const id of ['inBtn', 'outBtn', 'scanInBtn', 'scanOutBtn']) $(id).addEventListener('click', () => speak(' '))
for (const id of ['actionMsg', 'scanMsg']) {
  new MutationObserver(() => {
    const text = $(id).textContent
    if (!/^(Checked|Entered|Left)/.test(text)) return
    const action = text.split(/ at |, but/)[0]
    speak(text.includes('flagged') ? action + ', but flagged for review.' : action + ' successfully. Thank you.')
  }).observe($(id), { childList: true })
}

// ---------- present and absent ----------
$('dashView').querySelector('.grid').insertAdjacentHTML('afterend', `
  <div class="card"><h2>Teachers today and previous days</h2>
    <input id="atDate" type="date">
    <p id="atSum" class="msg"></p><ul id="atList"></ul></div>`)

async function load() {
  const date = $('atDate').value
  if (!date) return
  const [teachers, gate, leave, closed] = await Promise.all([
    supabase.from('profiles').select('id, full_name').eq('role', 'teacher').eq('active', true).order('full_name'),
    supabase.from('gate_records').select('teacher_id, kind, recorded_at, status')
      .gte('recorded_at', date + 'T00:00:00+03:00').lte('recorded_at', date + 'T23:59:59+03:00').order('recorded_at'),
    supabase.from('leave_requests').select('teacher_id').eq('status', 'approved').lte('start_date', date).gte('end_date', date),
    supabase.from('closures').select('name').lte('start_date', date).gte('end_date', date)
  ])
  const list = $('atList')
  list.textContent = ''
  const failed = teachers.error || gate.error
  if (failed) { $('atSum').textContent = failed.message; return }

  const count = {}
  teachers.data.forEach((t) => {
    const mine = gate.data.filter((g) => g.teacher_id === t.id)
    const good = mine.filter((g) => g.status === 'ok' || g.status === 'approved')
    const first = good.find((g) => g.kind === 'in')
    const out = good.filter((g) => g.kind === 'out').pop()
    const state = first ? 'Present'
      : mine.some((g) => g.status === 'flagged') ? 'Needs review'
      : leave.data?.some((l) => l.teacher_id === t.id) ? 'On leave' : 'Absent'
    count[state] = (count[state] || 0) + 1
    const li = list.appendChild(document.createElement('li'))
    li.textContent = `${t.full_name}: ${state}${first ? ', in ' + clock(first.recorded_at) : ''}${out ? ', out ' + clock(out.recorded_at) : ''}`
  })
  const note = closed.data?.length ? 'School closed: ' + closed.data[0].name + '. ' : ''
  $('atSum').textContent = note + Object.entries(count).map(([k, v]) => `${k}: ${v}`).join(', ')
}

$('atDate').value = fmt(new Date())
$('atDate').max = fmt(new Date())
$('atDate').addEventListener('change', load)
new MutationObserver(load).observe($('updated'), { childList: true })