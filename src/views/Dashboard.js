import { supabase } from '../supabaseClient.js'
import { listGoals } from '../lib/goals.js'
import { getProgress, toggleBoolean, incrementCounter, decrementCounter } from '../lib/logs.js'
import { goalRow } from './goalRow.js'
import { icon } from '../ui/icons.js'
import { skeletonScreen } from '../ui/skeleton.js'

const PERIOD_LABEL = { daily: 'Hoy', weekly: 'Esta semana', monthly: 'Este mes' }
const PERIOD_ICON = { daily: 'sun', weekly: 'calendar', monthly: 'moon' }
const PERIOD_ORDER = ['daily', 'weekly', 'monthly']

function greeting() {
  const hour = new Date().getHours()
  if (hour < 6) return 'Buenas noches'
  if (hour < 12) return 'Buenos días'
  if (hour < 20) return 'Buenas tardes'
  return 'Buenas noches'
}

// Objetivos y progreso de la última vez que se renderizó el dashboard.
// Vive fuera de renderDashboard para que el listener delegado (bindeado una
// sola vez) siempre lea el estado actual sin tener que volver a atarse.
let state = new Map()
let bound = false

// Listener delegado en <div id="app">: se ata una sola vez (ver `bound`) y
// siempre resuelve contra el `state` vigente, así funciona bien sin
// importar cuántas veces se vuelva a renderizar el dashboard.
async function handleDashboardClick(e) {
  // Bindeado una sola vez sobre #app (ver comentario de `state` arriba), pero
  // #app también recibe el listener delegado de History.js — sin este guard,
  // un click en la vista de historial dispararía las dos acciones a la vez,
  // porque ambas vistas reusan el mismo markup (`data-row`/`data-action`).
  if ((window.location.hash || '#/') !== '#/') return

  if (e.target.closest('#logout')) {
    supabase.auth.signOut()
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
      ? await toggleBoolean(entry.goal)
      : action === 'increment'
        ? await incrementCounter(entry.goal)
        : await decrementCounter(entry.goal)

  entry.progress = newProgress
  row.outerHTML = goalRow(entry.goal, newProgress)
}

export async function renderDashboard(root) {
  root.innerHTML = skeletonScreen({ rows: 3 })

  const goals = await listGoals()
  state = new Map()
  await Promise.all(
    goals.map(async (goal) => {
      state.set(goal.id, { goal, progress: await getProgress(goal) })
    })
  )

  const sections = PERIOD_ORDER.map((period) => {
    const items = [...state.values()].filter(({ goal }) => goal.period === period)
    if (items.length === 0) return ''
    return `
      <section>
        <h2><span class="section-icon">${icon(PERIOD_ICON[period], { size: 16 })}</span>${PERIOD_LABEL[period]}</h2>
        <ul class="goal-list">
          ${items.map(({ goal, progress }) => goalRow(goal, progress)).join('')}
        </ul>
      </section>
    `
  }).join('')

  root.innerHTML = `
    <div class="screen">
      <header class="top-bar">
        <div>
          <p class="eyebrow">Tracker</p>
          <h1>${greeting()}</h1>
        </div>
        <div class="icon-group">
          <a class="icon-link" href="#/history" aria-label="Historial">${icon('clock')}</a>
          <a class="icon-link" href="#/metrics" aria-label="Métricas">${icon('chartBar')}</a>
          <button id="logout" class="icon-link" aria-label="Cerrar sesión">${icon('logout')}</button>
        </div>
      </header>
      ${
        sections ||
        `<div class="empty-state">${icon('sprout', { size: 36, strokeWidth: 1.5 })}Todavía no tenés objetivos.<br />Creá el primero con el botón de abajo.</div>`
      }
      <a href="#/new" class="fab">${icon('plus', { size: 18 })}Nuevo objetivo</a>
    </div>
  `

  if (!bound) {
    root.addEventListener('click', handleDashboardClick)
    bound = true
  }
}
