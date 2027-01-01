// 26 screens. Save as js/registers.js and load it BEFORE menu.js
import { supabase } from './supabase.js'

const $ = (id) => document.getElementById(id)

// key | title | who: t = teachers add, s = all staff read, m = management only | boxes
const SCREENS = `
plans|Lesson plans|t|Class,Subject,Topic,Date
homework|Homework given|t|Class,Subject,Work,Due date
pupils|Class attendance|t|Date,Class,Number present,Number absent
ideas|Suggestion box|t|Suggestion
stationery|Stationery requests|t|Item,Quantity
incidents|Incident reports|t|Date,Place,What happened (no pupil names)
training|Training attended|t|Course,Date
clubs|Club activities|t|Club,Activity,Date
found|Lost property|t|Item,Where found
events|School events|s|Event,Date,Place
exams|Exam dates|s|Exam,Class,Date
minutes|Meeting minutes|s|Meeting,Date,Decisions
menu|Lunch menu|s|Day,Meal
transport|Transport times|s|Route,Time
contacts|Important contacts|s|Name,Phone
rules|School rules and policies|s|Title,Details
awards|Achievements|s|Who or which class,Achievement,Date
calendar|Term calendar|s|Activity,Date
inventory|School inventory|m|Item,Quantity,Condition
books|Textbooks issued|m|Title,Class,Number,Date
deliveries|Deliveries|m|Supplier,Items,Date
drills|Emergency drills|m|Type,Date,Notes
keys|Key register|m|Key,Given to,Date
calls|Phone call log|m|Caller,Message,Date
parents|Parent meetings|m|Purpose,Date,Outcome
meters|Water and power readings|m|Meter,Reading,Date
`.trim().split('\n').map((line, i) => {
  const [key, title, who, boxes] = line.split('|')
  return { key, title, who, boxes: boxes.split(','), color: `linear-gradient(160deg, hsl(${(i * 47) % 360} 60% 32%), hsl(${(i * 47 + 50) % 360} 60% 55%))` }
})

$('mainWrap').insertAdjacentHTML('beforeend', `
<section id="hubView" class="hidden" style="padding:12px;border-radius:14px;min-height:80vh;background:linear-gradient(160deg,#123c2a,#b98a05)">
  <button class="secondary" id="hubBack" style="margin:0 0 12px;background:var(--card)">Back</button>
  <div id="hubTiles" style="display:grid;grid-template-columns:repeat(2,1fr);gap:10px"></div>
</section>
<section id="regView" class="hidden" style="padding:12px;border-radius:14px;min-height:80vh">
  <button class="secondary" id="regBack" style="margin:0 0 12px;background:var(--card)">Back to all screens</button>
  <div class="card"><h2 id="regTitle"></h2><div id="regForm"></div><p id="regMsg" class="msg"></p></div>
  <div class="card"><input id="regFind" placeholder="Search"><ul id="regList"></ul>
    <button id="regCsv" class="secondary">Download spreadsheet</button></div>
</section>`)

let from = 'appView'
let role = 'teacher'
let screen = null
let rows = []
const manager = () => ['director', 'deputy', 'dos'].includes(role)
const swap = (a, b) => { $(a).classList.add('hidden'); $(b).classList.remove('hidden') }
const values = (r) => screen.boxes.map((b) => r.data[b] ?? '')

function draw() {
  const q = $('regFind').value.toLowerCase()
  const list = $('regList')
  list.textContent = ''
  const shown = rows.filter((r) => values(r).join(' ').toLowerCase().includes(q))
  if (!shown.length) list.appendChild(document.createElement('li')).textContent = 'Nothing here yet.'
  shown.forEach((r) => {
    const li = list.appendChild(document.createElement('li'))
    li.textContent = screen.boxes.map((b) => `${b}: ${r.data[b] ?? ''}`).join(', ') + ' '
    if (role !== 'director') return
    const remove = li.appendChild(document.createElement('button'))
    remove.textContent = 'Remove'
    remove.className = 'small secondary'
    remove.addEventListener('click', async () => {
      if (!window.confirm('Remove this entry?')) return
      const { error } = await supabase.from('staff_records').delete().eq('id', r.id)
      $('regMsg').textContent = error ? error.message : ''
      load()
    })
  })
}

async function load() {
  const key = screen.key
  const { data, error } = await supabase.from('staff_records').select('id, data').eq('module', key).order('id', { ascending: false }).limit(200)
  if (key !== screen.key) return
  rows = data || []
  draw()
  if (error) $('regMsg').textContent = error.message
}

function openScreen(s) {
  screen = s
  rows = []
  swap('hubView', 'regView')
  $('regView').style.background = s.color
  $('regTitle').textContent = s.title
  $('regMsg').textContent = ''
  $('regFind').value = ''
  $('regList').textContent = 'Loading...'
  const form = $('regForm')
  form.textContent = ''
  if (manager() || s.who === 't') {
    for (const box of s.boxes) {
      form.appendChild(document.createElement('label')).textContent = box
      const input = form.appendChild(document.createElement('input'))
      input.type = /date/i.test(box) ? 'date' : 'text'
      input.maxLength = 300
      input.dataset.box = box
    }
    const save = form.appendChild(document.createElement('button'))
    save.textContent = 'Save'
    save.addEventListener('click', async () => {
      const inputs = [...form.querySelectorAll('input')]
      if (inputs.some((i) => !i.value.trim())) { $('regMsg').textContent = 'Fill in every box.'; return }
      save.disabled = true
      const { error } = await supabase.from('staff_records').insert({ module: s.key, data: Object.fromEntries(inputs.map((i) => [i.dataset.box, i.value.trim()])) })
      save.disabled = false
      $('regMsg').textContent = error ? error.message : 'Saved.'
      if (!error) { inputs.forEach((i) => { i.value = '' }); load() }
    })
  }
  load()
}

async function openHub(view) {
  from = view
  swap(view, 'hubView')
  const { data: { user } } = await supabase.auth.getUser()
  const { data } = await supabase.from('profiles').select('role').eq('id', user.id).single()
  role = data?.role || 'teacher'
  $('hubTiles').replaceChildren(...SCREENS.filter((s) => manager() || s.who !== 'm').map((s) => {
    const tile = Object.assign(document.createElement('button'), { textContent: s.title })
    tile.style.cssText = `margin:0;min-height:80px;background:${s.color}`
    tile.addEventListener('click', () => openScreen(s))
    return tile
  }))
}

$('hubBack').addEventListener('click', () => swap('hubView', from))
$('regBack').addEventListener('click', () => swap('regView', 'hubView'))
$('regFind').addEventListener('input', draw)
$('regCsv').addEventListener('click', () => {
  const cell = (v) => '"' + String(v).replace(/^([=+\-@])/, "'$1").replace(/"/g, '""') + '"'
  const text = '\uFEFF' + [screen.boxes, ...rows.map(values)].map((r) => r.map(cell).join(',')).join('\r\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' }))
  a.download = screen.key + '.csv'
  a.click()
})

for (const view of ['appView', 'dashView']) {
  const open = document.createElement('button')
  open.className = 'secondary'
  open.textContent = 'All school screens'
  open.addEventListener('click', () => openHub(view))
  $(view).append(open)
}