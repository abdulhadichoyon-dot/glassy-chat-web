import { createClient } from '@supabase/supabase-js'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../types/database'

type SupabaseConfiguration = { url: string; publishableKey: string }

const viteUrl = (import.meta.env.VITE_SUPABASE_URL ?? '').trim()
const viteKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '').trim()
const nextPublicUrl = (import.meta.env.NEXT_PUBLIC_SUPABASE_URL ?? '').trim()
const nextPublicKey = (
  import.meta.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  || import.meta.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  || ''
).trim()

const hasVitePair = Boolean(viteUrl && viteKey)
const hasNextPublicPair = Boolean(nextPublicUrl && nextPublicKey)

// Prefer a complete Vite pair. Otherwise reuse a complete existing public pair;
// never combine a URL and key from different naming schemes.
const configuration: SupabaseConfiguration | null = hasVitePair
  ? { url: viteUrl, publishableKey: viteKey }
  : hasNextPublicPair
    ? { url: nextPublicUrl, publishableKey: nextPublicKey }
    : null

function getConfigurationError(): string | null {
  if (!configuration) {
    return 'Supabase is not configured. Set either VITE_SUPABASE_URL with VITE_SUPABASE_PUBLISHABLE_KEY, or NEXT_PUBLIC_SUPABASE_URL with NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (or NEXT_PUBLIC_SUPABASE_ANON_KEY). The URL and key must come from the same pair; server-only variables are not used by this Vite app.'
  }

  try {
    const url = new URL(configuration.url)
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password) {
      return 'The Supabase URL is invalid. Provide an absolute HTTP(S) project URL without embedded credentials.'
    }
  } catch {
    return 'The Supabase URL is invalid. Provide an absolute HTTP(S) project URL.'
  }

  return null
}

export const supabaseConfigurationError = getConfigurationError()
export const isSupabaseConfigured = supabaseConfigurationError === null

let client: SupabaseClient<Database> | null = null

export function getSupabaseClient(): SupabaseClient<Database> {
  if (!configuration || supabaseConfigurationError) {
    throw new Error(supabaseConfigurationError ?? 'Supabase configuration is invalid.')
  }

  if (!client) {
    client = createClient<Database>(configuration.url, configuration.publishableKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
      realtime: { params: { eventsPerSecond: 10 } },
    })
  }

  return client
}
