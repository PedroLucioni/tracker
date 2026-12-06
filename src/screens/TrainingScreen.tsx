import { useEffect, useMemo, useRef, useState } from 'react'
import { Activity, CalendarCheck, CalendarPlus, Copy, Dumbbell, Pencil, Percent, Plus, Trash2, Weight } from 'lucide-react'
import { Button, ConfirmDialog, EmptyState, ErrorState, LoadingScreen, ScreenHeader, Toast } from '../components/ui'
import { TrainingWeekNav } from '../components/TrainingWeekNav'
import { TrainingPlanView } from '../components/TrainingPlanView'
import { TrainingSessionCard } from '../components/TrainingSessionCard'
import { TrainingComplianceChart } from '../components/TrainingComplianceChart'
import { TrainingReviewCard } from '../components/TrainingReviewCard'
import { ChartCard } from '../components/Charts'
import '../components/sections.css'
import { errorMessage, formatNumber, formatPercent } from '../lib/forms'
import { getLatestReviews, type LatestReviews } from '../lib/reviews'
import {
  copyTrainingPlan, deleteTrainingPlan, deleteWorkoutSession, getTrainingWeek, listWorkoutSessions, weekCompliance,
  weeklyVolumes, type TrainingWeek, type WorkoutSessionWithSets,
} from '../lib/training'
import { addDays, shiftWeek, todayKey, weekStartOf } from '../lib/week'
import { navigate } from '../app/router'

const HISTORY_WEEKS = 8
const PAGE = 6

interface Data {
  week: TrainingWeek | null
  sessions: WorkoutSessionWithSets[]
  reviews: LatestReviews | null
}

