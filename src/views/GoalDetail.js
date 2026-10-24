import Chart from 'chart.js/auto'
import { getGoal, deactivateGoal } from '../lib/goals.js'
import { getHistory } from '../lib/logs.js'
import { icon } from '../ui/icons.js'
import { skeletonChartScreen } from '../ui/skeleton.js'
import { getChartTheme } from '../ui/chartTheme.js'

const PERIOD_LABEL = { daily: 'Diario', weekly: 'Semanal', monthly: 'Mensual' }
const MODE_LABEL = { boolean: 'Una vez por período', counter: 'Contador con meta' }

let chartInstance = null

export async function renderGoalDetail(root, goalId, { onBack }) {
  root.innerHTML = skeletonChartScreen()

  const goal = await getGoal(goalId)
  const history = await getHistory(goal, 10)

  root.innerHTML = `
    <div class="screen">
      <button id="back" class="link">${icon('chevronLeft', { size: 16 })}volver</button>
      <h1>${goal.title}</h1>
      <div class="badge-row">
        <span class="badge">${PERIOD_LABEL[goal.period]}</span>
        <span class="badge">${MODE_LABEL[goal.mode]}${goal.mode === 'counter' ? ` · meta ${goal.target_count}` : ''}</span>
      </div>

      <h2>Últimos períodos</h2>
      <div class="chart-card">
        <canvas id="history-chart" height="220"></canvas>
        <div class="legend">
          <span class="legend-item"><span class="legend-dot legend-dot--success"></span>Cumplido</span>
          <span class="legend-item"><span class="legend-dot legend-dot--accent"></span>En progreso</span>
          <span class="legend-item"><span class="legend-dot legend-dot--meta"></span>Meta</span>
        </div>
      </div>

      <button id="delete" class="danger">${icon('trash', { size: 16 })}Eliminar objetivo</button>
    </div>
  `

  root.querySelector('#back').addEventListener('click', onBack)
  root.querySelector('#delete').addEventListener('click', async () => {
    if (!confirm(`¿Eliminar "${goal.title}"? Se conserva el historial pero deja de aparecer en el dashboard.`)) return
    await deactivateGoal(goal.id)
    onBack()
  })

  const theme = getChartTheme()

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
          backgroundColor: history.map((h) => (h.count >= h.target ? theme.success : theme.accent)),
        },
        {
          label: 'Meta',
          data: history.map((h) => h.target),
          type: 'line',
          borderColor: theme.meta,
          borderDash: [4, 4],
          pointRadius: 0,
        },
      ],
    },
    options: {
      responsive: true,
      scales: {
        y: { beginAtZero: true, ticks: { precision: 0, color: theme.text }, grid: { color: theme.grid } },
        x: { ticks: { color: theme.text }, grid: { color: theme.grid } },
      },
      plugins: { legend: { display: false } },
    },
  })
}
