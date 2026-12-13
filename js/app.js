import { supabase } from './supabase.js'

const $ = (id) => document.getElementById(id)
const MANAGEMENT = ['director', 'deputy', 'dos']

let currentUserId = null
let currentRole = null
let refreshTimer = null

// ---------- small helpers ----------

// Teachers type a phone number; the login email is built from it.
// The Director types a real email, which is used as it is.
function toLoginEmail(input) {
  const value = input.trim()
  if (value.includes('@')) return value.toLowerCase()
  let digits = value.replace(/\D/g, '')
  if (digits.startsWith('254') && digits.length === 12) digits = '0' + digits.slice(3)
  else if (digits.length === 9) digits = '0' + digits
  return digits + '@teachers.example.com'
}

function showMessage(el, text, isError) {
  el.textContent = text
  el.classList.toggle('error', Boolean(isError))
}

function el(tag, text, className) {
  const node = document.createElement(tag)
  if (text !== undefined) node.textContent = text
  if (className) node.className = className
  return node
}

function formatTime(iso) {
  return new Date(iso).toLocaleString('en-KE', {
    timeZone: 'Africa/Nairobi',
    weekday: 'short', day: 'numeric', month: 'short',
    hour: '2-digit', minute: '2-digit'
  })
}

function formatClock(iso) {
  return new Date(iso).toLocaleTimeString('en-KE', {
    timeZone: 'Africa/Nairobi', hour: '2-digit', minute: '2-digit'
  })
}

// Midnight today in Kenya (UTC+3, no daylight saving)
function startOfTodayNairobi() {
  const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi' }).format(new Date())
  return new Date(ymd + 'T00:00:00+03:00')
}

function setBusy(busy) {
  $('inBtn').disabled = busy
  $('outBtn').disabled = busy
}

// ---------- location ----------

function requestPosition(options) {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, options)
  })
}

// Try precise GPS first. If that is slow (common on laptops),
// fall back to the network-based location and wait longer.
async function getPosition() {
  if (!navigator.geolocation) {
    throw new Error('This phone does not support location.')
  }
  try {
    return await requestPosition({ enableHighAccuracy: true, timeout: 10000, maximumAge: 0 })
  } catch (err) {
    if (err.code === 1) {
      throw new Error('Location is switched off for this page. Turn it on and try again.')
    }
    try {
      return await requestPosition({ enableHighAccuracy: false, timeout: 30000, maximumAge: 60000 })
    } catch (err2) {
      const reasons = {
        1: 'Location is switched off for this page. Turn it on and try again.',
        2: 'Could not find your location. Move to an open place or check your location settings.',
        3: 'Location took too long. Try again.'
      }
      throw new Error(reasons[err2.code] || 'Location error. Try again.')
    }
  }
}

// ---------- teacher view ----------

async function loadRecords() {
  const list = $('records')
  list.textContent = ''
  const { data, error } = await supabase
    .from('gate_records')
    .select('kind, recorded_at, inside_school, status, flag_reason')
    .eq('teacher_id', currentUserId)
    .order('recorded_at', { ascending: false })
    .limit(8)

  const addLine = (text) => list.appendChild(el('li', text))

  if (error) { addLine('Could not load records: ' + error.message); return }
  if (!data.length) { addLine('No records yet.'); return }

  data.forEach((r) => {
    const what = r.kind === 'in' ? 'Checked in' : 'Checked out'
    const where = r.inside_school ? 'inside school' : 'FLAGGED: ' + (r.flag_reason || 'outside school')
    addLine(what + ' - ' + formatTime(r.recorded_at) + ' - ' + where)
  })
}

async function showTeacherView(profile) {
  $('loginView').classList.add('hidden')
  $('dashView').classList.add('hidden')
  $('appView').classList.remove('hidden')
  $('mainWrap').classList.remove('wide')
  showMessage($('actionMsg'), '', false)
  $('welcome').textContent = profile ? 'Welcome, ' + profile.full_name : 'Welcome'
  await loadRecords()
}

