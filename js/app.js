import { supabase } from './supabase.js'
import { renderSVG } from 'https://cdn.jsdelivr.net/npm/uqr@0.1.3/+esm'

// The public address of the site. QR codes point here, so it must be the live address,
// not localhost. Change it if the site ever moves.
const SITE_URL = 'https://shadrackomunyin7-spec.github.io/tumaini-attendance/'

const $ = (id) => document.getElementById(id)
const MANAGEMENT = ['director', 'deputy', 'dos']

let currentUserId = null
let currentRole = null
let refreshTimer = null
let currentProfile = null
let currentScanToken = null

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
  $('scanView').classList.add('hidden')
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
async function takeSelfie(videoId = 'cam') {
  const video = $(videoId)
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

function renderScans(rows) {
  const list = $('scanList')
  list.textContent = ''

  if (!rows.length) {
    list.appendChild(el('li', 'No lesson scans yet today.'))
    return
  }

  const labels = {
    ok: ['OK', 'ok'],
    approved: ['Approved', 'ok'],
    rejected: ['Rejected', 'off'],
    flagged: ['Flagged', 'warn']
  }

  rows.forEach((r) => {
    const who = r.profiles ? r.profiles.full_name : 'Unknown teacher'
    const room = r.rooms ? r.rooms.name : 'Unknown room'
    const what = r.kind === 'in' ? 'entered' : 'left'
    const badge = labels[r.status] || [r.status, 'off']

    const li = el('li')
    const top = el('div', undefined, 'line')
    top.append(el('strong', who + ' ' + what + ' ' + room), el('span', badge[0], 'badge ' + badge[1]))
    li.append(top)

    const away = (r.distance_m != null && r.flag_reason && r.flag_reason.includes('Outside'))
      ? ' (about ' + Math.round(r.distance_m) + ' m away)' : ''
    li.append(el('div', formatTime(r.scanned_at) + (r.flag_reason ? ' - ' + r.flag_reason + away : ''), 'muted'))

    if (r.selfie_path) {
      const info = el('div', undefined, 'info')
      info.append(thumb(r.selfie_path, 'Photo of ' + who))
      li.append(info)
    }

    if (r.status === 'flagged' && currentRole === 'director') {
      const actions = el('div', undefined, 'actions')
      const approve = el('button', 'Approve', 'small')
      const reject = el('button', 'Reject', 'small secondary')
      approve.addEventListener('click', () => decideScan(r.id, 'approved', actions))
      reject.addEventListener('click', () => decideScan(r.id, 'rejected', actions))
      actions.append(approve, reject)
      li.append(actions)
    }
    list.appendChild(li)
  })
}

async function decideScan(id, status, actions) {
  const buttons = actions.querySelectorAll('button')
  buttons.forEach((b) => { b.disabled = true })
  showMessage($('dashMsg'), '', true)

  const { data, error } = await supabase
    .from('lesson_scans').update({ status }).eq('id', id).select('id')

  if (error || !data || !data.length) {
    showMessage($('dashMsg'), 'Could not save the decision. ' + (error ? error.message : 'Only the Director can approve or reject.'), true)
    buttons.forEach((b) => { b.disabled = false })
    return
  }
  await loadDashboard()
}

const SCAN_COLUMNS = 'id, kind, scanned_at, status, flag_reason, distance_m, selfie_path, profiles(full_name), rooms(name)'

async function loadDashboard() {
  const startIso = startOfTodayNairobi().toISOString()

  const [teachersRes, todayRes, flaggedRes, scansTodayRes, scansFlaggedRes] = await Promise.all([
    supabase.from('profiles').select('id, full_name')
      .eq('role', 'teacher').eq('active', true).order('full_name'),
    supabase.from('gate_records').select('teacher_id, kind, recorded_at, status, selfie_path')
      .gte('recorded_at', startIso).order('recorded_at', { ascending: true }),
    supabase.from('gate_records')
      .select('id, kind, recorded_at, distance_m, flag_reason, selfie_path, profiles(full_name)')
      .eq('status', 'flagged').order('recorded_at', { ascending: false }).limit(30),
    supabase.from('lesson_scans').select(SCAN_COLUMNS)
      .gte('scanned_at', startIso).order('scanned_at', { ascending: false }).limit(80),
    supabase.from('lesson_scans').select(SCAN_COLUMNS)
      .eq('status', 'flagged').order('scanned_at', { ascending: false }).limit(30)
  ])

  const failed = teachersRes.error || todayRes.error || flaggedRes.error
  if (failed) {
    showMessage($('dashMsg'), 'Could not load the dashboard: ' + failed.message, true)
    return
  }

  showMessage($('dashMsg'), '', true)
  renderTeachers(teachersRes.data, todayRes.data)
  renderFlagged(flaggedRes.data)

  // lesson scans are optional here, so the rest of the dashboard still works without them
  const scansFailed = scansTodayRes.error || scansFlaggedRes.error
  let flaggedScans = 0
  if (scansFailed) {
    const list = $('scanList')
    list.textContent = ''
    list.appendChild(el('li', 'Lesson scans are not available yet: ' + scansFailed.message))
  } else {
    const merged = new Map()
    scansTodayRes.data.concat(scansFlaggedRes.data).forEach((r) => merged.set(r.id, r))
    const rows = Array.from(merged.values())
      .sort((a, b) => new Date(b.scanned_at) - new Date(a.scanned_at))
      .slice(0, 100)
    renderScans(rows)
    flaggedScans = scansFlaggedRes.data.length
  }

  $('statFlagged').textContent = flaggedRes.data.length + flaggedScans
  await fillThumbs()
  $('updated').textContent = 'Updated at ' + formatClock(new Date().toISOString())
}

async function showDashboard(profile) {
  $('loginView').classList.add('hidden')
  $('appView').classList.add('hidden')
  $('scanView').classList.add('hidden')
  $('dashView').classList.remove('hidden')
  $('mainWrap').classList.add('wide')
  $('dashWelcome').textContent = profile ? 'Welcome, ' + profile.full_name : 'Dashboard'
  $('addTeacherCard').classList.toggle('hidden', currentRole !== 'director')
  $('manageCard').classList.toggle('hidden', currentRole !== 'director')
  $('roomCard').classList.toggle('hidden', currentRole !== 'director')

  await loadDashboard()
  if (currentRole === 'director') {
    await loadManageList()
    await loadRooms()
  }
  if (refreshTimer) clearInterval(refreshTimer)
  refreshTimer = setInterval(loadDashboard, 60000)
}

// ---------- teacher accounts (Director only) ----------

// Call a server function and turn any failure into a plain message
async function callFunction(name, body) {
  const { data, error } = await supabase.functions.invoke(name, { body })
  if (!error) return { data }

  let reason = error.message
  if (error.name === 'FunctionsFetchError') {
    reason = 'Could not reach the server function. Check your internet, and that the function is deployed.'
  }
  try {
    if (error.context && typeof error.context.json === 'function') {
      const detail = await error.context.json()
      if (detail && detail.error) reason = detail.error
    }
  } catch (_err) {
    // keep the default message
  }
  return { error: reason }
}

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
  const res = await callFunction('create-teacher', {
    full_name, phone, pin, has_smartphone: $('newSmartphone').checked
  })
  $('addTeacherBtn').disabled = false

  if (res.error) {
    showMessage(msg, res.error, true)
    return
  }

  showMessage(msg, res.data.full_name + ' was added. They sign in with ' + res.data.phone + ' and the PIN you chose.', false)
  $('newName').value = ''
  $('newPhone').value = ''
  $('newPin').value = ''
  $('newSmartphone').checked = true
  await loadDashboard()
  await loadManageList()
}

