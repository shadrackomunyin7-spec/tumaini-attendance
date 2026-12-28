// Testimonials: shown on home.html, managed by the Director on index.html
import { supabase } from './supabase.js'

const $ = (id) => document.getElementById(id)
const manage = $('manageCard')

if (manage) {
  manage.insertAdjacentHTML('beforeend', `
    <h2 style="margin-top:20px">Testimonials (public)</h2>
    <label for="teWho">Name and role, e.g. Parent</label><input id="teWho" maxlength="60">
    <label for="teText">Their words</label><input id="teText" maxlength="400">
    <label for="teOk"><input id="teOk" type="checkbox">They agreed to have this published</label>
    <button id="teAdd">Publish testimonial</button><p id="teMsg" class="msg"></p><ul id="teList"></ul>`)
} else {
  document.querySelector('main').insertAdjacentHTML('beforeend', '<section id="teSection" hidden><h2>What people say</h2><ul id="teList" style="list-style:none;padding:0"></ul></section>')
}

async function load() {
  const { data, error } = await supabase.from('testimonials').select('*').order('id', { ascending: false }).limit(6)
  const list = $('teList')
  list.textContent = ''
  if (error) return
  if (!manage) $('teSection').hidden = !data.length
  data.forEach((t) => {
    const li = list.appendChild(document.createElement('li'))
    li.textContent = `“${t.quote}” (${t.author}) `
    li.style.marginBottom = '12px'
    if (manage) {
      const b = li.appendChild(document.createElement('button'))
      b.textContent = 'Remove'
      b.className = 'small secondary'
      b.addEventListener('click', async () => { await supabase.from('testimonials').delete().eq('id', t.id); load() })
    }
  })
}

if (manage) {
  $('teAdd').addEventListener('click', async () => {
    const author = $('teWho').value.trim()
    const quote = $('teText').value.trim()
    if (!author || !quote || !$('teOk').checked) { $('teMsg').textContent = 'Fill in both boxes and confirm they agreed.'; return }
    const { error } = await supabase.from('testimonials').insert({ author, quote })
    $('teMsg').textContent = error ? error.message : 'Published.'
    if (!error) { $('teWho').value = ''; $('teText').value = ''; $('teOk').checked = false; load() }
  })
  new MutationObserver(load).observe($('updated'), { childList: true })
} else load()