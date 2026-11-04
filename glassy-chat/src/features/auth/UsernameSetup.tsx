import { useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowRight, Check } from 'lucide-react'
import { useAuth } from './AuthProvider'
import { saveProfile } from '../../services/profile.service'

export function UsernameSetup() {
  const { user, refreshProfile } = useAuth()
  const [username, setUsername] = useState('')
  const [displayName, setDisplayName] = useState(user?.user_metadata?.full_name || user?.user_metadata?.name || '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!user) return
    setBusy(true)
    setError('')
    try {
      await saveProfile(user.id, username, displayName)
      await refreshProfile()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save your profile. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="setup-shell">
      <section className="setup-card" aria-labelledby="setup-heading">
        <div className="brand-lockup">
          <div className="brand-mark"><img src="/iconsax/iconsax-ai-commentary-4a1ec5ec3987-.svg" alt="" /></div>
          <span className="brand-word">glassy<span className="brand-light">chat</span></span>
        </div>
        <div className="setup-step">01 <span /> YOUR IDENTITY</div>
        <h1 id="setup-heading">Make it <em>yours.</em></h1>
        <p className="muted">Choose a username people can find you by. You can change your display name any time.</p>

        <form onSubmit={submit} className="setup-form">
          <label htmlFor="setup-display-name">Display name
            <input id="setup-display-name" value={displayName} onChange={(event) => setDisplayName(event.target.value)} maxLength={50} placeholder="How should we call you?" autoComplete="name" />
          </label>
          <label htmlFor="setup-username">Username
            <div className="username-input">
              <span aria-hidden="true">@</span>
              <input id="setup-username" value={username} onChange={(event) => setUsername(event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))} minLength={3} maxLength={24} placeholder="yourname" autoComplete="username" required />
            </div>
            <small>3–24 characters · letters, numbers, underscores</small>
          </label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="primary-button pill-action" disabled={busy || username.length < 3} type="submit"><span className="pill-action-content">
            {busy ? 'Saving profile…' : <>Continue <ArrowRight size={17} /></>}
          </span></button>
        </form>

        <div className="setup-assurance"><Check size={15} /> Your profile is visible to signed-in Glassy Chat users.</div>
      </section>
    </main>
  )
}
