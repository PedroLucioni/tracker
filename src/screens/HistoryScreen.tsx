import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, Inbox } from 'lucide-react'
import { GoalCard, type GoalAction } from '../components/GoalCard'
import { BackButton, EmptyState, ErrorState, LoadingScreen, ScreenHeader, Toast } from '../components/ui'
import { listGoals } from '../lib/goals'
import { decrementCounter, getProgress, incrementCounter, toggleBoolean } from '../lib/logs'
import { formatDailyLabel, parseDailyKey, periodKey } from '../lib/periods'
import type { Goal, Progress } from '../lib/types'
import { navigate } from '../app/router'

function shift(date: Date, delta: number) { const result = new Date(date); result.setDate(result.getDate() + delta); return result }
type Entry = { goal: Goal; progress: Progress }

export function HistoryScreen({ date }: { date?: string }) {
  const selectedDate = date ? parseDailyKey(date) : shift(new Date(), -1)
  const key = periodKey('daily', selectedDate)
  const todayKey = periodKey('daily')
  const [entries, setEntries] = useState<Entry[]>([])
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = useState('')
  const [pendingId, setPendingId] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)

  const load = async () => {
    setStatus('loading')
    try {
      const goals = (await listGoals()).filter((goal) => goal.period === 'daily')
      setEntries(await Promise.all(goals.map(async (goal) => ({ goal, progress: await getProgress(goal, selectedDate) }))))
      setStatus('ready')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo cargar el historial.'); setStatus('error') }
  }
  useEffect(() => { void load() }, [key])

  const move = (delta: number) => navigate(`#/history/${periodKey('daily', shift(selectedDate, delta))}`)
  const act = async (entry: Entry, action: GoalAction) => {
    if (pendingId) return
    setPendingId(entry.goal.id)
    try {
      const next = action === 'toggle' ? await toggleBoolean(entry.goal, selectedDate) : action === 'increment' ? await incrementCounter(entry.goal, selectedDate) : await decrementCounter(entry.goal, selectedDate)
      setEntries((current) => current.map((item) => item.goal.id === entry.goal.id ? { ...item, progress: next } : item))
    } catch (cause) { setToast(cause instanceof Error ? cause.message : 'No se pudo guardar el cambio.'); window.setTimeout(() => setToast(null), 3500) }
    finally { setPendingId(null) }
  }

  if (status === 'loading') return <LoadingScreen cards={4} />
  if (status === 'error') return <div className="screen"><BackButton /><ErrorState message={error} onRetry={() => void load()} /></div>

  return <div className="screen"><BackButton /><ScreenHeader eyebrow="Archivo diario" title="Historial" description="Revisá o corregí el cumplimiento de tus objetivos diarios." />
    <div className="dateNavigator"><button onClick={() => move(-1)} aria-label="Día anterior"><ChevronLeft /></button><div><span>{key === todayKey ? 'Hoy' : 'Día seleccionado'}</span><strong>{formatDailyLabel(key)}</strong></div><button onClick={() => move(1)} disabled={key >= todayKey} aria-label="Día siguiente"><ChevronRight /></button></div>
    {entries.length ? <div className="historyList">{entries.map((entry) => <GoalCard key={entry.goal.id} {...entry} pending={pendingId === entry.goal.id} celebrating={false} onAction={(action) => void act(entry, action)} />)}</div> : <EmptyState icon={<Inbox size={34} />} title="No hay objetivos diarios" description="Cuando crees uno, vas a poder revisar y corregir cada fecha desde acá." />}
    <Toast message={toast} tone="error" />
  </div>
}
