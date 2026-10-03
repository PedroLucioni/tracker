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
      <div class="badge-row">
        <span class="badge">${PERIOD_LABEL[goal.period]}</span>
        <span class="badge">${MODE_LABEL[goal.mode]}${goal.mode === 'counter' ? ` · meta ${goal.target_count}` : ''}</span>
      </div>

      <h2>Últimos períodos</h2>
      <div class="chart-card">
        <canvas id="history-chart" height="220"></canvas>
        <div class="legend">
          <span class="legend-item"><span class="legend-dot" style="background:#6bd79a"></span>Cumplido</span>
          <span class="legend-item"><span class="legend-dot" style="background:#ff7a59"></span>En progreso</span>
          <span class="legend-item"><span class="legend-dot" style="background:#f3b65f"></span>Meta</span>
        </div>
      </div>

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
          backgroundColor: history.map((h) => (h.count >= h.target ? '#6bd79a' : '#ff7a59')),
        },
        {
          label: 'Meta',
          data: history.map((h) => h.target),
          type: 'line',
          borderColor: '#f3b65f',
          borderDash: [4, 4],
          pointRadius: 0,
        },
      ],
    },
    options: {
      responsive: true,
      scales: {
        y: { beginAtZero: true, ticks: { precision: 0, color: '#a79db3' }, grid: { color: '#372f41' } },
        x: { ticks: { color: '#a79db3' }, grid: { color: '#372f41' } },
      },
      plugins: { legend: { display: false } },
    },
  })
}