export function TrainingScreen({ week }: { week?: string }) {
  const today = todayKey()
  const weekStart = weekStartOf(week ?? today)
  const [data, setData] = useState<Data | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [visible, setVisible] = useState(PAGE)
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'error' } | null>(null)
  const [confirm, setConfirm] = useState<{ kind: 'plan' } | { kind: 'session'; session: WorkoutSessionWithSets } | null>(null)
  const toastTimer = useRef<number | null>(null)

  useEffect(() => () => { if (toastTimer.current) window.clearTimeout(toastTimer.current) }, [])
  const showToast = (message: string, tone: 'success' | 'error' = 'success') => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current)
    setToast({ message, tone })
    toastTimer.current = window.setTimeout(() => setToast(null), 3000)
  }

  useEffect(() => {
    let cancelled = false
    setStatus('loading')
    setVisible(PAGE)
    void (async () => {
      try {
        const [planWeek, sessions, reviews] = await Promise.all([
          getTrainingWeek(weekStart),
          listWorkoutSessions(shiftWeek(weekStart, -(HISTORY_WEEKS - 1)), addDays(weekStart, 6)),
          getLatestReviews('training'),
        ])
        if (cancelled) return
        setData({ week: planWeek, sessions, reviews })
        setStatus('ready')
      } catch (cause) {
        if (cancelled) return
        setError(errorMessage(cause, 'No se pudo cargar el entrenamiento.'))
        setStatus('error')
      }
    })()
    return () => { cancelled = true }
  }, [weekStart, reloadKey])

  const reload = () => setReloadKey((key) => key + 1)
  const goToWeek = (next: string) => navigate(next === weekStartOf(today) ? '#/training' : `#/training/week/${next}`)

  const compliance = useMemo(() => data ? weekCompliance(weekStart, data.week?.items ?? [], data.sessions, today) : null, [data, weekStart, today])
  const volumes = useMemo(() => data ? weeklyVolumes(data.sessions, Array.from({ length: HISTORY_WEEKS }, (_, index) => shiftWeek(weekStart, index - (HISTORY_WEEKS - 1)))) : [], [data, weekStart])

  const copyPrevious = async () => {
    setBusy(true)
    try {
      await copyTrainingPlan(shiftWeek(weekStart, -1), weekStart)
      showToast('Plan copiado de la semana anterior')
      reload()
    } catch (cause) {
      showToast(errorMessage(cause, 'No se pudo copiar el plan.'), 'error')
    } finally { setBusy(false) }
  }

  const confirmDelete = async () => {
    if (!confirm || !data) return
    setBusy(true)
    try {
      if (confirm.kind === 'plan' && data.week) await deleteTrainingPlan(data.week.plan.id)
      else if (confirm.kind === 'session') await deleteWorkoutSession(confirm.session.id)
      showToast(confirm.kind === 'plan' ? 'Plan eliminado' : 'Sesión eliminada')
      setConfirm(null)
      reload()
    } catch (cause) {
      showToast(errorMessage(cause, 'No se pudo eliminar.'), 'error')
    } finally { setBusy(false) }
  }

  const header = <ScreenHeader eyebrow="Entrenamiento" title="Tu semana" description="El plan de la semana, lo que entrenaste y cómo vas contra lo planificado." actions={<Button onClick={() => navigate('#/training/log')}><Plus size={18} aria-hidden="true" />Registrar sesión</Button>} />
  if (status === 'loading' && !data) return <div className="screen">{header}<LoadingScreen cards={3} /></div>
  if (status === 'error' || !data || !compliance) return <div className="screen">{header}<ErrorState message={error} onRetry={reload} /></div>

  const plan = data.week
  const weekSessions = data.sessions.filter((session) => session.performed_on >= weekStart && session.performed_on <= addDays(weekStart, 6))
  const shown = data.sessions.slice(0, visible)

  return (
    <div className="screen" aria-busy={status === 'loading'}>
      {header}
      <TrainingWeekNav weekStart={weekStart} onChange={goToWeek} />
      <div className="sectionStack">
        <section aria-labelledby="training-plan-title">
          <div className="sectionHead">
            <div><h2 id="training-plan-title">Plan de la semana</h2></div>
            {plan ? (
              <div className="sectionHead__actions">
                <Button variant="secondary" className="button--small" onClick={() => navigate(`#/training/plan/${weekStart}`)}><Pencil size={16} aria-hidden="true" />Editar</Button>
                <Button variant="danger" className="button--small" onClick={() => setConfirm({ kind: 'plan' })}><Trash2 size={16} aria-hidden="true" />Eliminar</Button>
              </div>
            ) : null}
          </div>
          {plan ? <TrainingPlanView plan={plan.plan} items={plan.items} days={compliance.days} /> : (
            <EmptyState icon={<Dumbbell size={34} />} title="Esta semana no tiene plan" description="Armalo a mano o copiá el de la semana anterior y ajustalo. También lo puede cargar el agente de ChatGPT."
              action={<div className="headerActions" style={{ justifyContent: 'center' }}><Button onClick={() => navigate(`#/training/plan/${weekStart}`)}><CalendarPlus size={18} aria-hidden="true" />Crear plan</Button><Button variant="secondary" loading={busy} onClick={() => void copyPrevious()}><Copy size={18} aria-hidden="true" />Copiar semana anterior</Button></div>} />
          )}
        </section>

        <section aria-labelledby="training-compliance-title">
          <div className="sectionHead"><div><h2 id="training-compliance-title">Cumplimiento</h2><p>Días entrenados contra días planificados y volumen total (reps × kg).</p></div></div>
          <div className="statGrid">
            <article><span><CalendarCheck size={16} aria-hidden="true" />Días entrenados</span><strong>{compliance.plannedDays ? `${compliance.completedDays} de ${compliance.plannedDays}` : compliance.completedDays}</strong><small>{compliance.extraDays ? `+${compliance.extraDays} fuera del plan` : plan ? 'según el plan' : 'sin plan'}</small></article>
            <article><span><Percent size={16} aria-hidden="true" />Cumplimiento</span><strong>{formatPercent(compliance.adherence)}</strong><small>{compliance.adherence === null ? 'Necesita un plan' : 'de los días planificados'}</small></article>
            <article><span><Activity size={16} aria-hidden="true" />Sesiones</span><strong>{compliance.sessionCount}</strong><small>esta semana</small></article>
            <article><span><Weight size={16} aria-hidden="true" />Volumen</span><strong>{formatNumber(compliance.volume, 0)} kg</strong><small>reps × peso</small></article>
          </div>
          <ChartCard title="Volumen por semana" caption={`Últimas ${HISTORY_WEEKS} semanas. La semana elegida está resaltada.`}><TrainingComplianceChart points={volumes} selectedWeek={weekStart} /></ChartCard>
        </section>

        <section aria-labelledby="training-history-title">
          <div className="sectionHead"><div><h2 id="training-history-title">Historial de sesiones</h2><p>{weekSessions.length ? `${weekSessions.length} en la semana elegida · ` : ''}últimas {HISTORY_WEEKS} semanas</p></div></div>
          {data.sessions.length === 0 ? <EmptyState icon={<Activity size={34} />} title="Todavía no registraste sesiones" description="Cargá series, repeticiones y peso para ver tu progreso." action={<Button onClick={() => navigate('#/training/log')}><Plus size={18} aria-hidden="true" />Registrar sesión</Button>} /> : (
            <>
              <div className="sessionList">{shown.map((session) => <TrainingSessionCard key={session.id} session={session} onDelete={(target) => setConfirm({ kind: 'session', session: target })} />)}</div>
              {visible < data.sessions.length ? <div style={{ marginTop: 12 }}><Button variant="secondary" onClick={() => setVisible((count) => count + PAGE)}>Ver más sesiones</Button></div> : null}
            </>
          )}
        </section>

        <TrainingReviewCard reviews={data.reviews} />
      </div>

      <ConfirmDialog open={confirm !== null} pending={busy} title={confirm?.kind === 'plan' ? '¿Eliminar el plan de la semana?' : '¿Eliminar esta sesión?'} description={confirm?.kind === 'plan' ? 'Se borran los ejercicios del plan. Las sesiones que registraste se conservan.' : 'Se borran la sesión y todas sus series. No se puede deshacer.'} confirmLabel="Eliminar" onConfirm={() => void confirmDelete()} onClose={() => setConfirm(null)} />
      <Toast message={toast?.message ?? null} tone={toast?.tone} />
    </div>
  )
}
