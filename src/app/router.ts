export type Route =
  | { name: 'dashboard' }
  | { name: 'new-goal' }
  | { name: 'history'; date?: string }
  | { name: 'metrics' }
  | { name: 'goal-detail'; goalId: string }
  | { name: 'settings' }

export function parseHash(hash: string): Route {
  const value = hash || '#/'
  if (value === '#/new') return { name: 'new-goal' }
  if (value === '#/history') return { name: 'history' }
  const historyMatch = value.match(/^#\/history\/(\d{4}-\d{2}-\d{2})$/)
  if (historyMatch) return { name: 'history', date: historyMatch[1] }
  if (value === '#/metrics') return { name: 'metrics' }
  if (value === '#/settings') return { name: 'settings' }
  const goalMatch = value.match(/^#\/goal\/(.+)$/)
  if (goalMatch) return { name: 'goal-detail', goalId: goalMatch[1] }
  return { name: 'dashboard' }
}

export function navigate(hash: string) {
  window.location.hash = hash
}
