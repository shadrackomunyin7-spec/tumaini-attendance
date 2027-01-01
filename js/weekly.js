import { supabase } from './supabase.js'

const $ = (id) => document.getElementById(id)
const day = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi' }).format(new Date(iso))
const time = (iso) => new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'Africa/Nairobi' })

$('dashView').querySelector('.grid').insertAdjacentHTML('afterend', `
  <div class="card"><h2>Weekly report</h2>
    <button id="wrMake">Create report</button>
    <p id="wrText" class="msg" style="white-space:pre-line"></p>
    <button id="wrShare" class="hidden">Share on WhatsApp</button></div>`)

$('wrMake').addEventListener('click', async () => {
  const since = day(Date.now() - 6 * 86400000)
  const [teachers, gate] = await Promise.all([
    supabase.from('profiles').select('id, full_name').eq('role', 'teacher').eq('active', true),
    supabase.from('gate_records').select('teacher_id, recorded_at').eq('kind', 'in').in('status', ['ok', 'approved'])
      .gte('recorded_at', since + 'T00:00:00+03:00').order('recorded_at')
  ])
  const failed = teachers.error || gate.error
  if (failed) { $('wrText').textContent = failed.message; return }

  const scores = teachers.data.map((t) => {
    const first = new Map()
    gate.data.filter((g) => g.teacher_id === t.id).forEach((g) => {
      if (!first.has(day(g.recorded_at))) first.set(day(g.recorded_at), time(g.recorded_at))
    })
    return { name: t.full_name, days: first.size, early: [...first.values()].filter((v) => v <= '08:00:00').length }
  }).sort((a, b) => b.early - a.early || b.days - a.days)

  const best = scores.filter((s) => s.early && s.early === scores[0].early).map((s) => s.name)
  $('wrText').textContent = [
    `Onyunyur Tumaini Academy: ${since} to ${day(Date.now())}`,
    ...scores.map((s) => `${s.name}: ${s.days} day(s) in, ${s.early} by 08:00`),
    best.length ? `Most punctual: ${best.join(', ')}. Thank you!` : ''
  ].join('\n')
  $('wrShare').classList.remove('hidden')
})

$('wrShare').addEventListener('click', () => {
  window.open('https://wa.me/?text=' + encodeURIComponent($('wrText').textContent), '_blank', 'noopener')
})