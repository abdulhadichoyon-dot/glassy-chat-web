import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import type { Session, User } from '@supabase/supabase-js'
import { getSupabaseClient, isSupabaseConfigured } from '../../lib/supabase'
import { getProfile } from '../../services/profile.service'
import type { Profile } from '../../types'

type AuthContextValue = { session: Session | null; user: User | null; profile: Profile | null; loading: boolean; profileLoading: boolean; refreshProfile: () => Promise<void>; signOut: () => Promise<void> }
const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)
  const [profileLoading, setProfileLoading] = useState(false)

  useEffect(() => {
    if (!isSupabaseConfigured) { setLoading(false); return }
    const supabase = getSupabaseClient()
    let alive = true
    let authEventSeen = false
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      authEventSeen = true
      if (!alive) return
      setSession(nextSession)
      if (!nextSession) setProfile(null)
    })
    supabase.auth.getSession().then(({ data, error }) => {
      if (error) console.error('Session restore failed:', error.message)
      if (alive) { if (!authEventSeen) setSession(data.session); setLoading(false) }
    }).catch((error: unknown) => {
      console.error('Session restore failed:', error)
      if (alive) setLoading(false)
    })
    return () => { alive = false; listener.subscription.unsubscribe() }
  }, [])

  useEffect(() => {
    let alive = true
    if (!session?.user) { setProfile(null); setProfileLoading(false); return }
    setProfileLoading(true)
    getProfile(session.user.id).then((next) => { if (alive) setProfile(next) })
      .catch((error: unknown) => { console.error('Profile load failed:', error); if (alive) setProfile(null) })
      .finally(() => { if (alive) setProfileLoading(false) })
    return () => { alive = false }
  }, [session?.user.id])

  const value = useMemo<AuthContextValue>(() => ({
    session, user: session?.user ?? null, profile, loading, profileLoading,
    refreshProfile: async () => { if (!session?.user) return; setProfile(await getProfile(session.user.id)) },
    signOut: async () => { const { error } = await getSupabaseClient().auth.signOut(); if (error) throw error; setProfile(null) },
  }), [session, profile, loading, profileLoading])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
export function useAuth() { const value = useContext(AuthContext); if (!value) throw new Error('useAuth must be used inside AuthProvider'); return value }
