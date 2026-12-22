// Edge Function: manage-teacher
// Only the Director can call it. Actions: reset_pin, set_active, update.
// The secret key never leaves Supabase: it is read from the function's own settings.

import { createClient } from 'npm:@supabase/supabase-js@2.120.0'

// Websites allowed to call this function
const ALLOWED_ORIGINS = [
  'https://shadrackomunyin7-spec.github.io',
  'http://localhost:5500',
  'http://127.0.0.1:5500',
  'http://localhost:8000',
  'http://127.0.0.1:8000',
]

const WEAK_PINS = ['123456', '654321', '012345', '123123', '121212']
const SWITCHED_OFF = '876000h' // about 100 years

function corsHeaders(origin: string | null) {
  const allowed = origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0]
  return {
    'Access-Control-Allow-Origin': allowed,
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  }
}

function reply(body: unknown, status: number, origin: string | null) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(origin), 'Content-Type': 'application/json' },
  })
}

// Newer projects store the secret key in SUPABASE_SECRET_KEYS; older ones use the service role key
function adminKey(): string {
  const keys = Deno.env.get('SUPABASE_SECRET_KEYS')
  if (keys) {
    try {
      const parsed = JSON.parse(keys)
      if (parsed.default) return parsed.default
    } catch (_err) {
      // fall back below
    }
  }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
}

// Kenyan mobile numbers: 07xxxxxxxx or 01xxxxxxxx (also accepts +254 and 254 forms)
function normalisePhone(input: unknown): string | null {
  let digits = String(input ?? '').replace(/\D/g, '')
  if (digits.startsWith('254') && digits.length === 12) digits = '0' + digits.slice(3)
  else if (digits.length === 9) digits = '0' + digits
  return /^0[17]\d{8}$/.test(digits) ? digits : null
}

function pinIsOk(pin: string): boolean {
  return /^\d{6}$/.test(pin) && !/^(\d)\1{5}$/.test(pin) && !WEAK_PINS.includes(pin)
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('origin')

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders(origin) })
  }
  if (req.method !== 'POST') {
    return reply({ error: 'Use POST.' }, 405, origin)
  }

  const url = Deno.env.get('SUPABASE_URL') ?? ''
  const key = adminKey()
  if (!url || !key) {
    return reply({ error: 'The server is not set up yet (missing keys).' }, 500, origin)
  }
  const admin = createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  // 1. Who is calling? It must be the Director.
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!token) return reply({ error: 'Not signed in.' }, 401, origin)

  const { data: caller, error: callerError } = await admin.auth.getUser(token)
  if (callerError || !caller || !caller.user) {
    return reply({ error: 'Not signed in.' }, 401, origin)
  }

  const { data: callerProfile } = await admin
    .from('profiles')
    .select('role, active')
    .eq('id', caller.user.id)
    .maybeSingle()

  if (!callerProfile || callerProfile.role !== 'director' || !callerProfile.active) {
    return reply({ error: 'Only the Director can manage teachers.' }, 403, origin)
  }

  // 2. Read the request
  // deno-lint-ignore no-explicit-any
  let body: any
  try {
    body = await req.json()
  } catch (_err) {
    return reply({ error: 'Bad request.' }, 400, origin)
  }

  const action = String(body.action ?? '')
  const teacherId = String(body.teacher_id ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(teacherId)) {
    return reply({ error: 'Bad request.' }, 400, origin)
  }

  // 3. The person being changed must be a teacher (never the Director)
  const { data: target } = await admin
    .from('profiles')
    .select('id, role, full_name, phone, active')
    .eq('id', teacherId)
    .maybeSingle()
  if (!target || target.role !== 'teacher') {
    return reply({ error: 'Teacher not found.' }, 404, origin)
  }

  // ---- reset a forgotten PIN ----
  if (action === 'reset_pin') {
    const pin = String(body.pin ?? '')
    if (!pinIsOk(pin)) {
      return reply({ error: 'The PIN must be 6 digits and not too easy to guess (like 123456 or 111111).' }, 400, origin)
    }
    const { error } = await admin.auth.admin.updateUserById(teacherId, { password: pin })
    if (error) {
      return reply({ error: 'Could not change the PIN. ' + error.message }, 400, origin)
    }
    return reply({ ok: true, full_name: target.full_name }, 200, origin)
  }

  // ---- switch a teacher off (cannot sign in) or on again ----
  if (action === 'set_active') {
    const active = body.active === true
    const { error: authError } = await admin.auth.admin.updateUserById(teacherId, {
      ban_duration: active ? 'none' : SWITCHED_OFF,
    })
    if (authError) {
      return reply({ error: 'Could not change the account. ' + authError.message }, 400, origin)
    }
    const { error: profileError } = await admin
      .from('profiles')
      .update({ active })
      .eq('id', teacherId)
    if (profileError) {
      // put the sign-in state back as it was
      await admin.auth.admin.updateUserById(teacherId, {
        ban_duration: target.active ? 'none' : SWITCHED_OFF,
      })
      return reply({ error: 'Could not save the change. ' + profileError.message }, 500, origin)
    }
    return reply({ ok: true, full_name: target.full_name, active }, 200, origin)
  }

  // ---- change name or phone number ----
  if (action === 'update') {
    const fullName = String(body.full_name ?? '').trim().replace(/\s+/g, ' ')
    const phone = normalisePhone(body.phone)
    if (fullName.length < 2 || fullName.length > 80) {
      return reply({ error: "Enter the teacher's full name." }, 400, origin)
    }
    if (!phone) {
      return reply({ error: 'Enter a Kenyan phone number, like 0712345678.' }, 400, origin)
    }

    const phoneChanged = phone !== target.phone
    if (phoneChanged) {
      const { data: clash } = await admin
        .from('profiles')
        .select('id')
        .eq('phone', phone)
        .neq('id', teacherId)
        .maybeSingle()
      if (clash) {
        return reply({ error: 'That phone number is already registered.' }, 409, origin)
      }
      // the login name is built from the phone number, so it changes too
      const { error: emailError } = await admin.auth.admin.updateUserById(teacherId, {
        email: phone + '@teachers.example.com',
        email_confirm: true,
      })
      if (emailError) {
        return reply({ error: 'Could not change the phone number. ' + emailError.message }, 400, origin)
      }
    }

    const { error: profileError } = await admin
      .from('profiles')
      .update({ full_name: fullName, phone })
      .eq('id', teacherId)
    if (profileError) {
      if (phoneChanged && target.phone) {
        await admin.auth.admin.updateUserById(teacherId, {
          email: target.phone + '@teachers.example.com',
          email_confirm: true,
        })
      }
      return reply({ error: 'Could not save the change. ' + profileError.message }, 500, origin)
    }
    return reply({ ok: true, full_name: fullName, phone }, 200, origin)
  }

  return reply({ error: 'Unknown action.' }, 400, origin)
})