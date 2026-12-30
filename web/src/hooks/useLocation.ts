import { useMemo, useSyncExternalStore } from 'react'
import type { Location } from '../lib/router'
import { parseHash } from '../lib/router'

function subscribe(onChange: () => void): () => void {
  window.addEventListener('hashchange', onChange)
  return () => window.removeEventListener('hashchange', onChange)
}

/** The current hash route. Components re-render when the hash changes. */
export function useLocation(): Location {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash)
  return useMemo(() => parseHash(hash), [hash])
}

export function navigate(to: string): void {
  window.location.hash = to.replace(/^#/, '')
}
