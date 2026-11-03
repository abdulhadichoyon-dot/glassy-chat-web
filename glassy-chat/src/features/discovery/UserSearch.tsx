import { useEffect, useState } from 'react'
import { ArrowUpRight, Search, UserRound, X } from 'lucide-react'
import { searchProfiles } from '../../services/profile.service'
import { Avatar } from '../../components/Avatar'
import { useAuth } from '../auth/AuthProvider'
import type { Profile } from '../../types'

export function UserSearch({ onClose, onStart }: { onClose: () => void; onStart: (profile: Profile) => void }) {
  const { user } = useAuth()
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Profile[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!user || query.trim().length < 2) { setResults([]); setError(''); setLoading(false); return }
    let alive = true
    const timer = window.setTimeout(() => { setLoading(true); setError(''); searchProfiles(query,user.id).then((rows)=>{if(alive)setResults(rows)}).catch((e:unknown)=>{if(alive){setResults([]);setError(e instanceof Error?e.message:'Search failed.')}}).finally(()=>{if(alive)setLoading(false)}) }, 250)
    return () => { alive=false; window.clearTimeout(timer) }
  },[query,user?.id])
  return <div className="overlay" onMouseDown={e=>{if(e.target===e.currentTarget)onClose()}}><section className="search-dialog"><header className="dialog-header"><div><span className="eyebrow">FIND YOUR PEOPLE</span><h2>Discover</h2></div><button className="icon-button" onClick={onClose} aria-label="Close search"><X size={20}/></button></header><div className="search-field"><Search size={18}/><input autoFocus value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search by name or @username"/><kbd>ESC</kbd></div><div className="search-results">{query.trim().length<2 ? <div className="search-empty"><UserRound size={25}/><strong>Find someone on Glassy Chat</strong><span>Search using at least two characters.</span></div> : loading ? <div className="search-empty">Searching…</div> : error ? <div className="inline-error">{error}</div> : results.length ? results.map(profile=><button className="search-result" key={profile.id} onClick={()=>onStart(profile)}><Avatar name={profile.display_name||profile.username} url={profile.avatar_url}/><span className="search-person"><strong>{profile.display_name||profile.username}</strong><small>@{profile.username}</small></span><ArrowUpRight size={17}/></button>) : <div className="search-empty"><Search size={25}/><strong>No people found</strong><span>Try another name or username.</span></div>}</div></section></div>
}
