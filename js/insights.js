// Attendance insights. Save as js/insights.js
import { supabase } from './supabase.js'

const $ = (id) => document.getElementById(id)
const day = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi' }).format(d)
const clock = (iso) => new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'Africa/Nairobi', hour: '2-digit', minute: '2-digit' })
const add = (parent, tag, text) => parent.appendChild(Object.assign(document.createElement(tag), { textContent: text ?? '' }))
let data = null

$('mainWrap').insertAdjacentHTML('beforeend', `
<section id="inView" class="hidden">
  <button id="inBack" class="secondary" style="margin:0 0 16px">Back</button>
  <div class="card">
    <label for="inFrom">From</label><input id="inFrom" type="date">
    <label for="inTo">To</label><input id="inTo" type="date">
    <label for="inWho">Graph for</label><select id="inWho" style="width:100%;padding:12px"></select>
    <p id="inMsg" class="msg"></p>
  </div>
  <div class="card"><h2>Lesson attendance (%)</h2><div id="inGraph"></div></div>
  <div class="card"><h2>Playground duty today</h2><ul id="inPlay"></ul></div>
  <div class="card"><h2>Summary by teacher</h2><ul id="inList"></ul></div>
</section>`)

async function all(query) {
  const rows = []
  for (let i = 0; ; i += 1000) {
    const { data: page, error } = await query().range(i, i + 999)
    if (error) throw new Error(error.message)
    rows.push(...page)
    if (page.length < 1000) return rows
  }
}

async function load() {
  const from = $('inFrom').value
  const to = $('inTo').value
  if (!from || !to || from > to) return
  $('inMsg').textContent = 'Loading...'
  const start = from + 'T00:00:00+03:00'
  const end = to + 'T23:59:59+03:00'
  try {
    const [teachers, slots, scans, gate, closed, leave, comments] = await Promise.all([
      all(() => supabase.from('profiles').select('id, full_name').eq('role', 'teacher').eq('active', true).order('full_name').order('id')),
      all(() => supabase.from('timetable_slots').select('id, teacher_id, day_of_week, end_time, effective_from').order('id')),
      all(() => supabase.from('lesson_scans').select('teacher_id, slot_id, kind, status, scanned_at, rooms(name)').gte('scanned_at', start).lte('scanned_at', end).order('id')),
      all(() => supabase.from('gate_records').select('teacher_id, kind, status, recorded_at').gte('recorded_at', start).lte('recorded_at', end).order('id')),
      all(() => supabase.from('closures').select('start_date, end_date').order('id')),
      all(() => supabase.from('leave_requests').select('teacher_id, start_date, end_date').eq('status', 'approved').order('id')),
      all(() => supabase.from('teacher_comments').select('id, teacher_id, comment, created_at').order('id', { ascending: false }))
    ])
    const within = (r, d) => d >= r.start_date && d <= r.end_date
    const good = (r) => r.status === 'ok' || r.status === 'approved'
    const attended = new Set(scans.filter((s) => s.kind === 'in' && good(s)).map((s) => s.slot_id + day(new Date(s.scanned_at))))

    // one entry for every lesson that should have happened
    const lessons = []
    for (let t = new Date(from + 'T12:00:00+03:00'); day(t) <= to && day(t) <= day(new Date()); t = new Date(+t + 86400000)) {
      const d = day(t)
      if (closed.some((c) => within(c, d))) continue
      slots.forEach((s) => {
        if (s.day_of_week !== t.getUTCDay() || d < s.effective_from) return
        if (new Date(d + 'T' + s.end_time + '+03:00') > new Date()) return
        const done = attended.has(s.id + d)
        if (!done && leave.some((l) => l.teacher_id === s.teacher_id && within(l, d))) return
        lessons.push({ teacher: s.teacher_id, date: d, done })
      })
    }
    data = { teachers, lessons, gate: gate.filter(good), scans, comments }
    const chosen = $('inWho').value
    $('inWho').replaceChildren(new Option('All teachers', ''), ...teachers.map((t) => new Option(t.full_name, t.id)))
    $('inWho').value = chosen
    $('inMsg').textContent = ''
    draw()
  } catch (err) {
    $('inMsg').textContent = 'Could not load: ' + err.message
  }
}

const percent = (list) => Math.round(list.filter((l) => l.done).length / list.length * 100)

