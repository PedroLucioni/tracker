import { isDateKey } from '../lib/week'

export type Route =
  | { name: 'dashboard' }
  | { name: 'new-goal' }
  | { name: 'history'; date?: string }
  | { name: 'metrics' }
  | { name: 'goal-detail'; goalId: string }
  | { name: 'settings' }
  | { name: 'assistant' }
  | { name: 'training'; week?: string }
  | { name: 'training-log' }
  | { name: 'training-plan'; weekStart: string }
  | { name: 'meals'; date?: string }
  | { name: 'meal-log' }
  | { name: 'meal-plan'; weekStart: string }


/** Rutas de Entrenamiento y Comidas. Fechas inválidas (2026-02-31) caen a la pantalla base de la sección. */
function parseSectionHash(value: string): Route | null {
  const dated = (pattern: RegExp) => {
    const match = value.match(pattern)
    return match && isDateKey(match[1]) ? match[1] : null
  }
  if (value === '#/training') return { name: 'training' }
  if (value === '#/training/log') return { name: 'training-log' }
  if (value.startsWith('#/training/week/')) {
    const week = dated(/^#\/training\/week\/(\d{4}-\d{2}-\d{2})$/)
    return week ? { name: 'training', week } : { name: 'training' }
  }
  if (value.startsWith('#/training/plan/')) {
    const weekStart = dated(/^#\/training\/plan\/(\d{4}-\d{2}-\d{2})$/)
    return weekStart ? { name: 'training-plan', weekStart } : { name: 'training' }
  }
  if (value === '#/meals') return { name: 'meals' }
  if (value === '#/meals/log') return { name: 'meal-log' }
  if (value.startsWith('#/meals/day/')) {
    const date = dated(/^#\/meals\/day\/(\d{4}-\d{2}-\d{2})$/)
    return date ? { name: 'meals', date } : { name: 'meals' }
  }
  if (value.startsWith('#/meals/plan/')) {
    const weekStart = dated(/^#\/meals\/plan\/(\d{4}-\d{2}-\d{2})$/)
    return weekStart ? { name: 'meal-plan', weekStart } : { name: 'meals' }
  }
  return null
}

export function parseHash(hash: string): Route {
  const value = hash || '#/'
  if (value === '#/new') return { name: 'new-goal' }
  if (value === '#/history') return { name: 'history' }
  const historyMatch = value.match(/^#\/history\/(\d{4}-\d{2}-\d{2})$/)
  if (historyMatch) return { name: 'history', date: historyMatch[1] }
  if (value === '#/metrics') return { name: 'metrics' }
  if (value === '#/settings') return { name: 'settings' }
  if (value === '#/assistant') return { name: 'assistant' }
  const section = parseSectionHash(value)
  if (section) return section
  const goalMatch = value.match(/^#\/goal\/(.+)$/)
  if (goalMatch) return { name: 'goal-detail', goalId: goalMatch[1] }
  return { name: 'dashboard' }
}

export function navigate(hash: string) {
  window.location.hash = hash
}