function labeledInput(labelText, value, type) {
  const wrap = el('div')
  wrap.append(el('label', labelText))
  const input = document.createElement('input')
  input.type = type
  input.value = value
  input.autocomplete = 'off'
  wrap.append(input)
  return { wrap, input }
}

function manageRow(t) {
  const li = el('li')
  const top = el('div', undefined, 'line')
  top.append(
    el('strong', t.full_name),
    el('span', t.active ? 'Active' : 'Switched off', 'badge ' + (t.active ? 'ok' : 'off'))
  )
  li.append(top, el('div', t.phone || 'No phone number', 'muted'))

  const actions = el('div', undefined, 'actions')
  const editBtn = el('button', 'Edit', 'small secondary')
  const pinBtn = el('button', 'Reset PIN', 'small secondary')
  const activeBtn = el('button', t.active ? 'Switch off' : 'Switch on', 'small secondary')
  actions.append(editBtn, pinBtn, activeBtn)

  const panel = el('div', undefined, 'panel hidden')
  const note = el('p', undefined, 'msg')
  li.append(actions, panel, note)

  const closePanel = () => {
    panel.textContent = ''
    panel.classList.add('hidden')
  }
  const finish = async (text) => {
    showMessage($('manageMsg'), text, false)
    await loadManageList()
    await loadDashboard()
  }

  editBtn.addEventListener('click', () => {
    panel.textContent = ''
    panel.classList.remove('hidden')
    const nameField = labeledInput('Full name', t.full_name, 'text')
    const phoneField = labeledInput('Phone number', t.phone || '', 'tel')
    const save = el('button', 'Save', 'small')
    const cancel = el('button', 'Cancel', 'small secondary')
    panel.append(nameField.wrap, phoneField.wrap, save, cancel)
    cancel.addEventListener('click', closePanel)
    save.addEventListener('click', async () => {
      save.disabled = true
      showMessage(note, 'Saving...', false)
      const res = await callFunction('manage-teacher', {
        action: 'update',
        teacher_id: t.id,
        full_name: nameField.input.value,
        phone: phoneField.input.value
      })
      save.disabled = false
      if (res.error) { showMessage(note, res.error, true); return }
      await finish('Saved. ' + res.data.full_name + ' now signs in with ' + res.data.phone + '.')
    })
  })

  pinBtn.addEventListener('click', () => {
    panel.textContent = ''
    panel.classList.remove('hidden')
    const pinField = labeledInput('New 6-digit PIN', '', 'text')
    pinField.input.inputMode = 'numeric'
    pinField.input.maxLength = 6
    const save = el('button', 'Save PIN', 'small')
    const cancel = el('button', 'Cancel', 'small secondary')
    panel.append(pinField.wrap, save, cancel)
    cancel.addEventListener('click', closePanel)
    save.addEventListener('click', async () => {
      const pin = pinField.input.value.trim()
      if (!/^\d{6}$/.test(pin)) {
        showMessage(note, 'The PIN must be exactly 6 digits.', true)
        return
      }
      save.disabled = true
      showMessage(note, 'Saving...', false)
      const res = await callFunction('manage-teacher', {
        action: 'reset_pin', teacher_id: t.id, pin
      })
      save.disabled = false
      if (res.error) { showMessage(note, res.error, true); return }
      await finish('PIN changed for ' + res.data.full_name + '. Tell them the new PIN in person.')
    })
  })

  activeBtn.addEventListener('click', async () => {
    if (t.active && !window.confirm('Switch off ' + t.full_name + '? They will not be able to sign in. Their records stay.')) {
      return
    }
    activeBtn.disabled = true
    showMessage(note, 'Saving...', false)
    const res = await callFunction('manage-teacher', {
      action: 'set_active', teacher_id: t.id, active: !t.active
    })
    activeBtn.disabled = false
    if (res.error) { showMessage(note, res.error, true); return }
    await finish(res.data.full_name + (res.data.active ? ' is switched on again.' : ' is switched off and cannot sign in.'))
  })

  return li
}

