// Timetable screen. Save as js/timetable.js
import { supabase } from './supabase.js'

const $ = (id) => document.getElementById(id)
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']
let cameFrom = 'appView'
let isDirector = false

$('mainWrap').insertAdjacentHTML('beforeend', `
<section id="ttView" class="hidden">
  <button id="ttBack" class="secondary" style="margin:0 0 16px">Back</button>
  <div id="ttForm" class="card hidden">
    <h2>Add a lesson</h2>
    <label for="ttTeacher">Teacher</label><select id="ttTeacher"></select>
    <label for="ttSubject">Subject</label><input id="ttSubject" maxlength="40">
    <label for="ttClass">Class</label><input id="ttClass" maxlength="40">
    <label for="ttRoom">Classroom</label><select id="ttRoom"></select>
    <label for="ttDay">Day</label><select id="ttDay">${DAYS.map((d, i) => `<option value="${i + 1}">${d}</option>`).join('')}</select>
    <label for="ttStart">Starts</label><input id="ttStart" type="time">
    <label for="ttEnd">Ends</label><input id="ttEnd" type="time">
    <button id="ttAdd">Add lesson</button>
    <p id="ttMsg" class="msg" aria-live="polite"></p>
  </div>
  <div class="card"><h2>Timetable</h2><div id="ttList"></div></div>
</section>`)

document.head.insertAdjacentHTML('beforeend',
  '<style>select{width:100%;padding:12px;font-size:1rem;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--text)}</style>')

async function loadList() {
  const { data, error } = await supabase.from('timetable_slots')
    .select('id, day_of_week, start_time, end_time, profiles(full_name), subjects(name), classes(name), rooms(name)')
    .order('day_of_week').order('start_time')
  const list = $('ttList')
  list.textContent = error ? 'Could not load: ' + error.message : data.length ? '' : 'No lessons yet.'
  let shown = 0
  ;(data || []).forEach((s) => {
    if (s.day_of_week !== shown) {
      shown = s.day_of_week
      const heading = document.createElement('h2')
      heading.textContent = DAYS[shown - 1]
      heading.style.marginTop = '16px'
      list.append(heading)
    }
    const row = document.createElement('div')
    row.style.cssText = 'padding:8px 0;border-bottom:1px solid var(--line)'
    row.textContent = [s.start_time.slice(0, 5) + ' to ' + s.end_time.slice(0, 5), s.subjects?.name,
      s.classes?.name, s.rooms?.name, s.profiles?.full_name].filter(Boolean).join(', ')
    if (isDirector) {
      const remove = document.createElement('button')
      remove.textContent = 'Remove'
      remove.className = 'small secondary'
      remove.addEventListener('click', async () => {
        if (!window.confirm('Remove this lesson?')) return
        await supabase.from('timetable_slots').delete().eq('id', s.id)
        loadList()
      })
      row.append(' ', remove)
    }
    list.append(row)
  })
}

function fill(select, rows, label) {
  select.replaceChildren(...rows.map((r) => new Option(r[label], r.id)))
}

async function open(view) {
  cameFrom = view
  $(view).classList.add('hidden')
  $('ttView').classList.remove('hidden')
  $('ttList').textContent = 'Loading...'
  const { data: { user } } = await supabase.auth.getUser()
  const { data: me } = await supabase.from('profiles').select('role').eq('id', user.id).single()
  isDirector = me?.role === 'director'
  $('ttForm').classList.toggle('hidden', !isDirector)
  if (isDirector) {
    const teachers = await supabase.from('profiles').select('id, full_name').eq('role', 'teacher').eq('active', true).order('full_name')
    const rooms = await supabase.from('rooms').select('id, name').order('name')
    fill($('ttTeacher'), teachers.data || [], 'full_name')
    fill($('ttRoom'), rooms.data || [], 'name')
  }
  await loadList()
}

// find a subject or class by name, creating it if new
async function idFor(table, name) {
  const { data, error } = await supabase.from(table).upsert({ name }, { onConflict: 'name' }).select('id').single()
  if (error) throw new Error(error.message)
  return data.id
}

$('ttAdd').addEventListener('click', async () => {
  const say = (t) => { $('ttMsg').textContent = t }
  const subject = $('ttSubject').value.trim()
  const klass = $('ttClass').value.trim()
  const start = $('ttStart').value
  const end = $('ttEnd').value
  const teacher = $('ttTeacher').value
  const room = Number($('ttRoom').value)
  const dayNo = Number($('ttDay').value)
  if (!subject || !klass || !teacher || !room || !start || !end) return say('Fill in every box. Add classrooms on the dashboard first.')
  if (end <= start) return say('The end time must be after the start time.')
  $('ttAdd').disabled = true
  try {
    const classId = await idFor('classes', klass)
    const { data: clash, error: clashError } = await supabase.from('timetable_slots').select('id')
      .eq('day_of_week', dayNo).lt('start_time', end).gt('end_time', start)
      .or(`teacher_id.eq.${teacher},room_id.eq.${room},class_id.eq.${classId}`)
    if (clashError) throw new Error(clashError.message)
    if (clash.length) throw new Error('Clash: that teacher, classroom or class already has a lesson then.')
    const { error } = await supabase.from('timetable_slots').insert({
      teacher_id: teacher, subject_id: await idFor('subjects', subject), class_id: classId,
      room_id: room, day_of_week: dayNo, start_time: start, end_time: end
    })
    if (error) throw new Error(error.message)
    say('Lesson added.')
    await loadList()
  } catch (err) {
    say(err.message)
  }
  $('ttAdd').disabled = false
})

$('ttBack').addEventListener('click', () => {
  $('ttView').classList.add('hidden')
  $(cameFrom).classList.remove('hidden')
})

for (const [view, before, text] of [['appView', 'logoutBtn', 'My timetable'], ['dashView', null, 'Timetable']]) {
  const button = document.createElement('button')
  button.className = 'secondary'
  button.textContent = text
  button.style.marginBottom = '16px'
  button.addEventListener('click', () => open(view))
  if (before) $(before).before(button)
  else $(view).querySelector('.grid').before(button)
}