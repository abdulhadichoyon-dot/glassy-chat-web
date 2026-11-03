import { initials } from '../utils/format'
export function Avatar({ name, url, size = 'md' }: { name: string; url?: string | null; size?: 'sm'|'md'|'lg'|'xl' }) {
  return <div className={`avatar avatar-${size}`}>{url ? <img src={url} alt={`${name} avatar`} /> : <span>{initials(name)}</span>}</div>
}