async function loadManageList() {
  const list = $('manageList')
  const { data, error } = await supabase
    .from('profiles')
    .select('id, full_name, phone, active')
    .eq('role', 'teacher')
    .order('full_name')

  list.textContent = ''
  if (error) {
    list.appendChild(el('li', 'Could not load the teachers: ' + error.message))
    return
  }
  if (!data.length) {
    list.appendChild(el('li', 'No teachers added yet.'))
    return
  }
  data.forEach((t) => list.appendChild(manageRow(t)))
}

// ---------- classrooms and QR codes (Director) ----------

function printRoom(name, svg) {
  const old = document.getElementById('printSheet')
  if (old) old.remove()

  const sheet = el('div')
  sheet.id = 'printSheet'
  sheet.append(el('h1', name), el('p', 'Scan this code with your phone camera when you enter and when you leave this classroom.'))
  const qr = el('div')
  qr.innerHTML = svg
  sheet.append(qr)
  document.body.append(sheet)
  document.body.classList.add('printing')

  window.addEventListener('afterprint', () => {
    document.body.classList.remove('printing')
    sheet.remove()
  }, { once: true })
  window.print()
}

function roomRow(row) {
  const name = row.rooms ? row.rooms.name : 'Classroom'
  const svg = renderSVG(SITE_URL + '#scan=' + row.token, { ecc: 'M', border: 2 })

  const li = el('li')
  li.append(el('strong', name))

  const box = el('div', undefined, 'qrbox')
  const qr = el('div', undefined, 'qr')
  qr.innerHTML = svg
  const buttons = el('div', undefined, 'actions')
  const printBtn = el('button', 'Print', 'small')
  const renewBtn = el('button', 'New code', 'small secondary')
  buttons.append(printBtn, renewBtn)
  box.append(qr, buttons)
  li.append(box)

  printBtn.addEventListener('click', () => printRoom(name, svg))
  renewBtn.addEventListener('click', async () => {
    if (!window.confirm('Make a new code for ' + name + '? The code already printed will stop working.')) return
    renewBtn.disabled = true
    const { error } = await supabase.rpc('renew_room_token', { p_room_id: row.room_id })
    renewBtn.disabled = false
    if (error) { showMessage($('roomMsg'), error.message, true); return }
    showMessage($('roomMsg'), 'New code made for ' + name + '. Print it and replace the old one by the door.', false)
    await loadRooms()
  })
  return li
}

