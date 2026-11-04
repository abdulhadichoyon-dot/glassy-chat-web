import { useEffect, useState } from 'react'
import { ArrowUpRight, Search, X } from 'lucide-react'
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
    if (!user || query.trim().length < 2) {
      setResults([])
      setError('')
      setLoading(false)
      return
    }

    let alive = true
    const timer = window.setTimeout(() => {
      setLoading(true)
      setError('')
      searchProfiles(query, user.id)
        .then((rows) => { if (alive) setResults(rows) })
        .catch((cause: unknown) => {
          if (alive) {
            setResults([])
            setError(cause instanceof Error ? cause.message : 'Search failed.')
          }
        })
        .finally(() => { if (alive) setLoading(false) })
    }, 250)

    return () => {
      alive = false
      window.clearTimeout(timer)
    }
  }, [query, user?.id])

  return (
    <div className="overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section className="search-dialog" role="dialog" aria-modal="true" aria-labelledby="discover-heading">
        <header className="dialog-header">
          <div><span className="eyebrow">FIND YOUR PEOPLE</span><h2 id="discover-heading">Discover.</h2></div>
          <button className="icon-button" onClick={onClose} aria-label="Close search" type="button"><X size={20} /></button>
        </header>
        <div className="search-field">
          <Search size={18} />
          <input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search by name or @username" aria-label="Search by name or username" />
          <kbd>ESC</kbd>
        </div>
        <div className="search-results" aria-live="polite">
          {query.trim().length < 2 ? (
            <div className="search-empty">
              <img src="/images/conversation-study.svg" alt="" />
              <strong>Find someone on Glassy Chat</strong>
              <span>Search using at least two characters.</span>
            </div>
          ) : loading ? (
            <div className="search-loading"><i /><i /><i /></div>
          ) : error ? (
            <div className="inline-error" role="alert">{error}</div>
          ) : results.length ? results.map((profile) => (
            <button className="search-result" key={profile.id} onClick={() => onStart(profile)} type="button">
              <Avatar name={profile.display_name || profile.username} url={profile.avatar_url} size="lg" />
              <span className="search-person"><strong>{profile.display_name || profile.username}</strong><small>@{profile.username}</small></span>
              <ArrowUpRight size={17} />
            </button>
          )) : (
            <div className="search-empty">
              <img className="search-people-icon" src="/iconsax/iconsax-ai-users-b92969ecc876-.svg" alt="" />
              <strong>No people found</strong>
              <span>Try another name or username.</span>
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
