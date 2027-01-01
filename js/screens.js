import { supabase } from './supabase.js'

const $ = (id) => document.getElementById(id)
const when = (iso) => new Date(iso).toLocaleString('en-KE', { timeZone: 'Africa/Nairobi', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

function screen({ id, title, views, fields, table, line, action }) {
  $('mainWrap').insertAdjacentHTML('beforeend', `
    <section id="${id}" class="hidden">
      <button class="secondary" data-back style="margin:0 0 16px">Back</button>
      <div class="card"><h2>${title}</h2>
        ${fields.map(([key, label]) => `<label>${label}</label><input data-key="${key}" maxlength="120">`).join('')}
        <button data-add>Save</button><p class="msg"></p><ul></ul></div>
    </section>`)
  const box = $(id)
  const msg = box.querySelector('.msg')
  const list = box.querySelector('ul')
  let from = views[0]

  async function load() {
    const { data, error } = await supabase.from(table).select('*').order('id', { ascending: false }).limit(30)
    list.textContent = error ? error.message : ''
    for (const row of data || []) {
      const li = list.appendChild(document.createElement('li'))
      li.textContent = line(row) + ' '
      const next = action(row, from)
      if (!next) continue
      const b = li.appendChild(document.createElement('button'))
      b.textContent = next.label
      b.className = 'small'
      b.addEventListener('click', async () => {
        const { error: e } = await supabase.from(table).update(next.change).eq('id', row.id)
        msg.textContent = e ? e.message : ''
        load()
      })
    }
  }

  box.querySelector('[data-add]').addEventListener('click', async () => {
    const inputs = [...box.querySelectorAll('[data-key]')]
    if (inputs.some((i) => !i.value.trim())) { msg.textContent = 'Fill in every box.'; return }
    const { error } = await supabase.from(table).insert(Object.fromEntries(inputs.map((i) => [i.dataset.key, i.value.trim()])))
    msg.textContent = error ? error.message : 'Saved.'
    if (!error) { inputs.forEach((i) => { i.value = '' }); load() }
  })
  box.querySelector('[data-back]').addEventListener('click', () => { box.classList.add('hidden'); $(from).classList.remove('hidden') })

  for (const view of views) {
    const open = document.createElement('button')
    open.className = 'secondary'
    open.textContent = title
    open.addEventListener('click', () => { from = view; $(view).classList.add('hidden'); box.classList.remove('hidden'); load() })
    $(view).append(open)
  }
}

screen({
  id: 'rpView', title: 'Repairs', views: ['appView', 'dashView'], table: 'repairs',
  fields: [['item', 'What needs repair, and where?']],
  line: (r) => `${when(r.created_at)}: ${r.item} (${r.done ? 'fixed' : 'waiting'})`,
  action: (r, from) => !r.done && from === 'dashView' ? { label: 'Mark fixed', change: { done: true } } : null
})
screen({
  id: 'vsView', title: 'Visitor book', views: ['dashView'], table: 'visitors',
  fields: [['name', 'Visitor’s name'], ['purpose', 'Purpose of visit']],
  line: (v) => `${v.name}, ${v.purpose}. In ${when(v.in_at)}${v.out_at ? ', out ' + when(v.out_at) : ''}`,
  action: (v) => v.out_at ? null : { label: 'Signed out', change: { out_at: new Date().toISOString() } }
})