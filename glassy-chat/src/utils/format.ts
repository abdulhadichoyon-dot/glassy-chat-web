export function formatTime(value: string) {
  const date = new Date(value)
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}
export function formatListTime(value: string) {
  const date = new Date(value)
  const today = new Date()
  if (date.toDateString() === today.toDateString()) return formatTime(value)
  if (date.getFullYear() === today.getFullYear()) return date.toLocaleDateString([], { month: 'short', day: 'numeric' })
  return date.toLocaleDateString([], { year: '2-digit', month: 'numeric', day: 'numeric' })
}
export function initials(name: string) { return name.trim().split(/\s+/).slice(0,2).map((part) => part[0]?.toUpperCase() ?? '').join('') || '?' }
