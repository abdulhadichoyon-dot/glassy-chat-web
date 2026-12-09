import { getSupabaseClient } from '../lib/supabase'
import type { Profile } from '../types'

export async function getProfile(userId: string) {
  const supabase = getSupabaseClient()
  const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle()
  if (error) throw error
  return data as Profile | null
}
export async function saveProfile(userId: string, username: string, displayName: string) {
  const supabase = getSupabaseClient()
  const clean = username.trim().toLowerCase()
  if (!/^[a-z0-9_]{3,24}$/.test(clean)) throw new Error('Username must be 3–24 characters: letters, numbers, and underscores only.')
  const name = displayName.trim() || clean

  // If the profile already exists (for example the insert succeeded but the
  // response was lost), treat onboarding as complete instead of failing on the
  // primary key and reporting a misleading "username taken" error.
  const { data: existing, error: existingError } = await supabase.from('profiles').select('id').eq('id', userId).maybeSingle()
  if (existingError) throw existingError
  if (existing) {
    const { data: updated, error: updateError } = await supabase.from('profiles').update({ display_name: name }).eq('id', userId).select().single()
    if (updateError) throw updateError
    return updated as Profile
  }

  const { data, error } = await supabase.from('profiles').insert({ id: userId, username: clean, display_name: name }).select().single()
  if (error) {
    // Only a username conflict is a username problem; other unique violations are not.
    if (error.code === '23505' && /username/i.test(`${error.message} ${error.details ?? ''}`)) {
      throw new Error('That username is already taken. Try another one.')
    }
    throw error
  }
  return data as Profile
}
export async function searchProfiles(query: string, currentUserId: string) {
  const supabase = getSupabaseClient()
  const term = query.trim().replace(/^@+/, '').replace(/[,%()]/g, '')
  if (term.length < 2) return []
  // Escape ILIKE metacharacters so user input cannot broaden the query.
  const escapedTerm = term.replace(/[\\%_*]/g, (character) => `\\${character}`)
  const { data, error } = await supabase.from('profiles').select('*').neq('id', currentUserId)
    .or(`username.ilike.%${escapedTerm}%,display_name.ilike.%${escapedTerm}%`).order('username').limit(20)
  if (error) throw error
  return (data ?? []) as Profile[]
}
export async function updateProfile(userId: string, values: Pick<Profile,'display_name'|'bio'>) {
  const supabase = getSupabaseClient()
  const displayName = values.display_name.trim()
  const bio = values.bio.trim()
  if (!displayName || displayName.length > 50) throw new Error('Display name must be between 1 and 50 characters.')
  if (bio.length > 160) throw new Error('Bio must be 160 characters or fewer.')
  const { data, error } = await supabase.from('profiles').update({ display_name: displayName, bio }).eq('id', userId).select().single()
  if (error) throw error
  return data as Profile
}
export async function uploadAvatar(userId: string, file: File) {
  const supabase = getSupabaseClient()
  const allowed = ['image/jpeg','image/png','image/webp','image/avif']
  if (!allowed.includes(file.type)) throw new Error('Choose a JPG, PNG, WebP, or AVIF image.')
  if (file.size > 5 * 1024 * 1024) throw new Error('Avatar must be smaller than 5 MB.')
  const extByType: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'avif' }
  const ext = extByType[file.type]
  const path = `${userId}/${crypto.randomUUID()}.${ext}`
  const { error: uploadError } = await supabase.storage.from('avatars').upload(path, file, { contentType: file.type, upsert: false, cacheControl: '3600' })
  if (uploadError) throw uploadError
  const { data } = supabase.storage.from('avatars').getPublicUrl(path)
  const { error: updateError } = await supabase.from('profiles').update({ avatar_url: data.publicUrl }).eq('id', userId)
  if (updateError) {
    const { error: cleanupError } = await supabase.storage.from('avatars').remove([path])
    if (cleanupError) console.error('Could not remove unreferenced avatar upload:', cleanupError.message)
    throw updateError
  }
  return data.publicUrl
}
