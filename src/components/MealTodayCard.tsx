import { useEffect, useState } from 'react'
import { ChevronRight, UtensilsCrossed } from 'lucide-react'
import { Skeleton } from './ui'
import { MealMacroBars } from './MealMacroBars'
import { errorMessage } from '../lib/forms'
import { getMealWeek, listMealLogsForDay, macroTargets, sumMacros, type MacroKey, type MacroTotals } from '../lib/meals'
import { todayKey, weekStartOf } from '../lib/week'
import './sections.css'

type State =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; count: number; totals: MacroTotals; targets: Record<MacroKey, number | null> }

/** Tarjeta compacta del inicio: comidas de hoy y calorías contra el objetivo. Lleva a #/meals. */
export function MealTodayCard() {
  const [state, setState] = useState<State>({ status: 'loading' })
  useEffect(() => {
    let cancelled = false
    const today = todayKey()
    void (async () => {
      try {
        const [week, logs] = await Promise.all([getMealWeek(weekStartOf(today)), listMealLogsForDay(today)])
        if (cancelled) return
        setState({ status: 'ready', count: logs.length, totals: sumMacros(logs), targets: macroTargets(week?.plan ?? null) })
      } catch (cause) {
        if (!cancelled) setState({ status: 'error', message: errorMessage(cause, 'No se pudo cargar.') })
      }
    })()
    return () => { cancelled = true }
  }, [])

  return (
    <a className="todayCard" href="#/meals" aria-label="Comidas de hoy: ir a Comidas" aria-busy={state.status === 'loading'}>
      <span className="todayCard__head"><UtensilsCrossed size={16} aria-hidden="true" />Comidas de hoy</span>
      {state.status === 'loading' ? <><Skeleton variant="line" /><Skeleton variant="line" /></> : null}
      {state.status === 'error' ? <p>No pudimos cargar las comidas. Tocá para abrirlas.</p> : null}
      {state.status === 'ready' ? (
        <>
          <h3>{state.count === 0 ? 'Todavía no registraste comidas' : `${state.count} ${state.count === 1 ? 'comida registrada' : 'comidas registradas'}`}</h3>
          {state.count === 0 && state.targets.kcal === null ? <p>Registrá lo que comés y seguí tus calorías.</p> : <MealMacroBars totals={state.totals} targets={state.targets} only={['kcal']} />}
        </>
      ) : null}
      <span className="todayCard__foot"><span /><ChevronRight size={18} aria-hidden="true" /></span>
    </a>
  )
}
