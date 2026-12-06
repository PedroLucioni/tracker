import { useEffect, useState } from 'react'
import { BackButton, ErrorState, LoadingScreen, ScreenHeader } from '../components/ui'
import { MealPlanEditor, type MealPlanSeed } from '../components/MealPlanEditor'
import '../components/sections.css'
import { errorMessage } from '../lib/forms'
import { getMealWeek, mealItemToDraft, type MealWeek } from '../lib/meals'
import type { MealPlan } from '../lib/types'
import { formatWeekRange, shiftWeek, weekStartOf } from '../lib/week'

const text = (value: number | null) => (value === null ? '' : String(value))

function toSeed(plan: MealPlan | null, items: MealWeek['items'], fallbackTitle: string): MealPlanSeed {
  return {
    title: plan?.title ?? fallbackTitle,
    notes: plan?.notes ?? '',
    targets: { kcal: text(plan?.target_kcal ?? null), protein_g: text(plan?.target_protein_g ?? null), carbs_g: text(plan?.target_carbs_g ?? null), fat_g: text(plan?.target_fat_g ?? null) },
    items: items.map(mealItemToDraft),
  }
}

/** Crear o editar el plan de comidas de una semana (#/meals/plan/YYYY-MM-DD). */
export function MealPlanScreen({ weekStart: rawWeek }: { weekStart: string }) {
  const weekStart = weekStartOf(rawWeek)
  const [week, setWeek] = useState<MealWeek | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = useState('')
  const [seed, setSeed] = useState<{ version: number; value: MealPlanSeed } | null>(null)
  const [copying, setCopying] = useState(false)
  const [copyError, setCopyError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    setStatus('loading')
    void (async () => {
      try {
        const existing = await getMealWeek(weekStart)
        if (cancelled) return
        setWeek(existing)
        setSeed({ version: 0, value: toSeed(existing?.plan ?? null, existing?.items ?? [], `Semana del ${formatWeekRange(weekStart)}`) })
        setStatus('ready')
      } catch (cause) {
        if (cancelled) return
        setError(errorMessage(cause, 'No se pudo cargar el plan.'))
        setStatus('error')
      }
    })()
    return () => { cancelled = true }
  }, [weekStart, reloadKey])

  const copyPrevious = async () => {
    setCopying(true)
    setCopyError('')
    try {
      const previous = await getMealWeek(shiftWeek(weekStart, -1))
      if (!previous) { setCopyError('La semana anterior no tiene un plan para copiar.'); return }
      setSeed((current) => ({ version: (current?.version ?? 0) + 1, value: toSeed(previous.plan, previous.items, previous.plan.title) }))
    } catch (cause) {
      setCopyError(errorMessage(cause, 'No se pudo copiar el plan.'))
    } finally { setCopying(false) }
  }

  const back = <BackButton fallback={`#/meals/day/${weekStart}`} />
  if (status === 'loading') return <div className="screen">{back}<LoadingScreen cards={3} /></div>
  if (status === 'error' || !seed) return <div className="screen">{back}<ErrorState message={error} onRetry={() => setReloadKey((key) => key + 1)} /></div>

  return (
    <div className="screen">
      {back}
      <ScreenHeader eyebrow={`Semana del ${formatWeekRange(weekStart)}`} title={week ? 'Editar plan de comidas' : 'Crear plan de comidas'} description="Objetivos diarios y comidas por franja. Lo que no tenga día se repite todos los días." />
      {copyError ? <p className="formError" role="alert">{copyError}</p> : null}
      <MealPlanEditor key={seed.version} weekStart={weekStart} planId={week?.plan.id ?? null} seed={seed.value} onCopyPrevious={week ? undefined : () => void copyPrevious()} copying={copying} />
    </div>
  )
}
