import { useEffect, useRef } from 'react'
import Chart from 'chart.js/auto'
import { formatNumber } from '../lib/forms'
import type { WeekVolumePoint } from '../lib/training'
import { formatWeekRange } from '../lib/week'

/** Colores del tema leídos de las variables CSS (mismo criterio que Charts.tsx). */
export function chartColors() {
  const styles = getComputedStyle(document.documentElement)
  const read = (name: string) => styles.getPropertyValue(name).trim()
  return { text: read('--text-muted'), grid: read('--border-subtle'), accent: read('--accent'), success: read('--success'), danger: read('--danger'), meta: read('--warning'), neutral: read('--chart-neutral'), tooltip: read('--surface-high'), white: read('--text-primary') }
}

export function chartMotionDuration() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 420
}

export function chartTooltip(colors: ReturnType<typeof chartColors>) {
  return { backgroundColor: colors.tooltip, titleColor: colors.white, bodyColor: colors.text, borderColor: colors.grid, borderWidth: 1, padding: 12, cornerRadius: 12, displayColors: false }
}

/** Volumen (reps × kg) de las últimas semanas. La semana seleccionada se resalta. */
export function TrainingComplianceChart({ points, selectedWeek }: { points: WeekVolumePoint[]; selectedWeek: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (!ref.current) return
    const colors = chartColors()
    const chart = new Chart(ref.current, {
      type: 'bar',
      data: {
        labels: points.map((point) => formatWeekRange(point.weekStart)),
        datasets: [{
          label: 'Volumen (kg)',
          data: points.map((point) => Math.round(point.volume)),
          backgroundColor: points.map((point) => point.weekStart === selectedWeek ? colors.accent : colors.neutral),
          borderRadius: 8, borderSkipped: false, minBarLength: 3, barPercentage: .72, categoryPercentage: .72,
        }],
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: { duration: chartMotionDuration() },
        scales: {
          y: { beginAtZero: true, ticks: { color: colors.text, padding: 8, precision: 0 }, grid: { color: colors.grid }, border: { display: false } },
          x: { ticks: { color: colors.text, maxRotation: 35, minRotation: 35, padding: 8 }, grid: { display: false }, border: { display: false } },
        },
        plugins: {
          legend: { display: false },
          tooltip: { ...chartTooltip(colors), callbacks: { label: (context) => { const point = points[context.dataIndex]; return `${formatNumber(point.volume, 0)} kg · ${point.sessionCount} ${point.sessionCount === 1 ? 'sesión' : 'sesiones'} · ${point.trainedDays} ${point.trainedDays === 1 ? 'día' : 'días'}` } } },
        },
      },
    })
    return () => chart.destroy()
  }, [points, selectedWeek])
  return (
    <div className="chartCanvas">
      <canvas ref={ref} aria-hidden="true" />
      <table className="srOnly">
        <caption>Volumen de entrenamiento por semana</caption>
        <thead><tr><th>Semana</th><th>Volumen (kg)</th><th>Sesiones</th><th>Días entrenados</th></tr></thead>
        <tbody>{points.map((point) => <tr key={point.weekStart}><th>{formatWeekRange(point.weekStart)}</th><td>{formatNumber(point.volume, 0)}</td><td>{point.sessionCount}</td><td>{point.trainedDays}</td></tr>)}</tbody>
      </table>
    </div>
  )
}