async function loadRooms() {
  const list = $('roomList')
  const { data, error } = await supabase.from('room_tokens').select('room_id, token, rooms(name)')

  list.textContent = ''
  if (error) {
    list.appendChild(el('li', 'Classrooms are not available yet: ' + error.message))
    return
  }
  if (!data.length) {
    list.appendChild(el('li', 'No classrooms yet. Add the first one above.'))
    return
  }
  data.sort((a, b) => {
    const an = a.rooms ? a.rooms.name : ''
    const bn = b.rooms ? b.rooms.name : ''
    return an.localeCompare(bn)
  })
  data.forEach((row) => list.appendChild(roomRow(row)))
}

async function addRoom() {
  const msg = $('roomMsg')
  const name = $('newRoom').value.trim()
  if (!name) {
    showMessage(msg, 'Type the classroom name first.', true)
    return
  }
  $('addRoomBtn').disabled = true
  const { error } = await supabase.rpc('add_room', { p_name: name })
  $('addRoomBtn').disabled = false
  if (error) {
    const duplicate = /duplicate/i.test(error.message)
    showMessage(msg, duplicate ? 'A classroom with that name already exists.' : error.message, true)
    return
  }
  $('newRoom').value = ''
  showMessage(msg, name + ' was added. Print its QR code and stick it by the door.', false)
  await loadRooms()
}

// ---------- lesson scan (teacher) ----------

// A classroom QR code opens the site with #scan=<code> on the end
function scanTokenFromHash() {
  const m = /^#scan=([0-9a-f]{32})$/i.exec(window.location.hash)
  return m ? m[1].toLowerCase() : null
}

function leaveScanView() {
  window.history.replaceState(null, '', window.location.pathname + window.location.search)
  currentScanToken = null
}

function setScanBusy(busy) {
  $('scanInBtn').disabled = busy
  $('scanOutBtn').disabled = busy
}

async function loadScanRecords() {
  const list = $('scanRecords')
  list.textContent = ''
  const { data, error } = await supabase
    .from('lesson_scans')
    .select('kind, scanned_at, status, flag_reason, rooms(name)')
    .eq('teacher_id', currentUserId)
    .order('scanned_at', { ascending: false })
    .limit(6)

  const addLine = (text) => list.appendChild(el('li', text))
  if (error) { addLine('Could not load scans: ' + error.message); return }
  if (!data.length) { addLine('No classroom scans yet.'); return }

  data.forEach((r) => {
    const room = r.rooms ? r.rooms.name : 'a classroom'
    const what = r.kind === 'in' ? 'Entered ' : 'Left '
    const flag = r.status === 'flagged' ? ' - FLAGGED: ' + (r.flag_reason || 'needs review') : ''
    addLine(what + room + ' - ' + formatTime(r.scanned_at) + flag)
  })
}

