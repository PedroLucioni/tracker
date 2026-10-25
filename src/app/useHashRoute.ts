import { useSyncExternalStore } from 'react'
import { parseHash, type Route } from './router'

function subscribe(callback: () => void) {
  window.addEventListener('hashchange', callback)
  return () => window.removeEventListener('hashchange', callback)
}

function getSnapshot() {
  return window.location.hash || '#/'
}

export function useHashRoute(): Route {
  const hash = useSyncExternalStore(subscribe, getSnapshot, () => '#/')
  return parseHash(hash)
}
