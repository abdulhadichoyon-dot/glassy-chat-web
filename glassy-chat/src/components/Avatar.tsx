import { useEffect, useState } from 'react'
import { initials } from '../utils/format'

export function Avatar({ name, url, size = 'md' }: { name: string; url?: string | null; size?: 'sm' | 'md' | 'lg' | 'xl' }) {
  const [failed, setFailed] = useState(false)

  useEffect(() => { setFailed(false) }, [url])

  return (
    <span className={`avatar avatar-${size}`} role="img" aria-label={`${name} avatar`}>
      {url && !failed ? (
        <img src={url} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} />
      ) : (
        <span aria-hidden="true">{initials(name)}</span>
      )}
    </span>
  )
}
