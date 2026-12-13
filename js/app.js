import { supabase } from './supabase.js'

const $ = (id) => document.getElementById(id)
let currentUserId = null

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

function formatTime(iso) {
  return new Date(iso).toLocaleString('en-KE', {
    timeZone: 'Africa/Nairobi',
    weekday: 'short', day: 'numeric', month: 'short',
    hour: '2-digit', minute: '2-digit'
  })
}

function setBusy(busy) {
  $('inBtn').disabled = busy
  $('outBtn').disabled = busy
}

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

async function loadRecords() {
  const list = $('records')
  list.textContent = ''
  const { data, error } = await supabase
    .from('gate_records')
    .select('kind, recorded_at, inside_school, status, flag_reason')
    .eq('teacher_id', currentUserId)
    .order('recorded_at', { ascending: false })
    .limit(8)

  const addLine = (text) => {
    const li = document.createElement('li')
    li.textContent = text
    list.appendChild(li)
  }

  if (error) { addLine('Could not load records: ' + error.message); return }
  if (!data.length) { addLine('No records yet.'); return }

  data.forEach((r) => {
    const what = r.kind === 'in' ? 'Checked in' : 'Checked out'
    const where = r.inside_school ? 'inside school' : 'FLAGGED: ' + (r.flag_reason || 'outside school')
    addLine(what + ' - ' + formatTime(r.recorded_at) + ' - ' + where)
  })
}

async function showApp(session) {
  currentUserId = session.user.id
  $('loginView').classList.add('hidden')
  $('appView').classList.remove('hidden')
  showMessage($('actionMsg'), '', false)

  const { data: profile } = await supabase
    .from('profiles').select('full_name').eq('id', currentUserId).maybeSingle()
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
  currentUserId = null
  $('records').textContent = ''
  $('appView').classList.add('hidden')
  $('loginView').classList.remove('hidden')
}

$('loginBtn').addEventListener('click', login)
$('loginSecret').addEventListener('keydown', (e) => { if (e.key === 'Enter') login() })
$('inBtn').addEventListener('click', () => record('in'))
$('outBtn').addEventListener('click', () => record('out'))
$('logoutBtn').addEventListener('click', logout)

const { data: { session } } = await supabase.auth.getSession()
if (session) await showApp(session)