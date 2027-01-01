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