import { useEffect, useState } from 'react'
import { Archive, CalendarDays, Hash, Target } from 'lucide-react'
import { navigate } from '../app/router'
import { ChartCard, HistoryChart } from '../components/Charts'
import { BackButton, Button, ConfirmDialog, ErrorState, LoadingScreen, ScreenHeader } from '../components/ui'
import { deactivateGoal, getGoal } from '../lib/goals'
import { getHistory } from '../lib/logs'
import type { Goal, HistoryPoint } from '../lib/types'

const periodLabel = { daily: 'Diario', weekly: 'Semanal', monthly: 'Mensual' }

export function GoalDetailScreen({ goalId }: { goalId: string }) {
  const [goal, setGoal] = useState<Goal | null>(null)
  const [history, setHistory] = useState<HistoryPoint[]>([])
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const load = async () => {
    setStatus('loading')
    try {
      const found = await getGoal(goalId)
      const points = await getHistory(found, 10)
      setGoal(found); setHistory(points); setStatus('ready')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo cargar el objetivo.'); setStatus('error') }
  }
  useEffect(() => { void load() }, [goalId])

  const remove = async () => {
    if (!goal) return
    setDeleting(true)
    try { await deactivateGoal(goal.id); navigate('#/') }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo archivar el objetivo.'); setDeleting(false); setConfirming(false) }
  }

  if (status === 'loading') return <LoadingScreen cards={3} />
  if (status === 'error' || !goal) return <div className="screen"><BackButton /><ErrorState message={error} onRetry={() => void load()} /></div>

  const completed = history.filter((point) => point.count >= point.target).length
  return <div className="screen"><BackButton /><ScreenHeader eyebrow="Detalle del objetivo" title={goal.title} description="El comportamiento histórico del objetivo, sin ruido ni promedios engañosos." />
    <div className="detailStats"><div><CalendarDays /><span>Frecuencia<strong>{periodLabel[goal.period]}</strong></span></div><div>{goal.mode === 'counter' ? <Hash /> : <Target />}<span>Tipo<strong>{goal.mode === 'counter' ? `Meta de ${goal.target_count}` : 'Una vez'}</strong></span></div><div><Target /><span>Períodos cumplidos<strong>{completed} de {history.length}</strong></span></div></div>
    <ChartCard title="Últimos períodos" caption="Las barras muestran el resultado real; la línea punteada marca la meta."><HistoryChart series={history} /><div className="chartLegend"><span><i className="legendDot legendDot--success" />Cumplido</span><span><i className="legendDot legendDot--accent" />En progreso</span><span><i className="legendLine" />Meta</span></div></ChartCard>
    {error ? <p className="formError" role="alert">{error}</p> : null}
    <section className="dangerZone"><div><h2>Archivar objetivo</h2><p>Deja de aparecer en el tablero. Su historial se conserva.</p></div><Button variant="danger" onClick={() => setConfirming(true)}><Archive size={18} />Archivar</Button></section>
    <ConfirmDialog open={confirming} title={`¿Archivar “${goal.title}”?`} description="El objetivo dejará de aparecer en el tablero, pero sus registros históricos seguirán guardados." confirmLabel="Sí, archivar" pending={deleting} onClose={() => setConfirming(false)} onConfirm={() => void remove()} />
  </div>
}
