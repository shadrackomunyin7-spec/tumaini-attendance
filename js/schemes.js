const $ = (id) => document.getElementById(id)
const safe = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))

$('mainWrap').insertAdjacentHTML('beforeend', `
<section id="swView" class="hidden">
  <button id="swBack" class="secondary" style="margin:0 0 16px">Back</button>
  <div class="card"><h2>Scheme of work</h2>
    <label>Subject</label><input id="swSubject">
    <label>Class</label><input id="swClass">
    <label>Term and year</label><input id="swTerm">
    <label>Number of weeks</label><input id="swWeeks" type="number" value="13" min="1" max="20">
    <label>Lessons per week</label><input id="swPer" type="number" value="5" min="1" max="12">
    <label>Topics, one per line. Use "Topic | subtopic" if you like</label>
    <textarea id="swTopics" rows="8" style="width:100%;font:inherit"></textarea>
    <button id="swMake">Download scheme (Word)</button><p id="swMsg" class="msg"></p></div>
</section>`)

$('swMake').addEventListener('click', () => {
  const subject = $('swSubject').value.trim()
  const topics = $('swTopics').value.split('\n').map((t) => t.trim()).filter(Boolean)
  const weeks = Number($('swWeeks').value)
  const per = Number($('swPer').value)
  const total = weeks * per
  if (!subject || !topics.length || total < 1) { $('swMsg').textContent = 'Enter the subject, topics, weeks and lessons.'; return }
  if (topics.length > total) { $('swMsg').textContent = `You have ${topics.length} topics but only ${total} lessons.`; return }

  let rows = ''
  for (let i = 0; i < total; i++) {
    const n = Math.floor(i * topics.length / total)
    const [topic, sub = ''] = topics[n].split('|').map((x) => x.trim())
    const first = i === 0 || Math.floor((i - 1) * topics.length / total) !== n
    const name = safe(sub || topic)
    const cells = [Math.floor(i / per) + 1, (i % per) + 1, safe(topic), safe(sub),
      `By the end of the lesson, the learner should be able to ${first ? 'explain' : 'apply'} ${name}.`,
      first ? 'Question and answer, explanation, group discussion' : 'Practice exercises, pair work, review',
      'Course book, chalkboard, charts', first ? 'Oral questions' : 'Written exercise', '']
    rows += '<tr>' + cells.map((c) => `<td>${c}</td>`).join('') + '</tr>'
  }
  const head = ['Week', 'Lesson', 'Topic', 'Subtopic', 'Objectives', 'Activities', 'Resources', 'Assessment', 'Remarks']
  const html = `<html><head><meta charset="utf-8"><style>@page Section1{size:842pt 595pt;mso-page-orientation:landscape}div{page:Section1}table{border-collapse:collapse}td,th{border:1px solid #000;padding:4px;font-size:9pt}</style></head><body><div>
    <h2>Onyunyur Tumaini Academy: Scheme of work</h2>
    <p>Subject: ${safe(subject)}. Class: ${safe($('swClass').value)}. ${safe($('swTerm').value)}. Teacher: ____________</p>
    <table><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr>${rows}</table></div></body></html>`
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob(['\uFEFF' + html], { type: 'application/msword' }))
  a.download = `scheme_${subject}.doc`
  a.click()
  $('swMsg').textContent = 'Downloaded. Check and edit it before using.'
})

let from = 'appView'
for (const view of ['appView', 'dashView']) {
  const button = document.createElement('button')
  button.className = 'secondary'
  button.textContent = 'Schemes of work'
  button.style.marginBottom = '16px'
  button.addEventListener('click', () => { from = view; $(view).classList.add('hidden'); $('swView').classList.remove('hidden') })
  if (view === 'appView') $('logoutBtn').before(button)
  else $(view).querySelector('.grid').before(button)
}
$('swBack').addEventListener('click', () => { $('swView').classList.add('hidden'); $(from).classList.remove('hidden') })