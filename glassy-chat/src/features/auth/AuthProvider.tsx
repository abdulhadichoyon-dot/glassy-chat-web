import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import type { Session, User } from '@supabase/supabase-js'
import { getSupabaseClient, isSupabaseConfigured } from '../../lib/supabase'
import { getProfile } from '../../services/profile.service'
import type { Profile } from '../../types'

type AuthContextValue = {
  session: Session | null
  user: User | null
  profile: Profile | null
  loading: boolean
  profileLoading: boolean
  profileError: string | null
  refreshProfile: () => Promise<void>
  reloadProfile: () => void
  signOut: () => Promise<void>
}
const AuthContext = createContext<AuthContextValue | null>(null)

// Tracks which user the current `profile` value belongs to, so route guards never
// see a signed-in session with an unresolved profile and bounce to onboarding.
type ProfileState = { userId: string | null; status: 'idle' | 'loading' | 'ready' | 'error' }

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [profileState, setProfileState] = useState<ProfileState>({ userId: null, status: 'idle' })
  const [profileError, setProfileError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [reloadToken, setReloadToken] = useState(0)

  const sessionUserId = session?.user?.id ?? null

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
    if (!sessionUserId) {
      setProfile(null)
      setProfileError(null)
      setProfileState({ userId: null, status: 'idle' })
      return
    }
    setProfileState({ userId: sessionUserId, status: 'loading' })
    setProfileError(null)
    getProfile(sessionUserId)
      .then((next) => {
        if (!alive) return
        setProfile(next)
        setProfileState({ userId: sessionUserId, status: 'ready' })
      })
      .catch((error: unknown) => {
        if (!alive) return
        // A failed fetch is not the same as "no profile": surface it instead of
        // sending an already-onboarded user back through username setup.
        console.error('Profile load failed:', error)
        setProfile(null)
        setProfileError(error instanceof Error ? error.message : 'Could not load your profile.')
        setProfileState({ userId: sessionUserId, status: 'error' })
      })
    return () => { alive = false }
  }, [sessionUserId, reloadToken])

  const profileLoading = Boolean(sessionUserId) && !(
    profileState.userId === sessionUserId &&
    (profileState.status === 'ready' || profileState.status === 'error')
  )

  const refreshProfile = useCallback(async () => {
    if (!sessionUserId) return
    const next = await getProfile(sessionUserId)
    setProfile(next)
    setProfileError(null)
    setProfileState({ userId: sessionUserId, status: 'ready' })
  }, [sessionUserId])

  const reloadProfile = useCallback(() => { setReloadToken((token) => token + 1) }, [])

  const value = useMemo<AuthContextValue>(() => ({
    session, user: session?.user ?? null, profile, loading, profileLoading, profileError,
    refreshProfile, reloadProfile,
    signOut: async () => {
      const { error } = await getSupabaseClient().auth.signOut()
      if (error) throw error
      setProfile(null)
      setProfileError(null)
      setProfileState({ userId: null, status: 'idle' })
    },
  }), [session, profile, loading, profileLoading, profileError, refreshProfile, reloadProfile])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
export function useAuth() { const value = useContext(AuthContext); if (!value) throw new Error('useAuth must be used inside AuthProvider'); return value }
