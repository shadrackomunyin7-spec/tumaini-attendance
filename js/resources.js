const $ = (id) => document.getElementById(id)
const SUBJECTS = ['Mathematics', 'English', 'Kiswahili', 'Science', 'Biology', 'Chemistry', 'Physics', 'Social Studies', 'History', 'Geography', 'Agriculture', 'Creative Arts', 'CRE', 'IRE', 'HRE', 'Computer Studies', 'Business Studies', 'French', 'Physical Education']
// [name, address, subjects ('' means all)]
const SITES = [
  ['KICD: curriculum designs and materials', 'https://kicd.ac.ke', ''],
  ['Kenya Education Cloud', 'https://lms.kec.ac.ke', ''],
  ['KNEC: examinations and assessment', 'https://www.knec.ac.ke', ''],
  ['TSC: teacher services', 'https://www.tsc.go.ke', ''],
  ['Khan Academy', 'https://www.khanacademy.org', 'Mathematics,Science,Biology,Chemistry,Physics,Business Studies,Computer Studies'],
  ['PhET science simulations', 'https://phet.colorado.edu', 'Mathematics,Science,Biology,Chemistry,Physics'],
  ['GeoGebra', 'https://www.geogebra.org', 'Mathematics'],
  ['OpenStax free textbooks', 'https://openstax.org', 'Mathematics,Biology,Chemistry,Physics,History,Business Studies'],
  ['British Council TeachingEnglish', 'https://www.teachingenglish.org.uk', 'English'],
  ['African Storybook', 'https://www.africanstorybook.org', 'English,Kiswahili,French'],
  ['National Geographic Education', 'https://education.nationalgeographic.org', 'Geography,Social Studies,Science,History'],
  ['Scratch coding', 'https://scratch.mit.edu', 'Computer Studies,Creative Arts']
]

$('mainWrap').insertAdjacentHTML('beforeend', `
<section id="reView" class="hidden">
  <button id="reBack" class="secondary" style="margin:0 0 16px">Back</button>
  <div class="card"><h2>Teaching and research resources</h2>
    <label>Subject</label><select id="reSubject" style="width:100%;padding:12px">${SUBJECTS.map((s) => `<option>${s}</option>`).join('')}</select>
    <label>Class and topic (optional)</label><input id="reTopic">
    <button id="reWeb">Search the web</button>
    <button id="reScholar" class="secondary">Search research papers</button></div>
  <div class="card"><h2>Recommended sites</h2><ul id="reList"></ul></div>
</section>`)

function list() {
  const subject = $('reSubject').value
  $('reList').replaceChildren(...SITES.filter(([, , s]) => !s || s.split(',').includes(subject)).map(([name, url]) => {
    const li = document.createElement('li')
    li.appendChild(Object.assign(document.createElement('a'), { textContent: name, href: url, target: '_blank', rel: 'noopener' })).style.color = 'var(--brand)'
    return li
  }))
}
const query = () => encodeURIComponent(`${$('reSubject').value} ${$('reTopic').value}`.trim())
$('reSubject').addEventListener('change', list)
$('reWeb').addEventListener('click', () => window.open(`https://www.google.com/search?q=Kenya+teaching+resources+${query()}`, '_blank', 'noopener'))
$('reScholar').addEventListener('click', () => window.open(`https://scholar.google.com/scholar?q=${query()}+teaching`, '_blank', 'noopener'))

let from = 'appView'
for (const view of ['appView', 'dashView']) {
  const open = Object.assign(document.createElement('button'), { textContent: 'Teaching resources', className: 'secondary' })
  open.addEventListener('click', () => { from = view; $(view).classList.add('hidden'); $('reView').classList.remove('hidden'); list() })
  $(view).append(open)
}
$('reBack').addEventListener('click', () => { $('reView').classList.add('hidden'); $(from).classList.remove('hidden') })
// ---------- experiment and practical videos ----------
const PRACTICALS = {
  'Mathematics': 'measuring height with shadows,probability with coins',
  'English': 'role play lesson,debate skills',
  'Kiswahili': 'igizo darasani,mjadala darasani',
  'Science': 'separating mixtures,water cycle model,simple electric circuit',
  'Biology': 'test for starch in a leaf,osmosis with potato,food tests',
  'Chemistry': 'acids and bases indicator,filtration and evaporation,rusting experiment',
  'Physics': 'pendulum experiment,reflection of light,electromagnet',
  'Social Studies': 'making a school map,mock election in class',
  'History': 'making a timeline,oral history interview',
  'Geography': 'soil erosion model,making a rain gauge',
  'Agriculture': 'soil texture test,seed germination,making compost',
  'Creative Arts': 'colour mixing,making musical instruments',
  'CRE': 'bible story role play',
  'IRE': 'IRE practical lesson',
  'HRE': 'HRE values activity',
  'Computer Studies': 'parts of a computer,Scratch first project',
  'Business Studies': 'class market day,simple bookkeeping activity',
  'French': 'French classroom dialogue',
  'Physical Education': 'ball handling drills,relay baton exchange'
}

$('reList').closest('.card').insertAdjacentHTML('afterend',
  '<div class="card"><h2>Experiment and practical videos</h2><div id="reVideos"></div><p class="muted">Watch the whole video first. Check that it is safe before trying it with pupils.</p></div>')

function videos() {
  const subject = $('reSubject').value
  $('reVideos').replaceChildren(...(PRACTICALS[subject] || '').split(',').map((name) => {
    const button = Object.assign(document.createElement('button'), { textContent: '▶ ' + name, className: 'secondary' })
    button.addEventListener('click', () => window.open(
      'https://www.youtube.com/results?search_query=' + encodeURIComponent(`${name} ${subject} school`), '_blank', 'noopener'))
    return button
  }))
}
$('reSubject').addEventListener('change', videos)
videos()
// ---------- videos that play here ----------
// [subjects, title, YouTube code (the part after v=)]
const VIDEOS = [
  ['Biology,Science', 'Testing a leaf for starch', 'Uz7JnVUWCZQ'],
  ['Biology,Science', 'How to test a leaf for starch', 'l0NmNXIPixw'],
  ['Physics,Science', 'Circuits, switches, conductors and insulators', 'nxeKne9rKhs']
]

$('reList').closest('.card').insertAdjacentHTML('afterend',
  '<div class="card"><h2>Watch here</h2><div id="reWatch"></div></div>')

function watch() {
  const subject = $('reSubject').value
  const mine = VIDEOS.filter(([s]) => s.split(',').includes(subject))
  $('reWatch').textContent = mine.length ? '' : 'No videos added for this subject yet. Use the buttons to search.'
  for (const [, title, code] of mine) {
    $('reWatch').appendChild(Object.assign(document.createElement('p'), { textContent: title }))
    const frame = document.createElement('iframe')
    frame.src = 'https://www.youtube-nocookie.com/embed/' + code
    frame.title = title
    frame.loading = 'lazy'
    frame.referrerPolicy = 'strict-origin-when-cross-origin'
    frame.allowFullscreen = true
    frame.style.cssText = 'width:100%;aspect-ratio:16/9;border:0;border-radius:10px'
    $('reWatch').append(frame)
  }
}
$('reSubject').addEventListener('change', watch)
$('reBack').addEventListener('click', () => { $('reWatch').textContent = '' })
for (const button of document.querySelectorAll('#appView > button, #dashView > button')) {
  if (button.textContent === 'Teaching resources') button.addEventListener('click', watch)
}