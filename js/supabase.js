import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm'

const SUPABASE_URL = 'https://qfvjcazlmasxhhroxcmh.supabase.co'
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_d0klMqtPeuMHGDUbWqNK-w_QvE5nqu8'

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY)