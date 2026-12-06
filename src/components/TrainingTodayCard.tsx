import { useEffect, useState } from 'react'
import { ChevronRight, Dumbbell } from 'lucide-react'
import { Skeleton } from './ui'
import { errorMessage } from '../lib/forms'
import { getTrainingWeek, groupItemsByDay, listWorkoutSessions } from '../lib/training'
import type { TrainingPlanItem } from '../lib/types'
import { DAY_NAMES, dayOfWeek, todayKey, weekStartOf } from '../lib/week'
import './sections.css'

type State =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; planned: boolean; items: TrainingPlanItem[]; trained: boolean }

/** Tarjeta compacta del inicio: qué toca entrenar hoy. Lleva a #/training. */
export function TrainingTodayCard() {
  const [state, setState] = useState<State>({ status: 'loading' })
  useEffect(() => {
    let cancelled = false
    const today = todayKey()
    void (async () => {
      try {
        const [week, sessions] = await Promise.all([getTrainingWeek(weekStartOf(today)), listWorkoutSessions(today, today)])
        if (cancelled) return
        setState({ status: 'ready', planned: Boolean(week), items: week ? groupItemsByDay(week.items)[dayOfWeek(today)] : [], trained: sessions.length > 0 })
      } catch (cause) {
        if (!cancelled) setState({ status: 'error', message: errorMessage(cause, 'No se pudo cargar.') })
      }
    })()
    return () => { cancelled = true }
  }, [])

  const dayName = DAY_NAMES[dayOfWeek(todayKey()) - 1]
  return (
    <a className="todayCard" href="#/training" aria-label="Entrenamiento de hoy: ir a Entrenamiento" aria-busy={state.status === 'loading'}>
      <span className="todayCard__head"><Dumbbell size={16} aria-hidden="true" />Entrenamiento de hoy</span>
      {state.status === 'loading' ? <><Skeleton variant="line" /><Skeleton variant="line" /></> : null}
      {state.status === 'error' ? <p>No pudimos cargar el entrenamiento. Tocá para abrirlo.</p> : null}
      {state.status === 'ready' ? (
        <>
          <h3>{!state.planned ? 'Sin plan esta semana' : state.items.length === 0 ? `${dayName}: descanso` : `${dayName}: ${state.items.length} ${state.items.length === 1 ? 'ejercicio' : 'ejercicios'}`}</h3>
          {state.items.length ? <p>{state.items.slice(0, 3).map((item) => item.exercise).join(' · ')}{state.items.length > 3 ? ` y ${state.items.length - 3} más` : ''}</p> : <p>{state.planned ? 'Hoy no hay ejercicios planificados.' : 'Creá el plan de la semana para empezar.'}</p>}
        </>
      ) : null}
      <span className="todayCard__foot">
        {state.status === 'ready' && state.trained ? <span className="badge badge--done">Entrenado hoy</span> : <span>{state.status === 'ready' && state.items.length ? 'Pendiente' : ''}</span>}
        <ChevronRight size={18} aria-hidden="true" />
      </span>
    </a>
  )
}
