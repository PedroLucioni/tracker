import { useEffect, useState } from 'react'
import { ListRestart, Plus, Save, Trash2 } from 'lucide-react'
import { BackButton, Button, Field, IconButton, ScreenHeader, SelectInput, TextInput } from '../components/ui'
import '../components/sections.css'
import { cleanText, errorMessage } from '../lib/forms'
import {
  createWorkoutSession, draftsToSets, emptyExerciseDraft, emptySetDraft, getTrainingWeek, groupItemsByDay, prefillExercises,
  type ExerciseDraft, type TrainingWeek,
} from '../lib/training'
import type { DayOfWeek } from '../lib/types'
import { DAYS, DAY_NAMES, dayOfWeek, formatDayMonth, isDateKey, todayKey, weekStartOf } from '../lib/week'
import { navigate } from '../app/router'

/** Registrar una sesión (#/training/log): fecha, día del plan y series por ejercicio. */
export function TrainingLogScreen() {
  const today = todayKey()
  const [date, setDate] = useState(today)
  const [dayChoice, setDayChoice] = useState<string>(String(dayOfWeek(today)))
  const [plan, setPlan] = useState<TrainingWeek | null>(null)
  const [planStatus, setPlanStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [planError, setPlanError] = useState('')
  const [exercises, setExercises] = useState<ExerciseDraft[]>([emptyExerciseDraft()])
  const [dirty, setDirty] = useState(false)
  const [notes, setNotes] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  const validDate = isDateKey(date)
  const weekStart = validDate ? weekStartOf(date) : null

  useEffect(() => {
    if (!weekStart) return
    let cancelled = false
    setPlanStatus('loading')
    void (async () => {
      try {
        const loaded = await getTrainingWeek(weekStart)
        if (cancelled) return
        setPlan(loaded)
        setPlanStatus('ready')
      } catch (cause) {
        if (cancelled) return
        setPlan(null)
        setPlanError(errorMessage(cause, 'No se pudo cargar el plan.'))
        setPlanStatus('error')
      }
    })()
    return () => { cancelled = true }
  }, [weekStart])

  const dayItems = plan && dayChoice ? groupItemsByDay(plan.items)[Number(dayChoice) as DayOfWeek] : []

  // Precarga los ejercicios del día del plan mientras el usuario no haya tocado nada.
  useEffect(() => {
    if (dirty || planStatus === 'loading') return
    const prefilled = prefillExercises(dayItems)
    setExercises(prefilled.length ? prefilled : [emptyExerciseDraft()])
  }, [plan, dayChoice, planStatus, dirty]) // eslint-disable-line react-hooks/exhaustive-deps

  const edit = (change: (current: ExerciseDraft[]) => ExerciseDraft[]) => { setDirty(true); setExercises(change) }
  const patchExercise = (key: string, patch: Partial<ExerciseDraft>) => edit((current) => current.map((item) => item.key === key ? { ...item, ...patch } : item))
  const patchSet = (exerciseKey: string, setKey: string, patch: { reps?: string; weight?: string; rpe?: string }) => edit((current) => current.map((item) => item.key === exerciseKey ? { ...item, sets: item.sets.map((set) => set.key === setKey ? { ...set, ...patch } : set) } : item))
  const addSet = (exerciseKey: string) => edit((current) => current.map((item) => {
    if (item.key !== exerciseKey) return item
    const last = item.sets[item.sets.length - 1]
    return { ...item, sets: [...item.sets, emptySetDraft(last ? { reps: last.reps, weight: last.weight } : undefined)] }
  }))
  const removeSet = (exerciseKey: string, setKey: string) => edit((current) => current.map((item) => item.key === exerciseKey ? { ...item, sets: item.sets.filter((set) => set.key !== setKey) } : item))
  const reloadFromPlan = () => {
    const prefilled = prefillExercises(dayItems)
    setExercises(prefilled.length ? prefilled : [emptyExerciseDraft()])
    setDirty(false)
  }

  const changeDate = (value: string) => {
    setDate(value)
    if (isDateKey(value)) setDayChoice(String(dayOfWeek(value)))
  }

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (pending) return
    if (!validDate || !weekStart) { setError('Elegí una fecha válida.'); return }
    const parsed = draftsToSets(exercises)
    if (!parsed.ok) { setError(parsed.error); return }
    setPending(true)
    setError('')
    try {
      await createWorkoutSession({
        performedOn: date,
        planId: plan?.plan.id ?? null,
        dayOfWeek: dayChoice ? (Number(dayChoice) as DayOfWeek) : null,
        notes: cleanText(notes),
        sets: parsed.value,
      })
      navigate(`#/training/week/${weekStart}`)
    } catch (cause) {
      setError(errorMessage(cause, 'No se pudo guardar la sesión.'))
      setPending(false)
    }
  }

  return (
    <div className="screen">
      <BackButton fallback="#/training" />
      <ScreenHeader eyebrow="Entrenamiento" title="Registrar sesión" description="Cargá lo que hiciste. Si elegís un día del plan, se precargan sus ejercicios." />
      <form className="editorStack" onSubmit={(event) => void submit(event)} noValidate>
        <section className="editorCard">
          <div className="fieldRow">
            <Field label="Fecha"><TextInput type="date" value={date} max={today} onChange={(event) => changeDate(event.target.value)} /></Field>
            <Field label="Día del plan">
              <SelectInput value={dayChoice} onChange={(event) => { setDayChoice(event.target.value) }}>
                <option value="">Sin día del plan (libre)</option>
                {DAYS.map((day) => {
                  const count = plan ? groupItemsByDay(plan.items)[day].length : 0
                  return <option key={day} value={day}>{DAY_NAMES[day - 1]}{count ? ` · ${count} ${count === 1 ? 'ejercicio' : 'ejercicios'}` : ''}</option>
                })}
              </SelectInput>
            </Field>
          </div>
          {planStatus === 'loading' ? <p className="infoNote" role="status">Buscando el plan de la semana…</p> : null}
          {planStatus === 'error' ? <p className="infoNote" role="status">{planError} Podés registrar la sesión igual, sin plan.</p> : null}
          {planStatus === 'ready' && !plan ? <p className="infoNote">La semana del {weekStart ? formatDayMonth(weekStart) : ''} no tiene plan. Cargá los ejercicios a mano.</p> : null}
          {planStatus === 'ready' && plan && dayChoice && dayItems.length === 0 ? <p className="infoNote">{DAY_NAMES[Number(dayChoice) - 1]} es un día de descanso en el plan. Cargá los ejercicios a mano.</p> : null}
          {dirty && dayItems.length ? <div><Button type="button" variant="secondary" className="button--small" onClick={reloadFromPlan}><ListRestart size={16} aria-hidden="true" />Precargar ejercicios del día</Button></div> : null}
        </section>

        {exercises.map((exercise, index) => (
          <section key={exercise.key} className="exerciseCard" aria-label={`Ejercicio ${index + 1}`}>
            <div className="exerciseCard__head">
              <TextInput className="input input--compact" aria-label={`Nombre del ejercicio ${index + 1}`} placeholder="Ejercicio" value={exercise.exercise} maxLength={80} onChange={(event) => patchExercise(exercise.key, { exercise: event.target.value })} />
              <IconButton label={`Quitar ${exercise.exercise.trim() || `ejercicio ${index + 1}`}`} onClick={() => edit((current) => current.filter((item) => item.key !== exercise.key))}><Trash2 size={18} /></IconButton>
            </div>
            <div className="setRow setRow__head" aria-hidden="true"><span>#</span><span>Reps</span><span>Kg</span><span>RPE</span><span /></div>
            {exercise.sets.map((set, setIndex) => (
              <div key={set.key} className="setRow" role="group" aria-label={`Serie ${setIndex + 1} de ${exercise.exercise.trim() || `ejercicio ${index + 1}`}`}>
                <span className="setRow__n">{setIndex + 1}</span>
                <TextInput className="input input--compact" aria-label="Repeticiones" inputMode="numeric" value={set.reps} onChange={(event) => patchSet(exercise.key, set.key, { reps: event.target.value })} />
                <TextInput className="input input--compact" aria-label="Peso en kilos" inputMode="decimal" value={set.weight} onChange={(event) => patchSet(exercise.key, set.key, { weight: event.target.value })} />
                <TextInput className="input input--compact" aria-label="RPE" inputMode="decimal" value={set.rpe} onChange={(event) => patchSet(exercise.key, set.key, { rpe: event.target.value })} />
                <IconButton label={`Quitar serie ${setIndex + 1}`} onClick={() => removeSet(exercise.key, set.key)}><Trash2 size={16} /></IconButton>
              </div>
            ))}
            <div className="exerciseCard__actions"><Button type="button" variant="secondary" className="button--small" onClick={() => addSet(exercise.key)}><Plus size={16} aria-hidden="true" />Agregar serie</Button></div>
          </section>
        ))}
        <div><Button type="button" variant="secondary" onClick={() => edit((current) => [...current, emptyExerciseDraft()])}><Plus size={18} aria-hidden="true" />Agregar ejercicio</Button></div>

        <section className="editorCard">
          <Field label="Notas" hint="Opcional: cómo te sentiste, molestias, cambios."><textarea className="input" value={notes} maxLength={500} onChange={(event) => setNotes(event.target.value)} /></Field>
        </section>

        {error ? <p className="formError" role="alert">{error}</p> : null}
        <div className="formActions"><Button type="button" variant="secondary" disabled={pending} onClick={() => navigate('#/training')}>Cancelar</Button><Button type="submit" loading={pending}><Save size={18} aria-hidden="true" />Guardar sesión</Button></div>
      </form>
    </div>
  )
}