function graph() {
  const who = $('inWho').value
  const mine = data.lessons.filter((l) => !who || l.teacher === who)
  const dates = [...new Set(mine.map((l) => l.date))]
  if (!dates.length) { $('inGraph').textContent = 'No finished lessons in these dates.'; return }
  const points = dates.map((d, i) => {
    const value = percent(mine.filter((l) => l.date === d))
    return { d, value, x: dates.length === 1 ? 170 : 34 + i * 276 / (dates.length - 1), y: 130 - value * 1.2 }
  })
  $('inGraph').innerHTML = `<svg viewBox="0 0 320 156" style="width:100%" fill="currentColor" font-size="10">
    ${[0, 50, 100].map((v) => `<text x="0" y="${133 - v * 1.2}">${v}%</text><line x1="30" x2="315" y1="${130 - v * 1.2}" y2="${130 - v * 1.2}" stroke="var(--line)"/>`).join('')}
    <polyline fill="none" stroke="var(--brand)" stroke-width="2.5" points="${points.map((p) => p.x + ',' + p.y).join(' ')}"/>
    ${points.map((p) => `<circle cx="${p.x}" cy="${p.y}" r="3"><title>${p.d}: ${p.value}%</title></circle>`).join('')}
    <text x="30" y="150">${dates[0]}</text><text x="315" y="150" text-anchor="end">${dates.at(-1)}</text></svg>
    <p><strong>Overall: ${percent(mine)}%</strong> (${mine.filter((l) => l.done).length} of ${mine.length} lessons)</p>`
}

function draw() {
  graph()
  const play = $('inPlay')
  play.textContent = ''
  const duty = data.scans.filter((s) => /playground/i.test(s.rooms?.name) && day(new Date(s.scanned_at)) === day(new Date()))
  duty.forEach((s) => add(play, 'li', `${data.teachers.find((t) => t.id === s.teacher_id)?.full_name} ${s.kind === 'in' ? 'arrived' : 'left'} ${clock(s.scanned_at)}${s.status === 'flagged' ? ' (flagged)' : ''}`))
  if (!duty.length) add(play, 'li', 'No playground scans today (choose dates that include today).')

  const list = $('inList')
  list.textContent = ''
  data.teachers.forEach((t) => {
    const mine = data.lessons.filter((l) => l.teacher === t.id)
    const days = (kind) => new Set(data.gate.filter((g) => g.teacher_id === t.id && g.kind === kind).map((g) => day(new Date(g.recorded_at))))
    const ins = days('in')
    const outs = days('out')
    const noOut = [...ins].filter((d) => !outs.has(d) && d < day(new Date()))
    const rate = mine.length ? percent(mine) : null
    const verdict = rate === null ? 'No lessons to measure' : rate >= 90 ? 'Very good' : rate >= 75 ? 'Fair' : 'Needs follow-up'

    const li = add(list, 'li')
    add(li, 'strong', t.full_name)
    add(li, 'div', `Lessons: ${mine.filter((l) => l.done).length} of ${mine.length}${rate === null ? '' : ' (' + rate + '%)'}. ${verdict}.`)
    add(li, 'div', `Days checked in: ${ins.size}. No check-out: ${noOut.length}${noOut.length ? ' (' + noOut.sort().join(', ') + ')' : ''}.`)
    data.comments.filter((c) => c.teacher_id === t.id).slice(0, 3)
      .forEach((c) => add(li, 'div', `${day(new Date(c.created_at))}: ${c.comment}`))
    const input = add(li, 'input')
    input.placeholder = 'Director’s comment'
    input.maxLength = 300
    const save = add(li, 'button', 'Save comment')
    save.className = 'small secondary'
    save.addEventListener('click', async () => {
      if (!input.value.trim()) return
      save.disabled = true
      const { error } = await supabase.from('teacher_comments').insert({ teacher_id: t.id, comment: input.value.trim() })
      if (error) { $('inMsg').textContent = 'Comment not saved: ' + error.message; window.alert('Comment not saved. Only the Director can comment.'); save.disabled = false } else load()
    })
  })
}

const open = document.createElement('button')
open.className = 'secondary'
open.textContent = 'Attendance insights'
open.style.marginBottom = '16px'
$('dashView').querySelector('.grid').before(open)
open.addEventListener('click', () => {
  $('dashView').classList.add('hidden')
  $('inView').classList.remove('hidden')
  load()
})
$('inBack').addEventListener('click', () => {
  $('inView').classList.add('hidden')
  $('dashView').classList.remove('hidden')
})
$('inTo').value = day(new Date())
$('inFrom').value = day(new Date(Date.now() - 29 * 86400000))
$('inFrom').addEventListener('change', load)
$('inTo').addEventListener('change', load)
$('inWho').addEventListener('change', () => data && graph())