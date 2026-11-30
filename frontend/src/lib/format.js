// Display helpers. Dates show in the viewer's own time zone, like the old toLocaleString().

export function formatDateTime(value) {
  if (!value) return 'Not available'
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value))
}

export function formatDate(value) {
  if (!value) return 'Not available'
  return new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' }).format(
    new Date(value),
  )
}

export function initials(name) {
  return (name || '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('')
}

/** Merge a new page into a list, keyed by `key`, keeping the newest copy of each item. */
export function mergeById(previous, incoming, key) {
  return [...new Map([...previous, ...incoming].map((item) => [item[key], item])).values()]
}