async function showScanView(token) {
  currentScanToken = token
  $('loginView').classList.add('hidden')
  $('appView').classList.add('hidden')
  $('dashView').classList.add('hidden')
  $('scanView').classList.remove('hidden')
  $('mainWrap').classList.remove('wide')
  showMessage($('scanMsg'), '', false)
  $('scanTitle').textContent = 'Checking the classroom code...'
  setScanBusy(true)

  const { data: roomName, error } = await supabase.rpc('room_name_for_token', { p_token: token })
  if (error || !roomName) {
    $('scanTitle').textContent = 'Classroom code not recognised'
    showMessage($('scanMsg'), 'This code is not valid. It may have been replaced. Ask the Director for the new one.', true)
    await loadScanRecords()
    return
  }
  $('scanTitle').textContent = roomName
  setScanBusy(false)
  await loadScanRecords()
}

async function recordScan(kind) {
  const msg = $('scanMsg')
  setScanBusy(true)
  selfieProblem = ''
  try {
    showMessage(msg, 'Look at the camera. A photo is being taken...', false)
    const photo = await takeSelfie('scanCam')

    showMessage(msg, 'Getting your location... this can take up to 40 seconds.', false)
    const pos = await getPosition()

    const selfiePath = await uploadSelfie(photo, 'lesson-' + kind)

    const { data, error } = await supabase.rpc('record_lesson_scan', {
      p_token: currentScanToken,
      p_kind: kind,
      p_lat: pos.coords.latitude,
      p_lng: pos.coords.longitude,
      p_accuracy: pos.coords.accuracy,
      p_selfie_path: selfiePath
    })
    if (error) throw new Error(error.message)

    const rec = Array.isArray(data) ? data[0] : data
    const room = $('scanTitle').textContent
    const label = (kind === 'in' ? 'Entered ' : 'Left ') + room
    if (rec.status === 'ok') {
      showMessage(msg, label + ' at ' + formatTime(rec.scanned_at) + '. Photo and location saved.', false)
    } else {
      const why = selfieProblem ? ' Reason: ' + selfieProblem : ''
      showMessage(msg, label + ', but flagged: ' + (rec.flag_reason || 'needs review') + '.' + why + ' The Director will review it.', true)
    }
    await loadScanRecords()
  } catch (err) {
    showMessage(msg, err.message, true)
  } finally {
    setScanBusy(false)
  }
}

// ---------- sign in / out ----------

async function showApp(session) {
  currentUserId = session.user.id
  const { data: profile } = await supabase
    .from('profiles').select('full_name, role').eq('id', currentUserId).maybeSingle()

  currentProfile = profile
  currentRole = profile ? profile.role : 'teacher'
  const token = scanTokenFromHash()

  if (MANAGEMENT.includes(currentRole)) {
    if (token) leaveScanView()
    await showDashboard(profile)
  } else if (token) {
    await showScanView(token)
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
    const switchedOff = /banned/i.test(error.message)
    let text = 'Wrong phone number or PIN.'
    if (unreachable) text = 'Could not reach the server. Check your internet and try again.'
    if (switchedOff) text = 'This account has been switched off. Contact the Director.'
    showMessage(msg, text, true)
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
  $('manageCard').classList.add('hidden')
  $('manageList').textContent = ''
  $('roomCard').classList.add('hidden')
  $('roomList').textContent = ''
  $('scanList').textContent = ''
  $('scanView').classList.add('hidden')
  currentProfile = null
  currentScanToken = null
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
$('addRoomBtn').addEventListener('click', addRoom)
$('scanInBtn').addEventListener('click', () => recordScan('in'))
$('scanOutBtn').addEventListener('click', () => recordScan('out'))
$('scanLogoutBtn').addEventListener('click', logout)
$('scanBackBtn').addEventListener('click', async () => {
  leaveScanView()
  await showTeacherView(currentProfile)
})

const { data: { session } } = await supabase.auth.getSession()
if (session) await showApp(session)