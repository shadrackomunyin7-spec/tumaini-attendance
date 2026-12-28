// Leave and excuses. Save as js/leave.js
import { supabase } from './supabase.js'

const $ = (id) => document.getElementById(id)

$('logoutBtn').insertAdjacentHTML('beforebegin', `
  <div class="card"><h2>Ask for leave</h2>
    <label for="lvFrom">From</label><input id="lvFrom" type="date">
    <label for="lvTo">To</label><input id="lvTo" type="date">
    <label for="lvReason">Short reason</label><input id="lvReason" maxlength="120">
    <button id="lvBtn">Send request</button>
    <p id="lvMsg" class="msg" aria-live="polite"></p>
    <ul id="lvMine"></ul></div>`)
$('dashView').querySelector('.grid').insertAdjacentHTML('afterend',
  '<div class="card"><h2>Leave requests</h2><p id="lvErr" class="msg"></p><ul id="lvAll"></ul></div>')

async function load(listId, management) {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return
  const { data: me } = await supabase.from('profiles').select('role').eq('id', user.id).single()
  let query = supabase.from('leave_requests')
    .select('id, start_date, end_date, reason, status, profiles(full_name)')
    .order('id', { ascending: false }).limit(10)
  if (!management) query = query.eq('teacher_id', user.id)
  const { data, error } = await query
  const list = $(listId)
  list.textContent = error ? 'Not available: ' + error.message : ''
  ;(data || []).forEach((r) => {
    const li = document.createElement('li')
    const who = management ? r.profiles?.full_name + ': ' : ''
    li.textContent = `${who}${r.start_date} to ${r.end_date}, ${r.reason} (${r.status}) `
    if (management && me?.role === 'director' && r.status === 'pending') {
      for (const [text, status] of [['Approve', 'approved'], ['Refuse', 'refused']]) {
        const button = document.createElement('button')
        button.textContent = text
        button.className = 'small'
        button.addEventListener('click', async () => {
          const { error: e } = await supabase.from('leave_requests').update({ status }).eq('id', r.id)
          $('lvErr').textContent = e ? e.message : ''
          load('lvAll', true)
        })
        li.append(button)
      }
    }
    list.append(li)
  })
}

$('lvBtn').addEventListener('click', async () => {
  const start_date = $('lvFrom').value
  const end_date = $('lvTo').value || start_date
  const reason = $('lvReason').value.trim()
  if (!start_date || !reason || end_date < start_date) { $('lvMsg').textContent = 'Enter valid dates and a reason.'; return }
  $('lvBtn').disabled = true
  const { error } = await supabase.from('leave_requests').insert({ start_date, end_date, reason })
  $('lvBtn').disabled = false
  $('lvMsg').textContent = error ? error.message : 'Sent to the Director.'
  if (!error) { $('lvReason').value = ''; load('lvMine', false) }
})

new MutationObserver(() => load('lvAll', true)).observe($('updated'), { childList: true })
// load the teacher's own requests whenever their screen opens
new MutationObserver(() => load('lvMine', false)).observe($('welcome'), { childList: true })