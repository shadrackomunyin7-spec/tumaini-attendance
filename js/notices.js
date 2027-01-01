import { supabase } from './supabase.js'

const $ = (id) => document.getElementById(id)
const item = (list, text) => list.appendChild(Object.assign(document.createElement('li'), { textContent: text + ' ' }))
function button(parent, text, action) {
  const b = parent.appendChild(Object.assign(document.createElement('button'), { textContent: text, className: 'small' }))
  b.addEventListener('click', action)
}

$('logoutBtn').insertAdjacentHTML('beforebegin', '<div class="card"><h2>Welcome: staff notices</h2><ul id="noMine"></ul></div>')
$('dashView').insertAdjacentHTML('beforeend', `
  <div class="card"><h2>Manage teachers: notices</h2><input id="noText" maxlength="300" placeholder="Staff meeting at 4pm">
    <button id="noSend">Post notice</button><p id="noMsg" class="msg"></p><ul id="noAll"></ul></div>
  <div class="card"><h2>Manage teachers: gate register (no smartphone)</h2><p id="grMsg" class="msg"></p><ul id="grList"></ul></div>`)

async function mine() {
  const { data: { user } } = await supabase.auth.getUser()
  const [notices, reads] = await Promise.all([
    supabase.from('notices').select('*').order('id', { ascending: false }).limit(5),
    supabase.from('notice_reads').select('notice_id').eq('teacher_id', user.id)
  ])
  $('noMine').textContent = ''
  for (const n of notices.data || []) {
    const li = item($('noMine'), n.body)
    if (reads.data?.some((r) => r.notice_id === n.id)) li.append('(read)')
    else button(li, 'I have read it', async () => { await supabase.from('notice_reads').insert({ notice_id: n.id }); mine() })
  }
}

async function manage() {
  const [notices, reads, teachers] = await Promise.all([
    supabase.from('notices').select('*').order('id', { ascending: false }).limit(5),
    supabase.from('notice_reads').select('*'),
    supabase.from('profiles').select('id, full_name, has_smartphone').eq('role', 'teacher').eq('active', true).order('full_name')
  ])
  $('noAll').textContent = ''
  $('grList').textContent = ''
  for (const n of notices.data || []) {
    const unread = (teachers.data || []).filter((t) => !reads.data?.some((r) => r.notice_id === n.id && r.teacher_id === t.id))
    item($('noAll'), `${n.body}. Not read: ${unread.map((t) => t.full_name).join(', ') || 'none'}`)
  }
  for (const t of (teachers.data || []).filter((x) => !x.has_smartphone)) {
    const li = item($('grList'), t.full_name)
    for (const [text, kind] of [['In', 'in'], ['Out', 'out']]) {
      button(li, text, async () => {
        const { error } = await supabase.rpc('director_gate', { p_teacher: t.id, p_kind: kind })
        $('grMsg').textContent = error ? error.message : `${t.full_name} recorded ${kind}.`
      })
    }
  }
}

$('noSend').addEventListener('click', async () => {
  const body = $('noText').value.trim()
  if (!body) return
  const { error } = await supabase.from('notices').insert({ body })
  $('noMsg').textContent = error ? error.message : 'Posted.'
  if (!error) { $('noText').value = ''; manage() }
})
new MutationObserver(manage).observe($('updated'), { childList: true })
new MutationObserver(mine).observe($('welcome'), { childList: true })