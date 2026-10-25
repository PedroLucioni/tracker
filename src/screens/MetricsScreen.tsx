import { useEffect, useState } from 'react'
import { Activity, CalendarRange, TrendingUp } from 'lucide-react'
import { ChartCard, RateChart } from '../components/Charts'
import { BackButton, ErrorState, LoadingScreen, ScreenHeader } from '../components/ui'
import { getAggregatedMetrics } from '../lib/metrics'
import type { AggregatedMetrics } from '../lib/types'

function average(values: { rate: number | null }[]) {
  const available = values.flatMap((item) => item.rate === null ? [] : [item.rate])
  return available.length ? Math.round(available.reduce((sum, value) => sum + value, 0) / available.length * 100) : null
}

export function MetricsScreen() {
  const [metrics, setMetrics] = useState<AggregatedMetrics | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = useState('')
  const load = async () => {
    setStatus('loading')
    try { setMetrics(await getAggregatedMetrics()); setStatus('ready') }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudieron cargar las métricas.'); setStatus('error') }
  }
  useEffect(() => { void load() }, [])
  if (status === 'loading') return <LoadingScreen cards={3} />
  if (status === 'error' || !metrics) return <div className="screen"><BackButton /><ErrorState message={error} onRetry={() => void load()} /></div>

  const weeklyAverage = average(metrics.weekly)
  const monthlyAverage = average(metrics.monthly)
  const latest = [...metrics.weekly].reverse().find((item) => item.rate !== null)
  return <div className="screen screen--metrics"><BackButton /><ScreenHeader eyebrow="Lectura de progreso" title="Métricas" description="Cumplimiento agregado de todos tus objetivos. Los diarios se integran automáticamente a semana y mes." />
    <div className="metricSummary"><article><span><Activity size={18} />Última semana</span><strong>{latest?.rate == null ? '—' : `${Math.round(latest.rate * 100)}%`}</strong><small>{latest?.goalCount ? `${latest.goalCount} objetivos medidos` : 'Sin datos todavía'}</small></article><article><span><TrendingUp size={18} />Promedio semanal</span><strong>{weeklyAverage == null ? '—' : `${weeklyAverage}%`}</strong><small>últimas {metrics.weekly.length} semanas</small></article><article><span><CalendarRange size={18} />Promedio mensual</span><strong>{monthlyAverage == null ? '—' : `${monthlyAverage}%`}</strong><small>últimos {metrics.monthly.length} meses</small></article></div>
    <div className="chartsGrid"><ChartCard title="Cumplimiento semanal" caption="La escala compara el rendimiento de cada semana."><RateChart series={metrics.weekly} /></ChartCard><ChartCard title="Cumplimiento mensual" caption="Una lectura más estable de tu consistencia."><RateChart series={metrics.monthly} /></ChartCard></div>
    <div className="chartLegend chartLegend--metrics"><span><i className="legendDot legendDot--success" />80% o más</span><span><i className="legendDot legendDot--accent" />40–79%</span><span><i className="legendDot legendDot--danger" />Menos de 40%</span><span><i className="legendDot legendDot--neutral" />Sin objetivos</span></div>
  </div>
}
