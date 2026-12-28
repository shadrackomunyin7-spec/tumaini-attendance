import { supabase } from './supabase.js'

const $ = (id) => document.getElementById(id)
const add = (parent, tag, text) => parent.appendChild(Object.assign(document.createElement(tag), { textContent: text }))
const mean = (rows) => Math.round(rows.reduce((sum, r) => sum + Number(r.mean), 0) / rows.length * 10) / 10

$('mainWrap').insertAdjacentHTML('beforeend', `
<section id="pfView" class="hidden">
  <button id="pfBack" class="secondary" style="margin:0 0 16px">Back</button>
  <div class="card"><h2>School mean by exam</h2><div id="pfGraph"></div></div>
  <div class="card"><h2>Latest exam by subject</h2><ul id="pfSubjects"></ul></div>
  <div class="card"><h2>Staff, last 30 days</h2><ul id="pfStaff"></ul></div>
  <div class="card"><h2>Enter a result (Director)</h2>
    <label>Exam, e.g. Term 1 2027 End</label><input id="pfExam">
    <label>Exam date</label><input id="pfDate" type="date">
    <label>Class</label><input id="pfClass">
    <label>Subject</label><input id="pfSubject">
    <label>Mean score (0 to 100)</label><input id="pfMean" type="number" min="0" max="100">
    <label>Comment</label><input id="pfComment">
    <button id="pfSave">Save result</button><p id="pfMsg" class="msg"></p></div>
</section>`)

async function results() {
  const { data, error } = await supabase.from('exam_results').select('*').order('exam_date')
  const list = $('pfSubjects')
  list.textContent = ''
  if (error || !data.length) { $('pfGraph').textContent = error ? error.message : 'No results entered yet.'; return }
  const exams = [...new Set(data.map((r) => r.exam))]
  const points = exams.map((e, i) => {
    const value = mean(data.filter((r) => r.exam === e))
    return { e, value, x: exams.length === 1 ? 170 : 35 + i * 270 / (exams.length - 1), y: 120 - value }
  })
  $('pfGraph').innerHTML = `<svg viewBox="0 0 320 130" style="width:100%" fill="currentColor" font-size="10">
    <polyline fill="none" stroke="var(--brand)" stroke-width="2.5" points="${points.map((p) => p.x + ',' + p.y).join(' ')}"/>
    ${points.map((p) => `<circle cx="${p.x}" cy="${p.y}" r="3"/><text x="${p.x}" y="${p.y - 7}" text-anchor="middle">${p.value}</text>`).join('')}</svg>`
  add($('pfGraph'), 'p', points.map((p, i) => `${i + 1}. ${p.e}: ${p.value}`).join('; '))

  const latest = data.filter((r) => r.exam === exams.at(-1))
  const before = data.filter((r) => r.exam === exams.at(-2))
  const subjects = [...new Set(latest.map((r) => r.subject))]
    .map((s) => ({ s, rows: latest.filter((r) => r.subject === s) }))
    .sort((a, b) => mean(b.rows) - mean(a.rows))
  subjects.forEach(({ s, rows }) => {
    const old = before.filter((r) => r.subject === s)
    const change = old.length ? ` (change ${(mean(rows) - mean(old)).toFixed(1)})` : ''
    const notes = rows.filter((r) => r.comment).map((r) => `${r.class_name}: ${r.comment}`).join('; ')
    add(list, 'li', `${s}: ${mean(rows)}${change}. ${notes}`)
  })
}

async function staff() {
  const since = new Date(Date.now() - 30 * 86400000).toISOString()
  const count = (table, column) => supabase.from(table).select('*', { count: 'exact', head: true }).gte(column, since)
  const [ins, scans, flagged, leave] = await Promise.all([
    count('gate_records', 'recorded_at').eq('kind', 'in').in('status', ['ok', 'approved']),
    count('lesson_scans', 'scanned_at').eq('kind', 'in').in('status', ['ok', 'approved']),
    count('lesson_scans', 'scanned_at').eq('status', 'flagged'),
    supabase.from('leave_requests').select('*', { count: 'exact', head: true }).eq('status', 'approved').gte('end_date', since.slice(0, 10))
  ])
  const list = $('pfStaff')
  list.textContent = ''
  for (const [label, r] of [['Accepted check-ins', ins], ['Accepted classroom entries', scans], ['Scans awaiting review', flagged], ['Approved leave requests', leave]]) {
    add(list, 'li', `${label}: ${r.error ? 'not available' : r.count}`)
  }
}

$('pfSave').addEventListener('click', async () => {
  const row = {
    exam: $('pfExam').value.trim(), exam_date: $('pfDate').value, class_name: $('pfClass').value.trim(),
    subject: $('pfSubject').value.trim(), mean: Number($('pfMean').value), comment: $('pfComment').value.trim()
  }
  if (!row.exam || !row.exam_date || !row.class_name || !row.subject || $('pfMean').value === '') {
    $('pfMsg').textContent = 'Fill in every box except the comment.'
    return
  }
  const { error } = await supabase.from('exam_results').upsert(row, { onConflict: 'exam,class_name,subject' })
  $('pfMsg').textContent = error ? error.message : 'Saved.'
  if (!error) results()
})

const open = document.createElement('button')
open.className = 'secondary'
open.textContent = 'School performance'
open.style.marginBottom = '16px'
$('dashView').querySelector('.grid').before(open)
open.addEventListener('click', () => {
  $('dashView').classList.add('hidden')
  $('pfView').classList.remove('hidden')
  results()
  staff()
})
$('pfBack').addEventListener('click', () => {
  $('pfView').classList.add('hidden')
  $('dashView').classList.remove('hidden')
})