// Presence checks and permission to step out. Save as js/presence.js
import { supabase } from './supabase.js'

const $ = (id) => document.getElementById(id)
const clock = (iso) => iso ? new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'Africa/Nairobi', hour: '2-digit', minute: '2-digit' }) : '-'
const midnight = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi' }).format(new Date()) + 'T00:00:00+03:00'
const where = () => new Promise((ok, no) => navigator.geolocation.getCurrentPosition(ok, () => no(new Error('Turn on location and try again.')), { enableHighAccuracy: true, timeout: 20000 }))

// front-camera photo, stored in the teacher's own private folder
async function selfie(userId) {
  let stream
  const video = document.createElement('video')
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false })
    video.className = 'cam'
    video.muted = true
    video.playsInline = true
    video.srcObject = stream
    $('prMsg').after(video)
    await video.play()
    await new Promise((done) => setTimeout(done, 1200))
    const scale = Math.min(1, 480 / Math.max(video.videoWidth, video.videoHeight))
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth * scale
    canvas.height = video.videoHeight * scale
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.6))
    if (!blob) throw new Error('No picture')
    const path = userId + '/' + Date.now() + '-presence.jpg'
    const { error } = await supabase.storage.from('selfies').upload(path, blob, { contentType: 'image/jpeg' })
    if (error) throw error
    return path
  } catch (err) {
    throw new Error('Could not take the photo. Allow the camera and try again. ' + err.message)
  } finally {
    stream?.getTracks().forEach((t) => t.stop())
    video.remove()
  }
}

async function answer(id) {
  try {
    const { data: { user } } = await supabase.auth.getUser()
    $('prMsg').textContent = 'Look at the camera...'
    const path = await selfie(user.id)
    $('prMsg').textContent = 'Getting your location...'
    const { coords } = await where()
    await run(supabase.rpc('answer_check', { p_id: id, p_lat: coords.latitude, p_lng: coords.longitude, p_selfie: path }), 'prMsg')
  } catch (err) { $('prMsg').textContent = err.message }
}

$('appView').querySelector('.card').insertAdjacentHTML('afterend', `
  <div class="card"><h2>Presence and stepping out</h2><ul id="prMine"></ul>
    <label for="prReason">Need to leave the compound? Give a short reason</label><input id="prReason" maxlength="100">
    <button id="prAsk">Ask permission</button><p id="prMsg" class="msg"></p></div>`)
$('dashView').querySelector('.grid').insertAdjacentHTML('afterend', `
  <div class="card"><h2>Who is out, and presence checks today</h2>
    <button id="prNow" class="secondary">Check everyone now</button>
    <p id="prErr" class="msg"></p><ul id="prAll"></ul></div>`)

async function run(promise, msg) {
  const { error } = await promise
  $(msg).textContent = error ? error.message : ''
  refresh()
}

function row(list, text, buttons = []) {
  const li = list.appendChild(document.createElement('li'))
  li.textContent = text + ' '
  for (const [label, action] of buttons) {
    const b = li.appendChild(document.createElement('button'))
    b.textContent = label
    b.className = 'small'
    b.addEventListener('click', async () => { b.disabled = true; await action(); b.disabled = false })
  }
}

// send the phone's location with an answer, a departure or a return
async function withLocation(fn, id, msg) {
  try {
    $(msg).textContent = 'Getting your location...'
    const { coords } = await where()
    await run(supabase.rpc(fn, { p_id: id, p_lat: coords.latitude, p_lng: coords.longitude }), msg)
  } catch (err) { $(msg).textContent = err.message }
}

async function refresh() {
  const teacher = !$('appView').classList.contains('hidden')
  const manager = !$('dashView').classList.contains('hidden')
  if (!teacher && !manager) return
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return
  let checks = supabase.from('presence_checks').select('*, profiles(full_name)').gte('asked_at', midnight()).order('id', { ascending: false })
  let exits = supabase.from('exits').select('*, profiles(full_name)').gte('asked_at', midnight()).order('id', { ascending: false })
  if (teacher) { checks = checks.eq('teacher_id', user.id); exits = exits.eq('teacher_id', user.id) }
  const [c, e, me] = await Promise.all([checks, exits, supabase.from('profiles').select('role').eq('id', user.id).single()])
  const list = $(teacher ? 'prMine' : 'prAll')
  list.textContent = c.error || e.error ? (c.error || e.error).message : ''
  const director = me.data?.role === 'director'

  ;(e.data || []).forEach((x) => {
    const who = teacher ? 'Your request' : x.profiles?.full_name
    const state = x.returned_at ? `left ${clock(x.left_at)}, back ${clock(x.returned_at)}`
      : x.left_at ? `OUT since ${clock(x.left_at)}` : x.status
    const buttons = []
    if (teacher && x.status === 'approved' && !x.returned_at) buttons.push([x.left_at ? 'I am back' : 'I am leaving', () => withLocation('move_exit', x.id, 'prMsg')])
    if (!teacher && director && x.status === 'pending') {
      for (const [label, status] of [['Approve', 'approved'], ['Refuse', 'refused']]) {
        buttons.push([label, () => run(supabase.from('exits').update({ status }).eq('id', x.id), 'prErr')])
      }
    }
    row(list, `${who}: ${x.reason} (${state})`, buttons)
  })

  ;(c.data || []).forEach((x) => {
    const open = !x.answered_at && Date.now() - new Date(x.asked_at) < 15 * 60000
    const result = x.answered_at ? (x.inside ? 'Confirmed at school' : `OUTSIDE school (${Math.round(x.distance_m)} m)`) + ' at ' + clock(x.answered_at)
      : open ? 'waiting' : 'No response'
    const who = teacher ? 'Presence check' : x.profiles?.full_name
    row(list, `${who} ${clock(x.asked_at)}: ${result}`, teacher && open ? [['I am at school', () => answer(x.id)]] : [])
    if (!teacher && x.selfie_path) {
      const li = list.lastElementChild
      supabase.storage.from('selfies').createSignedUrl(x.selfie_path, 600).then(({ data }) => {
        if (!data) return
        const link = Object.assign(document.createElement('a'), { href: data.signedUrl, target: '_blank', rel: 'noopener' })
        link.append(Object.assign(document.createElement('img'), { src: data.signedUrl, className: 'thumb', alt: 'Presence photo' }))
        li.append(link)
      })
    }
  })
}

$('prAsk').addEventListener('click', () => {
  const reason = $('prReason').value.trim()
  if (!reason) { $('prMsg').textContent = 'Type a reason first.'; return }
  $('prReason').value = ''
  run(supabase.from('exits').insert({ reason }), 'prMsg')
})
$('prNow').addEventListener('click', async () => {
  const { data, error } = await supabase.rpc('check_now')
  await refresh()
  $('prErr').textContent = error ? error.message : data
    ? data + ' teacher(s) asked.'
    : 'Nobody to check: no teacher has an accepted check-in today (or they have left or are on leave).'
})
new MutationObserver(refresh).observe($('welcome'), { childList: true })
new MutationObserver(refresh).observe($('updated'), { childList: true })
setInterval(refresh, 30000)