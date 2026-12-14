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

let selfieProblem = ''

function cameraReason(err) {
  const name = err && err.name
  if (name === 'NotAllowedError') return 'Camera permission was refused. Allow the camera for this page.'
  if (name === 'NotFoundError') return 'No camera was found on this device.'
  if (name === 'NotReadableError') return 'The camera is being used by another app.'
  return 'Camera error' + (name ? ' (' + name + ')' : '')
}

// Take a small selfie from the front camera. Returns a JPEG blob, or null.
async function takeSelfie() {
  const video = $('cam')
  let stream = null
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      selfieProblem = 'This browser cannot use the camera here (the page must be https or localhost).'
      return null
    }
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 640 } },
      audio: false
    })
    video.muted = true
    video.srcObject = stream
    video.classList.remove('hidden')
    await video.play()
    await new Promise((resolve) => setTimeout(resolve, 1200)) // let the camera adjust

    const w = video.videoWidth
    const h = video.videoHeight
    if (!w || !h) {
      selfieProblem = 'The camera opened but gave no picture.'
      return null
    }

    const scale = Math.min(1, 480 / Math.max(w, h))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(w * scale)
    canvas.height = Math.round(h * scale)
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.6))
    if (!blob) selfieProblem = 'Could not make the photo file.'
    return blob
  } catch (err) {
    selfieProblem = cameraReason(err)
    return null
  } finally {
    if (stream) stream.getTracks().forEach((t) => t.stop())
    video.srcObject = null
    video.classList.add('hidden')
  }
}

async function uploadSelfie(blob, kind) {
  if (!blob) return null
  const path = currentUserId + '/' + Date.now() + '-' + kind + '.jpg'
  const { error } = await supabase.storage
    .from('selfies')
    .upload(path, blob, { contentType: 'image/jpeg', upsert: false })
  if (error) {
    selfieProblem = 'Photo upload failed: ' + error.message
    return null
  }
  return path
}

async function record(kind) {
  const msg = $('actionMsg')
  setBusy(true)
  selfieProblem = ''
  try {
    showMessage(msg, 'Look at the camera. A photo is being taken...', false)
    const photo = await takeSelfie()

    showMessage(msg, 'Getting your location... this can take up to 40 seconds.', false)
    const pos = await getPosition()

    const selfiePath = await uploadSelfie(photo, kind)

    const { data, error } = await supabase.rpc('record_gate', {
      p_kind: kind,
      p_lat: pos.coords.latitude,
      p_lng: pos.coords.longitude,
      p_accuracy: pos.coords.accuracy,
      p_selfie_path: selfiePath
    })
    if (error) throw new Error(error.message)

    const rec = Array.isArray(data) ? data[0] : data
    const label = kind === 'in' ? 'Checked in' : 'Checked out'
    if (rec.status === 'ok') {
      showMessage(msg, label + ' at ' + formatTime(rec.recorded_at) + '. Photo and location saved.', false)
    } else {
      const away = (!rec.inside_school && rec.distance_m != null)
        ? ' (about ' + Math.round(rec.distance_m) + ' m from school)' : ''
      const why = selfieProblem ? ' Reason: ' + selfieProblem : ''
      showMessage(msg, label + ', but flagged: ' + (rec.flag_reason || 'needs review') + away + '.' + why + ' The Director will review it.', true)
    }
    await loadRecords()
  } catch (err) {
    showMessage(msg, err.message, true)
  } finally {
    setBusy(false)
  }
}

// ---------- director dashboard ----------

function thumb(path, label) {
  const img = document.createElement('img')
  img.className = 'thumb'
  img.alt = label
  img.dataset.path = path
  return img
}

