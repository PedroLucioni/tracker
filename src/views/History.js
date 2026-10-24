import { listGoals } from '../lib/goals.js'
import { getProgress, toggleBoolean, incrementCounter, decrementCounter } from '../lib/logs.js'
import { periodKey, parseDailyKey, formatDailyLabel } from '../lib/periods.js'
import { goalRow } from './goalRow.js'
import { icon } from '../ui/icons.js'
import { skeletonScreen } from '../ui/skeleton.js'

// Objetivos y progreso del día que se está mirando. Igual patrón que
// Dashboard.js: vive fuera de renderHistory para que el listener delegado
// (bindeado una sola vez) siempre lea el estado y la fecha vigentes.
let state = new Map()
let currentDate = new Date()
let bound = false

function shiftDays(date, delta) {
  const d = new Date(date)
  d.setDate(d.getDate() + delta)
  return d
}

async function handleHistoryClick(e) {
  // Mismo guard que handleDashboardClick: #app queda con los dos listeners
  // delegados bindeados (Dashboard y History), así que cada uno se fija si
  // su propia vista es la que está activa antes de actuar.
  if (!window.location.hash.startsWith('#/history')) return

  if (e.target.closest('#back')) {
    window.location.hash = '#/'
    return
  }

  const nav = e.target.closest('[data-nav]')
  if (nav) {
    const target = shiftDays(currentDate, nav.dataset.nav === 'prev' ? -1 : 1)
    window.location.hash = `#/history/${periodKey('daily', target)}`
    return
  }

  const btn = e.target.closest('[data-action]')
  if (!btn) return

  const goalId = btn.dataset.goal
  const entry = state.get(goalId)
  if (!entry) return

  const root = e.currentTarget
  const row = root.querySelector(`[data-row="${goalId}"]`)
  row.querySelectorAll('button').forEach((b) => (b.disabled = true))

  const action = btn.dataset.action
  const newProgress =
    action === 'toggle'
      ? await toggleBoolean(entry.goal, currentDate)
      : action === 'increment'
        ? await incrementCounter(entry.goal, currentDate)
        : await decrementCounter(entry.goal, currentDate)

  entry.progress = newProgress
  row.outerHTML = goalRow(entry.goal, newProgress)
}

export async function renderHistory(root, dateStr) {
  currentDate = dateStr ? parseDailyKey(dateStr) : shiftDays(new Date(), -1)
  const key = periodKey('daily', currentDate)
  const todayKey = periodKey('daily', new Date())

  root.innerHTML = skeletonScreen({ rows: 3 })

  const goals = (await listGoals()).filter((goal) => goal.period === 'daily')
  state = new Map()
  await Promise.all(
    goals.map(async (goal) => {
      state.set(goal.id, { goal, progress: await getProgress(goal, currentDate) })
    })
  )

  const rows = [...state.values()].map(({ goal, progress }) => goalRow(goal, progress)).join('')

  root.innerHTML = `
    <div class="screen">
      <button id="back" class="link">${icon('chevronLeft', { size: 16 })}volver</button>
      <h1>Historial</h1>
      <div class="day-nav">
        <button data-nav="prev">${icon('chevronLeft', { size: 16 })}anterior</button>
        <span>${formatDailyLabel(key)}${key === todayKey ? ' · hoy' : ''}</span>
        <button data-nav="next" ${key >= todayKey ? 'disabled' : ''}>siguiente${icon('chevronRight', { size: 16 })}</button>
      </div>
      ${
        goals.length === 0
          ? `<div class="empty-state">${icon('inbox', { size: 36, strokeWidth: 1.5 })}No tenés objetivos diarios.</div>`
          : `<ul class="goal-list">${rows}</ul>`
      }
    </div>
  `

  if (!bound) {
    root.addEventListener('click', handleHistoryClick)
    bound = true
  }
}
