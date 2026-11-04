import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Camera, Check, LogOut, Save, X } from 'lucide-react'
import { useAuth } from '../auth/AuthProvider'
import { updateProfile, uploadAvatar } from '../../services/profile.service'
import { Avatar } from '../../components/Avatar'

export function SettingsPanel({ onClose }: { onClose: () => void }) {
  const { user, profile, refreshProfile, signOut } = useAuth()
  const [displayName, setDisplayName] = useState(profile?.display_name ?? '')
  const [bio, setBio] = useState(profile?.bio ?? '')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [logoutBusy, setLogoutBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!user) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await updateProfile(user.id, { display_name: displayName.trim(), bio: bio.trim() })
      await refreshProfile()
      setNotice('Your profile has been updated.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save changes.')
    } finally {
      setBusy(false)
    }
  }

  async function logout() {
    setLogoutBusy(true)
    setError('')
    try {
      await signOut()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not sign out. Try again.')
    } finally {
      setLogoutBusy(false)
    }
  }

  async function avatarChange(file?: File) {
    if (!file || !user) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await uploadAvatar(user.id, file)
      await refreshProfile()
      setNotice('Profile photo updated.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Avatar upload failed.')
    } finally {
      setBusy(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const displayLabel = profile?.display_name || profile?.username || 'You'

  return (
    <div className="overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section className="settings-dialog" role="dialog" aria-modal="true" aria-labelledby="settings-heading">
        <header className="dialog-header">
          <div><span className="eyebrow">YOUR ACCOUNT</span><h2 id="settings-heading">Settings.</h2></div>
          <button className="icon-button" onClick={onClose} aria-label="Close settings" type="button"><X size={20} /></button>
        </header>

        <div className="settings-profile">
          <div className="settings-avatar-frame"><Avatar name={displayLabel} url={profile?.avatar_url} size="xl" /></div>
          <strong>{displayLabel}</strong>
          <span className="settings-username">@{profile?.username}</span>
          <button className="change-photo pill-action" onClick={() => fileRef.current?.click()} disabled={busy} type="button"><span className="pill-action-content">
            <Camera size={15} /> Change photo
          </span></button>
          <input ref={fileRef} hidden type="file" accept="image/jpeg,image/png,image/webp,image/avif" onChange={(event) => void avatarChange(event.target.files?.[0])} />
        </div>

        <form className="settings-form" onSubmit={save}>
          <label>Display name<input value={displayName} onChange={(event) => setDisplayName(event.target.value)} maxLength={50} required /></label>
          <label>Bio<textarea value={bio} onChange={(event) => setBio(event.target.value)} maxLength={160} rows={3} placeholder="A little about you…" /></label>
          {error && <p className="form-error" role="alert">{error}</p>}
          {notice && <p className="form-success" role="status"><Check size={15} />{notice}</p>}
          <button className="primary-button pill-action" disabled={busy} type="submit"><span className="pill-action-content"><Save size={16} />{busy ? 'Saving…' : 'Save changes'}</span></button>
        </form>

        <div className="settings-account">
          <div><span>Signed in as</span><strong>{user?.email}</strong></div>
          <button className="logout-button pill-action" onClick={() => void logout()} disabled={logoutBusy} type="button"><span className="pill-action-content"><LogOut size={16} /> {logoutBusy ? 'Signing out…' : 'Sign out'}</span></button>
        </div>
      </section>
    </div>
  )
}
