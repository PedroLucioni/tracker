import Chart from 'chart.js/auto'
import { getAggregatedMetrics } from '../lib/metrics.js'
import { icon } from '../ui/icons.js'
import { skeletonScreen } from '../ui/skeleton.js'
import { getChartTheme, rateColor } from '../ui/chartTheme.js'

// Dos instancias de chart (no una sola, a diferencia de GoalDetail.js que
// solo tiene un canvas) — cada una se destruye antes de redibujar.
let weeklyChart = null
let monthlyChart = null

function renderChart(canvas, series, theme) {
  return new Chart(canvas, {
    type: 'bar',
    data: {
      labels: series.map((s) => s.label),
      datasets: [
        {
          label: '% cumplido',
          data: series.map((s) => (s.rate === null ? 0 : Math.round(s.rate * 100))),
          backgroundColor: series.map((s) => rateColor(s.rate, theme)),
          minBarLength: 4, // para que "sin datos" (0 de altura) no sea indistinguible de un 0% real
        },
      ],
    },
    options: {
      responsive: true,
      scales: {
        y: { beginAtZero: true, max: 100, ticks: { callback: (v) => `${v}%`, color: theme.text }, grid: { color: theme.grid } },
        x: { ticks: { color: theme.text }, grid: { color: theme.grid } },
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (ctx) => {
              const s = series[ctx.dataIndex]
              return s.rate === null ? 'Sin objetivos todavía' : `${Math.round(s.rate * 100)}% (${s.goalCount} objetivo${s.goalCount === 1 ? '' : 's'})`
            },
          },
        },
      },
    },
  })
}

export async function renderMetrics(root) {
  root.innerHTML = skeletonScreen({ rows: 2 })

  const { weekly, monthly } = await getAggregatedMetrics()

  root.innerHTML = `
    <div class="screen">
      <button id="back" class="link">${icon('chevronLeft', { size: 16 })}volver</button>
      <h1>Métricas</h1>
      <p class="muted">Cumplimiento agregado de todos tus objetivos (los diarios se enrollan a semana/mes).</p>

      <h2>Cumplimiento semanal</h2>
      <div class="chart-card">
        <canvas id="weekly-chart" height="220"></canvas>
      </div>

      <h2>Cumplimiento mensual</h2>
      <div class="chart-card">
        <canvas id="monthly-chart" height="220"></canvas>
      </div>

      <div class="legend">
        <span class="legend-item"><span class="legend-dot legend-dot--success"></span>80% o más</span>
        <span class="legend-item"><span class="legend-dot legend-dot--accent"></span>40% – 79%</span>
        <span class="legend-item"><span class="legend-dot legend-dot--danger"></span>Menos de 40%</span>
        <span class="legend-item"><span class="legend-dot legend-dot--neutral"></span>Sin objetivos</span>
      </div>
    </div>
  `

  root.querySelector('#back').addEventListener('click', () => {
    window.location.hash = '#/'
  })

  const theme = getChartTheme()

  if (weeklyChart) weeklyChart.destroy()
  if (monthlyChart) monthlyChart.destroy()
  weeklyChart = renderChart(root.querySelector('#weekly-chart'), weekly, theme)
  monthlyChart = renderChart(root.querySelector('#monthly-chart'), monthly, theme)
}
