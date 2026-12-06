import { useEffect, useRef } from 'react'
import Chart from 'chart.js/auto'
import { formatNumber } from '../lib/forms'
import type { MealDayStatus } from '../lib/meals'
import { DAY_SHORT, formatDayMonth } from '../lib/week'
import { chartColors, chartMotionDuration, chartTooltip } from './TrainingComplianceChart'

const STATUS_TEXT: Record<MealDayStatus['status'], string> = {
  'en-rango': 'Dentro del objetivo',
  bajo: 'Por debajo del objetivo',
  excedido: 'Por encima del objetivo',
  'sin-datos': 'Sin datos completos',
  'sin-objetivo': 'Sin objetivo calórico',
}

/** Calorías por día de la semana contra la línea del objetivo. */
export function MealWeekChart({ days, target }: { days: MealDayStatus[]; target: number | null }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (!ref.current) return
    const colors = chartColors()
    const color = (day: MealDayStatus) => day.status === 'en-rango' ? colors.success : day.status === 'bajo' ? colors.accent : day.status === 'excedido' ? colors.danger : colors.neutral
    const chart = new Chart(ref.current, {
      type: 'bar',
      data: {
        labels: days.map((day) => `${DAY_SHORT[day.day - 1]} ${formatDayMonth(day.date).split(' ')[0]}`),
        datasets: [
          { label: 'Calorías', data: days.map((day) => day.kcal), backgroundColor: days.map(color), borderRadius: 8, borderSkipped: false, minBarLength: 3, barPercentage: .72, categoryPercentage: .72 },
          ...(target ? [{ label: 'Objetivo', data: days.map(() => target), type: 'line' as const, borderColor: colors.meta, borderDash: [5, 5], borderWidth: 2, pointRadius: 0, tension: 0 }] : []),
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: { duration: chartMotionDuration() },
        scales: {
          y: { beginAtZero: true, ticks: { color: colors.text, padding: 8, precision: 0 }, grid: { color: colors.grid }, border: { display: false } },
          x: { ticks: { color: colors.text, padding: 8 }, grid: { display: false }, border: { display: false } },
        },
        plugins: { legend: { display: false }, tooltip: { ...chartTooltip(colors), callbacks: { label: (context) => context.datasetIndex === 0 ? `${formatNumber(days[context.dataIndex].kcal, 0)} kcal · ${STATUS_TEXT[days[context.dataIndex].status]}` : `Objetivo: ${formatNumber(target ?? 0, 0)} kcal` } } },
      },
    })
    return () => chart.destroy()
  }, [days, target])
  return (
    <div className="chartCanvas">
      <canvas ref={ref} aria-hidden="true" />
      <table className="srOnly">
        <caption>Calorías por día de la semana</caption>
        <thead><tr><th>Día</th><th>Calorías</th><th>Estado</th></tr></thead>
        <tbody>{days.map((day) => <tr key={day.date}><th>{DAY_SHORT[day.day - 1]} {formatDayMonth(day.date)}</th><td>{formatNumber(day.kcal, 0)}</td><td>{STATUS_TEXT[day.status]}</td></tr>)}</tbody>
      </table>
    </div>
  )
}