async function record(kind) {
  const msg = $('actionMsg')
  setBusy(true)
  showMessage(msg, 'Getting your location... this can take up to 40 seconds.', false)
  try {
    const pos = await getPosition()
    const { data, error } = await supabase.rpc('record_gate', {
      p_kind: kind,
      p_lat: pos.coords.latitude,
      p_lng: pos.coords.longitude,
      p_accuracy: pos.coords.accuracy
    })
    if (error) throw new Error(error.message)

    const rec = Array.isArray(data) ? data[0] : data
    const label = kind === 'in' ? 'Checked in' : 'Checked out'
    if (rec.inside_school) {
      showMessage(msg, label + ' at ' + formatTime(rec.recorded_at) + '. You are inside the school area.', false)
    } else {
      const away = rec.distance_m == null ? '' : ' (about ' + Math.round(rec.distance_m) + ' m from school)'
      showMessage(msg, label + ', but flagged: ' + (rec.flag_reason || 'outside school area') + away + '. The Director will review it.', true)
    }
    await loadRecords()
  } catch (err) {
    showMessage(msg, err.message, true)
  } finally {
    setBusy(false)
  }
}

// ---------- director dashboard ----------

async function decide(id, status, actions) {
  const buttons = actions.querySelectorAll('button')
  buttons.forEach((b) => { b.disabled = true })
  showMessage($('dashMsg'), '', true)

  const { data, error } = await supabase
    .from('gate_records').update({ status }).eq('id', id).select('id')

  if (error || !data || !data.length) {
    showMessage($('dashMsg'), 'Could not save the decision. ' + (error ? error.message : 'Only the Director can approve or reject.'), true)
    buttons.forEach((b) => { b.disabled = false })
    return
  }
  await loadDashboard()
}

function renderTeachers(teachers, todayRecords) {
  const list = $('teacherList')
  list.textContent = ''

  const byTeacher = new Map()
  todayRecords.forEach((r) => {
    if (!byTeacher.has(r.teacher_id)) byTeacher.set(r.teacher_id, [])
    byTeacher.get(r.teacher_id).push(r)
  })

  let inSchool = 0
  let notYet = 0
  let left = 0

  if (!teachers.length) list.appendChild(el('li', 'No teachers added yet.'))

  teachers.forEach((t) => {
    const recs = byTeacher.get(t.id) || []
    const valid = recs.filter((r) => r.status === 'ok' || r.status === 'approved')
    const flagged = recs.filter((r) => r.status === 'flagged')

    let label = 'Not checked in'
    let cls = 'off'
    let firstIn = null
    let lastOut = null

    if (valid.length) {
      const last = valid[valid.length - 1]
      firstIn = valid.find((r) => r.kind === 'in') || null
      if (last.kind === 'in') {
        label = 'In school'; cls = 'ok'; inSchool++
      } else {
        label = 'Left'; cls = 'off'; left++
        lastOut = last
      }
    } else if (flagged.length) {
      label = 'Flagged - review'; cls = 'warn'; notYet++
    } else {
      notYet++
    }

    const li = el('li')
    const top = el('div', undefined, 'line')
    top.append(el('strong', t.full_name), el('span', label, 'badge ' + cls))
    li.append(top)

    const times = []
    if (firstIn) times.push('In ' + formatClock(firstIn.recorded_at))
    if (lastOut) times.push('Out ' + formatClock(lastOut.recorded_at))
    if (times.length) li.append(el('div', times.join('  -  '), 'muted'))

    list.appendChild(li)
  })

  $('statIn').textContent = inSchool
  $('statNot').textContent = notYet
  $('statLeft').textContent = left
}

function renderFlagged(rows) {
  const list = $('flaggedList')
  list.textContent = ''
  $('statFlagged').textContent = rows.length

  if (!rows.length) {
    list.appendChild(el('li', 'Nothing waiting for review.'))
    return
  }

  rows.forEach((r) => {
    const who = r.profiles ? r.profiles.full_name : 'Unknown teacher'
    const kind = r.kind === 'in' ? 'Check in' : 'Check out'
    const away = r.distance_m == null ? '' : ' (about ' + Math.round(r.distance_m) + ' m away)'

    const li = el('li')
    li.append(el('strong', who + ' - ' + kind))
    li.append(el('div', formatTime(r.recorded_at) + ' - ' + (r.flag_reason || 'Flagged') + away, 'muted'))

    if (currentRole === 'director') {
      const actions = el('div', undefined, 'actions')
      const approve = el('button', 'Approve', 'small')
      const reject = el('button', 'Reject', 'small secondary')
      approve.addEventListener('click', () => decide(r.id, 'approved', actions))
      reject.addEventListener('click', () => decide(r.id, 'rejected', actions))
      actions.append(approve, reject)
      li.append(actions)
    }
    list.appendChild(li)
  })
}

