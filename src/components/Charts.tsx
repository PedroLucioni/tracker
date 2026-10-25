import { useEffect, useRef } from 'react'
import Chart from 'chart.js/auto'
import type { AggregatedPoint, HistoryPoint } from '../lib/types'

function theme() {
  const styles = getComputedStyle(document.documentElement)
  const read = (name: string) => styles.getPropertyValue(name).trim()
  return { text: read('--text-muted'), grid: read('--border-subtle'), accent: read('--accent'), success: read('--success'), danger: read('--danger'), meta: read('--warning'), neutral: read('--chart-neutral'), tooltip: read('--surface-high'), white: read('--text-primary') }
}

function animationDuration() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 420
}

const tooltip = (colors: ReturnType<typeof theme>) => ({ backgroundColor: colors.tooltip, titleColor: colors.white, bodyColor: colors.text, borderColor: colors.grid, borderWidth: 1, padding: 12, cornerRadius: 12, displayColors: false })

export function RateChart({ series }: { series: AggregatedPoint[] }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (!ref.current) return
    const colors = theme()
    const chart = new Chart(ref.current, {
      type: 'bar',
      data: { labels: series.map((item) => item.label), datasets: [{ label: '% cumplido', data: series.map((item) => item.rate === null ? 0 : Math.round(item.rate * 100)), backgroundColor: series.map((item) => item.rate === null ? colors.neutral : item.rate >= .8 ? colors.success : item.rate >= .4 ? colors.accent : colors.danger), borderRadius: 8, borderSkipped: false, minBarLength: 4, barPercentage: .72, categoryPercentage: .72 }] },
      options: { responsive: true, maintainAspectRatio: false, animation: { duration: animationDuration() }, scales: { y: { beginAtZero: true, max: 100, ticks: { color: colors.text, callback: (value) => `${value}%`, padding: 8 }, grid: { color: colors.grid }, border: { display: false } }, x: { ticks: { color: colors.text, maxRotation: 35, minRotation: 35, padding: 8 }, grid: { display: false }, border: { display: false } } }, plugins: { legend: { display: false }, tooltip: { ...tooltip(colors), callbacks: { label: (context) => { const item = series[context.dataIndex]; return item.rate === null ? 'Sin objetivos todavía' : `${Math.round(item.rate * 100)}% · ${item.goalCount} objetivo${item.goalCount === 1 ? '' : 's'}` } } } } },
    })
    return () => chart.destroy()
  }, [series])
  return <div className="chartCanvas"><canvas ref={ref} aria-hidden="true" /><table className="srOnly"><caption>Datos de cumplimiento por período</caption><thead><tr><th>Período</th><th>Cumplimiento</th><th>Objetivos medidos</th></tr></thead><tbody>{series.map((item) => <tr key={item.key}><th>{item.label}</th><td>{item.rate === null ? 'Sin datos' : `${Math.round(item.rate * 100)}%`}</td><td>{item.goalCount}</td></tr>)}</tbody></table></div>
}

export function HistoryChart({ series }: { series: HistoryPoint[] }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (!ref.current) return
    const colors = theme()
    const chart = new Chart(ref.current, {
      type: 'bar',
      data: { labels: series.map((item) => item.label), datasets: [{ label: 'Cumplido', data: series.map((item) => item.count), backgroundColor: series.map((item) => item.count >= item.target ? colors.success : colors.accent), borderRadius: 8, borderSkipped: false }, { label: 'Meta', data: series.map((item) => item.target), type: 'line', borderColor: colors.meta, borderDash: [5, 5], borderWidth: 2, pointRadius: 0, tension: .25 }] },
      options: { responsive: true, maintainAspectRatio: false, animation: { duration: animationDuration() }, scales: { y: { beginAtZero: true, ticks: { precision: 0, color: colors.text, padding: 8 }, grid: { color: colors.grid }, border: { display: false } }, x: { ticks: { color: colors.text, maxRotation: 35, minRotation: 35, padding: 8 }, grid: { display: false }, border: { display: false } } }, plugins: { legend: { display: false }, tooltip: tooltip(colors) } },
    })
    return () => chart.destroy()
  }, [series])
  return <div className="chartCanvas"><canvas ref={ref} aria-hidden="true" /><table className="srOnly"><caption>Historial del objetivo por período</caption><thead><tr><th>Período</th><th>Resultado</th><th>Meta</th></tr></thead><tbody>{series.map((item) => <tr key={item.key}><th>{item.label}</th><td>{item.count}</td><td>{item.target}</td></tr>)}</tbody></table></div>
}

export function ChartCard({ title, caption, children }: { title: string; caption?: string; children: React.ReactNode }) {
  return <section className="chartCard"><header><div><h2>{title}</h2>{caption ? <p>{caption}</p> : null}</div></header>{children}</section>
}
