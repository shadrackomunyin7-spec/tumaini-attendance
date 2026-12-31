// Tabs for the Director and teacher screens. Save as js/menu.js and load it LAST.
document.head.insertAdjacentHTML('beforeend', '<style>.off-tab{display:none!important}.tabs{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:16px}.tabs button{width:auto;flex:1;margin:0;padding:12px}</style>')

function makeTabs(viewId, tabs, always) {
  const view = document.getElementById(viewId)
  const bar = Object.assign(document.createElement('nav'), { className: 'tabs' })
  let current = 0
  const tabOf = (el) => {
    const text = el.classList.contains('grid') ? 'grid' : (el.querySelector('h2') || el).textContent
    const i = tabs.findIndex(([, words]) => words.some((w) => text.includes(w)))
    return i < 0 ? 0 : i
  }
  const show = () => {
    for (const el of view.children) {
      if (el !== bar) el.classList.toggle('off-tab', !always(el) && tabOf(el) !== current)
    }
    ;[...bar.children].forEach((b, i) => b.classList.toggle('secondary', i !== current))
  }
  tabs.forEach(([name], i) => {
    const b = bar.appendChild(Object.assign(document.createElement('button'), { textContent: name }))
    b.addEventListener('click', () => { current = i; show() })
  })
  view.prepend(bar)
  show()
}

makeTabs('dashView', [
  ['Home', ['grid', 'summary', 'Teachers today', 'Flagged', 'Lesson scans', 'last 7 days']],
  ['Staff', ['Add a teacher', 'Manage teachers', 'Leave requests', 'Who is out', 'Playground']],
  ['Lessons', ['Lesson attendance', 'Lesson cover', 'Record of work', 'Classrooms', 'Timetable', 'Schemes']],
  ['Reports', ['Spreadsheets', 'backup', 'insights', 'performance']]
], (el) => Boolean(el.querySelector('#dashWelcome')))

makeTabs('appView', [
  ['Today', ['Welcome', 'Presence', 'recent records', 'reminders']],
  ['My lessons', ['cover', 'Record of work', 'duty', 'timetable', 'Schemes']],
  ['Leave', ['leave']]
], (el) => el.id === 'logoutBtn') 