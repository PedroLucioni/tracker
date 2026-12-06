import { useEffect, useState } from 'react'
import { BackButton, ErrorState, LoadingScreen, ScreenHeader } from '../components/ui'
import { TrainingPlanEditor, type TrainingPlanSeed } from '../components/TrainingPlanEditor'
import { errorMessage } from '../lib/forms'
import { getTrainingWeek, itemToDraft, type TrainingWeek } from '../lib/training'
import { formatWeekRange, shiftWeek, weekStartOf } from '../lib/week'
import '../components/sections.css'

/** Crear o editar el plan de una semana (#/training/plan/YYYY-MM-DD). */
export function TrainingPlanScreen({ weekStart: rawWeek }: { weekStart: string }) {
  const weekStart = weekStartOf(rawWeek)
  const [week, setWeek] = useState<TrainingWeek | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = useState('')
  const [seed, setSeed] = useState<{ version: number; value: TrainingPlanSeed } | null>(null)
  const [copying, setCopying] = useState(false)
  const [copyError, setCopyError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    setStatus('loading')
    void (async () => {
      try {
        const existing = await getTrainingWeek(weekStart)
        if (cancelled) return
        setWeek(existing)
        setSeed({
          version: 0,
          value: {
            title: existing?.plan.title ?? `Semana del ${formatWeekRange(weekStart)}`,
            notes: existing?.plan.notes ?? '',
            items: existing?.items.map(itemToDraft) ?? [],
          },
        })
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
      const previous = await getTrainingWeek(shiftWeek(weekStart, -1))
      if (!previous) { setCopyError('La semana anterior no tiene un plan para copiar.'); return }
      setSeed((current) => ({ version: (current?.version ?? 0) + 1, value: { title: previous.plan.title, notes: previous.plan.notes ?? '', items: previous.items.map(itemToDraft) } }))
    } catch (cause) {
      setCopyError(errorMessage(cause, 'No se pudo copiar el plan.'))
    } finally { setCopying(false) }
  }

  const back = <BackButton fallback={`#/training/week/${weekStart}`} />
  if (status === 'loading') return <div className="screen">{back}<LoadingScreen cards={3} /></div>
  if (status === 'error' || !seed) return <div className="screen">{back}<ErrorState message={error} onRetry={() => setReloadKey((key) => key + 1)} /></div>

  return (
    <div className="screen">
      {back}
      <ScreenHeader eyebrow={`Semana del ${formatWeekRange(weekStart)}`} title={week ? 'Editar plan' : 'Crear plan'} description="Cargá los ejercicios de cada día. Los días sin ejercicios cuentan como descanso." />
      {copyError ? <p className="formError" role="alert">{copyError}</p> : null}
      <TrainingPlanEditor key={seed.version} weekStart={weekStart} planId={week?.plan.id ?? null} seed={seed.value} onCopyPrevious={week ? undefined : () => void copyPrevious()} copying={copying} />
    </div>
  )
}