async function loadDashboard() {
  const startIso = startOfTodayNairobi().toISOString()

  const [teachersRes, todayRes, flaggedRes] = await Promise.all([
    supabase.from('profiles').select('id, full_name')
      .eq('role', 'teacher').eq('active', true).order('full_name'),
    supabase.from('gate_records').select('teacher_id, kind, recorded_at, status')
      .gte('recorded_at', startIso).order('recorded_at', { ascending: true }),
    supabase.from('gate_records')
      .select('id, kind, recorded_at, distance_m, flag_reason, profiles(full_name)')
      .eq('status', 'flagged').order('recorded_at', { ascending: false }).limit(30)
  ])

  const failed = teachersRes.error || todayRes.error || flaggedRes.error
  if (failed) {
    showMessage($('dashMsg'), 'Could not load the dashboard: ' + failed.message, true)
    return
  }

  showMessage($('dashMsg'), '', true)
  renderTeachers(teachersRes.data, todayRes.data)
  renderFlagged(flaggedRes.data)
  $('updated').textContent = 'Updated at ' + formatClock(new Date().toISOString())
}

async function showDashboard(profile) {
  $('loginView').classList.add('hidden')
  $('appView').classList.add('hidden')
  $('dashView').classList.remove('hidden')
  $('mainWrap').classList.add('wide')
  $('dashWelcome').textContent = profile ? 'Welcome, ' + profile.full_name : 'Dashboard'

  await loadDashboard()
  if (refreshTimer) clearInterval(refreshTimer)
  refreshTimer = setInterval(loadDashboard, 60000)
}

// ---------- sign in / out ----------

async function showApp(session) {
  currentUserId = session.user.id
  const { data: profile } = await supabase
    .from('profiles').select('full_name, role').eq('id', currentUserId).maybeSingle()

  currentRole = profile ? profile.role : 'teacher'
  if (MANAGEMENT.includes(currentRole)) {
    await showDashboard(profile)
  } else {
    await showTeacherView(profile)
  }
}

async function login() {
  const msg = $('loginMsg')
  showMessage(msg, '', true)
  const id = $('loginId').value
  const secret = $('loginSecret').value
  if (!id.trim() || !secret) {
    showMessage(msg, 'Enter your phone number and PIN.', true)
    return
  }
  $('loginBtn').disabled = true
  const { data, error } = await supabase.auth.signInWithPassword({
    email: toLoginEmail(id),
    password: secret
  })
  $('loginBtn').disabled = false
  if (error) {
    const unreachable = /fetch|network/i.test(error.message)
    showMessage(
      msg,
      unreachable
        ? 'Could not reach the server. Check your internet and try again.'
        : 'Wrong phone number or PIN.',
      true
    )
    return
  }
  $('loginSecret').value = ''
  await showApp(data.session)
}

async function logout() {
  await supabase.auth.signOut()
  if (refreshTimer) { clearInterval(refreshTimer); refreshTimer = null }
  currentUserId = null
  currentRole = null
  $('records').textContent = ''
  $('teacherList').textContent = ''
  $('flaggedList').textContent = ''
  $('appView').classList.add('hidden')
  $('dashView').classList.add('hidden')
  $('mainWrap').classList.remove('wide')
  $('loginView').classList.remove('hidden')
}

$('loginBtn').addEventListener('click', login)
$('loginSecret').addEventListener('keydown', (e) => { if (e.key === 'Enter') login() })
$('inBtn').addEventListener('click', () => record('in'))
$('outBtn').addEventListener('click', () => record('out'))
$('logoutBtn').addEventListener('click', logout)
$('dashLogoutBtn').addEventListener('click', logout)
$('refreshBtn').addEventListener('click', loadDashboard)

const { data: { session } } = await supabase.auth.getSession()
if (session) await showApp(session)