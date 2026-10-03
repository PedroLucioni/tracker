import Chart from 'chart.js/auto'
import { getAggregatedMetrics } from '../lib/metrics.js'

// Dos instancias de chart (no una sola, a diferencia de GoalDetail.js que
// solo tiene un canvas) — cada una se destruye antes de redibujar.
let weeklyChart = null
let monthlyChart = null

function barColor(rate) {
  if (rate === null) return 'rgba(167, 157, 179, 0.3)' // gris: sin objetivos ese período
  if (rate >= 0.8) return '#6bd79a'
  if (rate >= 0.4) return '#ff7a59'
  return '#ff6b6b'
}

function renderChart(canvas, series) {
  return new Chart(canvas, {
    type: 'bar',
    data: {
      labels: series.map((s) => s.label),
      datasets: [
        {
          label: '% cumplido',
          data: series.map((s) => (s.rate === null ? 0 : Math.round(s.rate * 100))),
          backgroundColor: series.map((s) => barColor(s.rate)),
          minBarLength: 4, // para que "sin datos" (0 de altura) no sea indistinguible de un 0% real
        },
      ],
    },
    options: {
      responsive: true,
      scales: {
        y: { beginAtZero: true, max: 100, ticks: { callback: (v) => `${v}%`, color: '#a79db3' }, grid: { color: '#372f41' } },
        x: { ticks: { color: '#a79db3' }, grid: { color: '#372f41' } },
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
  root.innerHTML = `<div class="screen"><p class="muted">Cargando…</p></div>`

  const { weekly, monthly } = await getAggregatedMetrics()

  root.innerHTML = `
    <div class="screen">
      <button id="back" class="link">← volver</button>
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
        <span class="legend-item"><span class="legend-dot" style="background:#6bd79a"></span>80% o más</span>
        <span class="legend-item"><span class="legend-dot" style="background:#ff7a59"></span>40% – 79%</span>
        <span class="legend-item"><span class="legend-dot" style="background:#ff6b6b"></span>Menos de 40%</span>
        <span class="legend-item"><span class="legend-dot" style="background:rgba(167,157,179,0.5)"></span>Sin objetivos</span>
      </div>
    </div>
  `

  root.querySelector('#back').addEventListener('click', () => {
    window.location.hash = '#/'
  })

  if (weeklyChart) weeklyChart.destroy()
  if (monthlyChart) monthlyChart.destroy()
  weeklyChart = renderChart(root.querySelector('#weekly-chart'), weekly)
  monthlyChart = renderChart(root.querySelector('#monthly-chart'), monthly)
}
