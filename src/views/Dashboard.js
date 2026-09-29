import { supabase } from '../supabaseClient.js'
import { listGoals } from '../lib/goals.js'
import { getProgress, toggleBoolean, incrementCounter, decrementCounter } from '../lib/logs.js'

const PERIOD_LABEL = { daily: 'Hoy', weekly: 'Esta semana', monthly: 'Este mes' }
const PERIOD_ORDER = ['daily', 'weekly', 'monthly']

// Objetivos y progreso de la última vez que se renderizó el dashboard.
// Vive fuera de renderDashboard para que el listener delegado (bindeado una
// sola vez) siempre lea el estado actual sin tener que volver a atarse.
let state = new Map()
let bound = false

function progressBar({ count, target, done }) {
  const pct = Math.min(100, Math.round((count / target) * 100))
  return `
    <div class="progress-bar">
      <div class="progress-fill ${done ? 'done' : ''}" style="width:${pct}%"></div>
    </div>
  `
}

function goalRow(goal, progress) {
  const actionHtml =
    goal.mode === 'boolean'
      ? `<button class="check ${progress.done ? 'done' : ''}" data-action="toggle" data-goal="${goal.id}">
           ${progress.done ? '✓' : ''}
         </button>`
      : `<div class="counter-actions">
           <button class="counter-btn" data-action="decrement" data-goal="${goal.id}" ${progress.count <= 0 ? 'disabled' : ''}>
             -1
           </button>
           <button class="counter-btn" data-action="increment" data-goal="${goal.id}" ${progress.done ? 'disabled' : ''}>
             +1
           </button>
         </div>`

  return `
    <li class="goal-row" data-row="${goal.id}">
      <div class="goal-info">
        <a class="goal-title" href="#/goal/${goal.id}">${goal.title}</a>
        ${progressBar(progress)}
        <span class="muted small">${progress.count} / ${progress.target}</span>
      </div>
      ${actionHtml}
    </li>
  `
}

// Listener delegado en <div id="app">: se ata una sola vez (ver `bound`) y
// siempre resuelve contra el `state` vigente, así funciona bien sin
// importar cuántas veces se vuelva a renderizar el dashboard.
async function handleDashboardClick(e) {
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
  root.innerHTML = `<div class="screen"><p class="muted">Cargando…</p></div>`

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
        <h2>${PERIOD_LABEL[period]}</h2>
        <ul class="goal-list">
          ${items.map(({ goal, progress }) => goalRow(goal, progress)).join('')}
        </ul>
      </section>
    `
  }).join('')

  root.innerHTML = `
    <div class="screen">
      <header class="top-bar">
        <h1>Tracker</h1>
        <button id="logout" class="link">salir</button>
      </header>
      ${sections || '<p class="muted">Todavía no tenés objetivos.</p>'}
      <a href="#/new" class="fab">+ Nuevo objetivo</a>
    </div>
  `

  if (!bound) {
    root.addEventListener('click', handleDashboardClick)
    bound = true
  }
}