// Fetch short-lived private links for every selfie on screen, in one request
async function fillThumbs() {
  const imgs = Array.from(document.querySelectorAll('img[data-path]'))
  const paths = Array.from(new Set(imgs.map((i) => i.dataset.path)))
  if (!paths.length) return

  const { data, error } = await supabase.storage.from('selfies').createSignedUrls(paths, 600)
  if (error || !data) return

  const urls = new Map()
  data.forEach((d) => { if (d.signedUrl) urls.set(d.path, d.signedUrl) })

  imgs.forEach((img) => {
    const url = urls.get(img.dataset.path)
    if (!url) return
    img.src = url
    img.addEventListener('click', () => window.open(url, '_blank', 'noopener'))
  })
}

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

    const info = el('div', undefined, 'info')
    if (firstIn && firstIn.selfie_path) info.append(thumb(firstIn.selfie_path, 'Check-in photo of ' + t.full_name))
    if (lastOut && lastOut.selfie_path) info.append(thumb(lastOut.selfie_path, 'Check-out photo of ' + t.full_name))
    if (times.length) info.append(el('span', times.join('  -  '), 'muted'))
    if (info.childNodes.length) li.append(info)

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

    if (r.selfie_path) {
      const info = el('div', undefined, 'info')
      info.append(thumb(r.selfie_path, 'Photo of ' + who))
      li.append(info)
    }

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
    supabase.from('gate_records').select('teacher_id, kind, recorded_at, status, selfie_path')
      .gte('recorded_at', startIso).order('recorded_at', { ascending: true }),
    supabase.from('gate_records')
      .select('id, kind, recorded_at, distance_m, flag_reason, selfie_path, profiles(full_name)')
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
  await fillThumbs()
  $('updated').textContent = 'Updated at ' + formatClock(new Date().toISOString())
}

async function showDashboard(profile) {
  $('loginView').classList.add('hidden')
  $('appView').classList.add('hidden')
  $('dashView').classList.remove('hidden')
  $('mainWrap').classList.add('wide')
  $('dashWelcome').textContent = profile ? 'Welcome, ' + profile.full_name : 'Dashboard'
  $('addTeacherCard').classList.toggle('hidden', currentRole !== 'director')

  await loadDashboard()
  if (refreshTimer) clearInterval(refreshTimer)
  refreshTimer = setInterval(loadDashboard, 60000)
}

// ---------- add a teacher (Director only) ----------

async function addTeacher() {
  const msg = $('addMsg')
  const full_name = $('newName').value.trim()
  const phone = $('newPhone').value.trim()
  const pin = $('newPin').value.trim()

  if (!full_name || !phone || !pin) {
    showMessage(msg, 'Fill in the name, the phone number and the PIN.', true)
    return
  }
  if (!/^\d{6}$/.test(pin)) {
    showMessage(msg, 'The PIN must be exactly 6 digits.', true)
    return
  }

  $('addTeacherBtn').disabled = true
  showMessage(msg, 'Creating the account...', false)

  const { data, error } = await supabase.functions.invoke('create-teacher', {
    body: { full_name, phone, pin, has_smartphone: $('newSmartphone').checked }
  })
  $('addTeacherBtn').disabled = false

  if (error) {
    let reason = error.message
    if (error.name === 'FunctionsFetchError') {
      reason = 'Could not reach the server function. Check your internet, and that the function is deployed.'
    }
    try {
      if (error.context && typeof error.context.json === 'function') {
        const body = await error.context.json()
        if (body && body.error) reason = body.error
      }
    } catch (_err) {
      // keep the default message
    }
    showMessage(msg, reason, true)
    return
  }

  showMessage(msg, data.full_name + ' was added. They sign in with ' + data.phone + ' and the PIN you chose.', false)
  $('newName').value = ''
  $('newPhone').value = ''
  $('newPin').value = ''
  $('newSmartphone').checked = true
  await loadDashboard()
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
  $('addTeacherCard').classList.add('hidden')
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
$('addTeacherBtn').addEventListener('click', addTeacher)

const { data: { session } } = await supabase.auth.getSession()
if (session) await showApp(session)