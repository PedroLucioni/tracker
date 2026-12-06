import { useEffect, useRef, useState } from 'react'
import { CalendarDays, CalendarRange, MoonStar, Plus, Sprout, SunMedium } from 'lucide-react'
import { GoalCard, GoalSection, type GoalAction } from '../components/GoalCard'
import { Button, EmptyState, ErrorState, LoadingScreen, ScreenHeader, Toast } from '../components/ui'
import { listGoals } from '../lib/goals'
import { decrementCounter, getProgress, incrementCounter, toggleBoolean } from '../lib/logs'
import type { Goal, Period, Progress } from '../lib/types'
import { navigate } from '../app/router'
import { TrainingTodayCard } from '../components/TrainingTodayCard'
import { MealTodayCard } from '../components/MealTodayCard'

const sections: { period: Period; label: string; caption: string; icon: React.ReactNode }[] = [
  { period: 'daily', label: 'Hoy', caption: 'La cadencia que construís todos los días', icon: <SunMedium size={20} /> },
  { period: 'weekly', label: 'Esta semana', caption: 'Objetivos para sostener el ritmo', icon: <CalendarDays size={20} /> },
  { period: 'monthly', label: 'Este mes', caption: 'Las apuestas que necesitan más recorrido', icon: <MoonStar size={20} /> },
]

function greeting() {
  const hour = new Date().getHours()
  if (hour < 6) return 'Buenas noches'
  if (hour < 12) return 'Buenos días'
  if (hour < 20) return 'Buenas tardes'
  return 'Buenas noches'
}

type Entry = { goal: Goal; progress: Progress }

export function DashboardScreen() {
  const [entries, setEntries] = useState<Entry[]>([])
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = useState('')
  const [pendingId, setPendingId] = useState<string | null>(null)
  const [celebratingId, setCelebratingId] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const toastTimer = useRef<number | null>(null)
  const celebrationTimer = useRef<number | null>(null)

  const load = async () => {
    setStatus('loading')
    try {
      const goals = await listGoals()
      const values = await Promise.all(goals.map(async (goal) => ({ goal, progress: await getProgress(goal) })))
      setEntries(values)
      setStatus('ready')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Ocurrió un error inesperado.')
      setStatus('error')
    }
  }

  useEffect(() => {
    void load()
    return () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current)
      if (celebrationTimer.current) window.clearTimeout(celebrationTimer.current)
    }
  }, [])

  const showToast = (message: string, duration: number) => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current)
    setToast(message)
    toastTimer.current = window.setTimeout(() => setToast(null), duration)
  }

  const act = async (entry: Entry, action: GoalAction) => {
    if (pendingId) return
    setPendingId(entry.goal.id)
    const previous = entry.progress
    try {
      const next = action === 'toggle'
        ? await toggleBoolean(entry.goal)
        : action === 'increment'
          ? await incrementCounter(entry.goal)
          : await decrementCounter(entry.goal)
      setEntries((current) => current.map((item) => item.goal.id === entry.goal.id ? { ...item, progress: next } : item))
      if (!previous.done && next.done) {
        setCelebratingId(entry.goal.id)
        showToast(`Objetivo cumplido: ${entry.goal.title}`, 2600)
        if (celebrationTimer.current) window.clearTimeout(celebrationTimer.current)
        celebrationTimer.current = window.setTimeout(() => setCelebratingId(null), 700)
      }
    } catch (cause) {
      showToast(cause instanceof Error ? cause.message : 'No se pudo guardar el cambio.', 3500)
    } finally {
      setPendingId(null)
    }
  }

  if (status === 'loading') return <LoadingScreen cards={5} />
  if (status === 'error') return <ErrorState message={error} onRetry={() => void load()} />

  const done = entries.filter((entry) => entry.progress.done).length
  const percent = entries.length ? Math.round((done / entries.length) * 100) : 0

  return (
    <div className="screen screen--dashboard">
      <ScreenHeader eyebrow="Tu tablero" title={greeting()} description="Un vistazo claro a lo que querés sostener hoy." actions={<Button className="desktopCreate" onClick={() => navigate('#/new')}><Plus size={18} />Nuevo objetivo</Button>} />
      {entries.length ? <section className="progressHero" aria-label="Resumen de progreso"><div><p className="progressHero__label">Progreso activo</p><strong>{done}<span> de {entries.length}</span></strong><p>objetivos cumplidos en su período actual</p></div><div className="progressHero__dial" style={{ '--progress': `${percent * 3.6}deg` } as React.CSSProperties}><span>{percent}%</span></div><CalendarRange className="progressHero__watermark" aria-hidden="true" /></section> : null}
      <section className="todayCards" aria-label="Entrenamiento y comidas de hoy"><TrainingTodayCard /><MealTodayCard /></section>
      {entries.length === 0 ? <EmptyState icon={<Sprout size={34} />} title="Empezá por un objetivo" description="Definí una acción concreta y Tracker se ocupa de que el progreso quede visible." action={<Button onClick={() => navigate('#/new')}><Plus size={18} />Crear objetivo</Button>} /> : sections.map((section) => {
        const items = entries.filter((entry) => entry.goal.period === section.period)
        if (!items.length) return null
        return <GoalSection key={section.period} label={section.label} caption={section.caption} icon={section.icon}>{items.map((entry) => <GoalCard key={entry.goal.id} {...entry} pending={pendingId === entry.goal.id} celebrating={celebratingId === entry.goal.id} onAction={(action) => void act(entry, action)} />)}</GoalSection>
      })}
      <Toast message={toast} tone={toast?.startsWith('Objetivo') ? 'success' : 'error'} />
    </div>
  )
}
