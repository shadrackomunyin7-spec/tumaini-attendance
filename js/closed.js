// Holidays and school breaks (Director). Save as js/closed.js
import { supabase } from './supabase.js'

const $ = (id) => document.getElementById(id)

$('manageCard').insertAdjacentHTML('beforeend', `
  <h2 style="margin-top:20px">Holidays and school breaks</h2>
  <label for="offName">Name</label><input id="offName" maxlength="60" placeholder="December holiday">
  <label for="offFrom">First day closed</label><input id="offFrom" type="date">
  <label for="offTo">Last day closed</label><input id="offTo" type="date">
  <button id="offBtn">Add closed days</button>
  <p id="offMsg" class="msg" aria-live="polite"></p>
  <ul id="offList"></ul>`)

async function load() {
  const { data, error } = await supabase.from('closures').select('*').order('start_date', { ascending: false })
  const list = $('offList')
  list.textContent = error ? 'Not set up yet: ' + error.message : ''
  ;(data || []).forEach((c) => {
    const li = document.createElement('li')
    const remove = document.createElement('button')
    li.textContent = `${c.name}: ${c.start_date} to ${c.end_date} `
    remove.textContent = 'Remove'
    remove.className = 'small secondary'
    remove.addEventListener('click', async () => {
      if (!window.confirm('Remove ' + c.name + '?')) return
      await supabase.from('closures').delete().eq('id', c.id)
      load()
    })
    li.append(remove)
    list.append(li)
  })
}

$('offBtn').addEventListener('click', async () => {
  const name = $('offName').value.trim()
  const start_date = $('offFrom').value
  const end_date = $('offTo').value || start_date
  if (!name || !start_date || end_date < start_date) { $('offMsg').textContent = 'Enter a name and valid dates.'; return }
  const { error } = await supabase.from('closures').insert({ name, start_date, end_date })
  $('offMsg').textContent = error ? error.message : 'Saved.'
  if (!error) { $('offName').value = ''; load() }
})

new MutationObserver(load).observe($('updated'), { childList: true })