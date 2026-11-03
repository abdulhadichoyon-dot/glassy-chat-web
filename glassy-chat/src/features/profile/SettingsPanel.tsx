import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Camera, Check, LogOut, Save, X } from 'lucide-react'
import { useAuth } from '../auth/AuthProvider'
import { updateProfile, uploadAvatar } from '../../services/profile.service'
import { Avatar } from '../../components/Avatar'

export function SettingsPanel({ onClose }: { onClose: () => void }) {
  const { user, profile, refreshProfile, signOut } = useAuth()
  const [displayName,setDisplayName]=useState(profile?.display_name??'')
  const [bio,setBio]=useState(profile?.bio??'')
  const [busy,setBusy]=useState(false)
  const [notice,setNotice]=useState('')
  const [error,setError]=useState('')
  const [logoutBusy,setLogoutBusy]=useState(false)
  const fileRef=useRef<HTMLInputElement>(null)
  async function save(event:FormEvent){event.preventDefault();if(!user)return;setBusy(true);setError('');setNotice('');try{await updateProfile(user.id,{display_name:displayName.trim(),bio:bio.trim()});await refreshProfile();setNotice('Your profile has been updated.')}catch(e){setError(e instanceof Error?e.message:'Could not save changes.')}finally{setBusy(false)}}
  async function logout(){setLogoutBusy(true);setError('');try{await signOut()}catch(e){setError(e instanceof Error?e.message:'Could not sign out. Try again.')}finally{setLogoutBusy(false)}}
  async function avatarChange(file?:File){if(!file||!user)return;setBusy(true);setError('');setNotice('');try{await uploadAvatar(user.id,file);await refreshProfile();setNotice('Profile photo updated.')}catch(e){setError(e instanceof Error?e.message:'Avatar upload failed.')}finally{setBusy(false);if(fileRef.current)fileRef.current.value=''}}
  return <div className="overlay" onMouseDown={e=>{if(e.target===e.currentTarget)onClose()}}><section className="settings-dialog"><header className="dialog-header"><div><span className="eyebrow">YOUR ACCOUNT</span><h2>Settings</h2></div><button className="icon-button" onClick={onClose} aria-label="Close settings"><X size={20}/></button></header><div className="settings-profile"><Avatar name={profile?.display_name||profile?.username||'You'} url={profile?.avatar_url} size="xl"/><button className="change-photo" onClick={()=>fileRef.current?.click()} disabled={busy}><Camera size={15}/> Change photo</button><input ref={fileRef} hidden type="file" accept="image/jpeg,image/png,image/webp,image/avif" onChange={e=>void avatarChange(e.target.files?.[0])}/><span className="settings-username">@{profile?.username}</span></div><form className="settings-form" onSubmit={save}><label>Display name<input value={displayName} onChange={e=>setDisplayName(e.target.value)} maxLength={50} required/></label><label>Bio<textarea value={bio} onChange={e=>setBio(e.target.value)} maxLength={160} rows={3} placeholder="A little about you…"/></label>{error&&<p className="form-error">{error}</p>}{notice&&<p className="form-success"><Check size={15}/>{notice}</p>}<button className="primary-button" disabled={busy}><Save size={16}/>{busy?'Saving…':'Save changes'}</button></form><div className="settings-account"><div><span>Signed in as</span><strong>{user?.email}</strong></div><button className="logout-button" onClick={()=>void logout()} disabled={logoutBusy}><LogOut size={16}/> Sign out</button></div></section></div>
}
