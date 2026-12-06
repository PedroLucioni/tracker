import { useState } from 'react'
import { Copy, Plus, Save, Trash2 } from 'lucide-react'
import { Button, Field, IconButton, TextInput } from './ui'
import { cleanText, errorMessage } from '../lib/forms'
import { draftsToPlanItems, emptyPlanItemDraft, saveTrainingPlan, type PlanItemDraft } from '../lib/training'
import type { DayOfWeek } from '../lib/types'
import { DAYS, DAY_NAMES, dateForDay, formatDayMonth } from '../lib/week'
import { navigate } from '../app/router'
import './sections.css'

export interface TrainingPlanSeed {
  title: string
  notes: string
  items: PlanItemDraft[]
}

interface Props {
  weekStart: string
  /** `null` = plan nuevo. */
  planId: string | null
  seed: TrainingPlanSeed
  /** Solo para planes nuevos: trae el plan de la semana anterior al formulario. */
  onCopyPrevious?: () => void
  copying?: boolean
}

/** Formulario de plan semanal: ejercicios por día con series, reps, peso objetivo y notas. */
export function TrainingPlanEditor({ weekStart, planId, seed, onCopyPrevious, copying }: Props) {
  const [title, setTitle] = useState(seed.title)
  const [notes, setNotes] = useState(seed.notes)
  const [items, setItems] = useState<PlanItemDraft[]>(seed.items)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  const update = (key: string, patch: Partial<PlanItemDraft>) => setItems((current) => current.map((item) => item.key === key ? { ...item, ...patch } : item))
  const remove = (key: string) => setItems((current) => current.filter((item) => item.key !== key))
  const add = (day: DayOfWeek) => setItems((current) => [...current, emptyPlanItemDraft(day)])
  const back = () => navigate(`#/training/week/${weekStart}`)

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (pending) return
    if (!title.trim()) { setError('Ponele un título al plan.'); return }
    const parsed = draftsToPlanItems(items)
    if (!parsed.ok) { setError(parsed.error); return }
    setPending(true)
    setError('')
    try {
      await saveTrainingPlan({ weekStart, planId, title, notes: cleanText(notes), items: parsed.value })
      navigate(`#/training/week/${weekStart}`)
    } catch (cause) {
      setError(errorMessage(cause, 'No se pudo guardar el plan.'))
      setPending(false)
    }
  }

  return (
    <form className="editorStack" onSubmit={(event) => void submit(event)} noValidate>
      <section className="editorCard">
        <div className="editorCard__head">
          <h2>Datos del plan</h2>
          {onCopyPrevious ? <Button type="button" variant="secondary" className="button--small" loading={copying} onClick={onCopyPrevious}><Copy size={16} aria-hidden="true" />Copiar de la semana anterior</Button> : null}
        </div>
        <Field label="Título"><TextInput value={title} onChange={(event) => setTitle(event.target.value)} maxLength={80} placeholder="Por ejemplo: Fuerza, semana 3" /></Field>
        <Field label="Notas" hint="Opcional: enfoque de la semana, lesiones, recordatorios."><textarea className="input" value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={500} /></Field>
      </section>

      {DAYS.map((day) => {
        const dayItems = items.filter((item) => item.day_of_week === day)
        const dayName = DAY_NAMES[day - 1]
        return (
          <section key={day} className="editorCard" aria-label={dayName}>
            <div className="editorCard__head">
              <h2>{dayName} <small style={{ color: 'var(--text-muted)', fontWeight: 500 }}>{formatDayMonth(dateForDay(weekStart, day))}</small></h2>
              <Button type="button" variant="secondary" className="button--small" onClick={() => add(day)}><Plus size={16} aria-hidden="true" />Ejercicio</Button>
            </div>
            {dayItems.length === 0 ? <p className="dayCard__empty">Descanso. Agregá un ejercicio si querés entrenar este día.</p> : (
              <div className="editorRows">
                {dayItems.map((item, index) => (
                  <div key={item.key} className="editorRow" role="group" aria-label={`${dayName}, ejercicio ${index + 1}`}>
                    <div className="editorRow__fields">
                      <TextInput className="input input--compact" aria-label="Ejercicio" placeholder="Ejercicio" value={item.exercise} maxLength={80} onChange={(event) => update(item.key, { exercise: event.target.value })} />
                      <TextInput className="input input--compact" aria-label="Series" placeholder="Series" inputMode="numeric" value={item.sets} onChange={(event) => update(item.key, { sets: event.target.value })} />
                      <TextInput className="input input--compact" aria-label="Repeticiones (ej. 8-10)" placeholder="Reps (8-10)" value={item.reps} maxLength={20} onChange={(event) => update(item.key, { reps: event.target.value })} />
                      <TextInput className="input input--compact" aria-label="Peso objetivo en kilos" placeholder="Peso (kg)" inputMode="decimal" value={item.weight} onChange={(event) => update(item.key, { weight: event.target.value })} />
                      <div className="span-all"><TextInput className="input input--compact" aria-label="Notas del ejercicio" placeholder="Notas (opcional)" value={item.notes} maxLength={200} onChange={(event) => update(item.key, { notes: event.target.value })} /></div>
                    </div>
                    <div className="editorRow__foot"><IconButton label={`Quitar ${item.exercise.trim() || `ejercicio ${index + 1}`} de ${dayName}`} onClick={() => remove(item.key)}><Trash2 size={18} /></IconButton></div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )
      })}

      {error ? <p className="formError" role="alert">{error}</p> : null}
      <div className="formActions"><Button type="button" variant="secondary" onClick={back} disabled={pending}>Cancelar</Button><Button type="submit" loading={pending}><Save size={18} aria-hidden="true" />Guardar plan</Button></div>
    </form>
  )
}
