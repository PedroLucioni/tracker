import Chart from 'chart.js/auto'
import { getGoal, deactivateGoal } from '../lib/goals.js'
import { getHistory } from '../lib/logs.js'

const PERIOD_LABEL = { daily: 'Diario', weekly: 'Semanal', monthly: 'Mensual' }
const MODE_LABEL = { boolean: 'Una vez por período', counter: 'Contador con meta' }

let chartInstance = null

export async function renderGoalDetail(root, goalId, { onBack }) {
  root.innerHTML = `<div class="screen"><p class="muted">Cargando…</p></div>`

  const goal = await getGoal(goalId)
  const history = await getHistory(goal, 10)

  root.innerHTML = `
    <div class="screen">
      <button id="back" class="link">← volver</button>
      <h1>${goal.title}</h1>
      <p class="muted">${PERIOD_LABEL[goal.period]} · ${MODE_LABEL[goal.mode]}${
        goal.mode === 'counter' ? ` · meta: ${goal.target_count}` : ''
      }</p>

      <canvas id="history-chart" height="220"></canvas>

      <button id="delete" class="danger">Eliminar objetivo</button>
    </div>
  `

  root.querySelector('#back').addEventListener('click', onBack)
  root.querySelector('#delete').addEventListener('click', async () => {
    if (!confirm(`¿Eliminar "${goal.title}"? Se conserva el historial pero deja de aparecer en el dashboard.`)) return
    await deactivateGoal(goal.id)
    onBack()
  })

  if (chartInstance) chartInstance.destroy()
  const ctx = root.querySelector('#history-chart')
  chartInstance = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: history.map((h) => h.label),
      datasets: [
        {
          label: 'Cumplido',
          data: history.map((h) => h.count),
          backgroundColor: history.map((h) => (h.count >= h.target ? '#22c55e' : '#3b82f6')),
        },
        {
          label: 'Meta',
          data: history.map((h) => h.target),
          type: 'line',
          borderColor: '#f59e0b',
          borderDash: [4, 4],
          pointRadius: 0,
        },
      ],
    },
    options: {
      responsive: true,
      scales: { y: { beginAtZero: true, ticks: { precision: 0 } } },
      plugins: { legend: { labels: { color: '#e2e8f0' } } },
    },
  })
}
