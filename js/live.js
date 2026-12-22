// Live dashboard, 7-day attendance chart and website news editor.
// Save as js/live.js
import { supabase } from './supabase.js'

const $ = (id) => document.getElementById(id)
const day = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi' }).format(d)

$('dashView').querySelector('.grid').insertAdjacentHTML('afterend',
  '<div class="card"><h2>Teachers checked in, last 7 days</h2><div id="chart"></div></div>')

$('manageCard').insertAdjacentHTML('beforeend', `
  <h2 style="margin-top:20px">School website news</h2>
  <label for="newsTitle">Title</label><input id="newsTitle" maxlength="100">
  <label for="newsBody">Message (everyone can see this)</label><input id="newsBody" maxlength="1000">
  <button id="newsBtn">Publish news</button>
  <p id="newsMsg" class="msg" aria-live="polite"></p>
  <ul id="newsAdmin"></ul>`)

async function drawChart() {
  const days = [6, 5, 4, 3, 2, 1, 0].map((n) => new Date(Date.now() - n * 86400000))
  const { data, error } = await supabase.from('gate_records')
    .select('teacher_id, recorded_at').eq('kind', 'in').in('status', ['ok', 'approved'])
    .gte('recorded_at', day(days[0]) + 'T00:00:00+03:00')
  if (error) { $('chart').textContent = 'Chart not available: ' + error.message; return }
  const counts = days.map((d) =>
    new Set(data.filter((r) => day(new Date(r.recorded_at)) === day(d)).map((r) => r.teacher_id)).size)
  const max = Math.max(1, ...counts)
  $('chart').innerHTML = days.map((d, i) => `
    <div class="line" style="margin:6px 0">
      <span style="width:3em">${d.toLocaleDateString('en-KE', { timeZone: 'Africa/Nairobi', weekday: 'short' })}</span>
      <span style="flex:1"><span style="display:block;height:14px;border-radius:4px;background:var(--brand);width:${counts[i] / max * 100}%"></span></span>
      <strong>${counts[i]}</strong>
    </div>`).join('')
}

async function loadNews() {
  const { data, error } = await supabase.from('news').select('id, title').order('created_at', { ascending: false }).limit(5)
  const list = $('newsAdmin')
  list.textContent = error ? 'News is not set up yet: ' + error.message : ''
  ;(data || []).forEach((n) => {
    const li = document.createElement('li')
    const remove = document.createElement('button')
    li.textContent = n.title + ' '
    remove.textContent = 'Remove'
    remove.className = 'small secondary'
    remove.addEventListener('click', async () => {
      if (!window.confirm('Remove "' + n.title + '" from the website?')) return
      await supabase.from('news').delete().eq('id', n.id)
      loadNews()
    })
    li.append(remove)
    list.append(li)
  })
}

$('newsBtn').addEventListener('click', async () => {
  const title = $('newsTitle').value.trim()
  const body = $('newsBody').value.trim()
  if (!title || !body) { $('newsMsg').textContent = 'Fill in the title and the message.'; return }
  $('newsBtn').disabled = true
  const { error } = await supabase.from('news').insert({ title, body })
  $('newsBtn').disabled = false
  $('newsMsg').textContent = error ? 'Could not publish: ' + error.message : 'Published.'
  if (!error) { $('newsTitle').value = ''; $('newsBody').value = ''; loadNews() }
})

// app.js writes "Updated at" after every dashboard load; redraw then
new MutationObserver(() => { drawChart(); loadNews() }).observe($('updated'), { childList: true })

// refresh as soon as a check-in or classroom scan arrives
let timer
const refresh = () => {
  if ($('dashView').classList.contains('hidden')) return
  clearTimeout(timer)
  timer = setTimeout(() => $('refreshBtn').click(), 1500)
}
supabase.channel('dashboard')
  .on('postgres_changes', { event: '*', schema: 'public', table: 'gate_records' }, refresh)
  .on('postgres_changes', { event: '*', schema: 'public', table: 'lesson_scans' }, refresh)
  .subscribe()