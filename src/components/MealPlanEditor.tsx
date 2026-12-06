import { useState } from 'react'
import { Copy, Plus, Save, Trash2 } from 'lucide-react'
import { Button, Field, IconButton, SelectInput, TextInput } from './ui'
import { cleanText, errorMessage } from '../lib/forms'
import { draftsToMealItems, draftToTargets, emptyMealItemDraft, saveMealPlan, SLOT_LABELS, type MealItemDraft, type MealTargetsDraft } from '../lib/meals'
import { MEAL_SLOTS, type MealSlot } from '../lib/types'
import { DAY_NAMES } from '../lib/week'
import { navigate } from '../app/router'
import './sections.css'

export interface MealPlanSeed {
  title: string
  notes: string
  targets: MealTargetsDraft
  items: MealItemDraft[]
}

interface Props {
  weekStart: string
  planId: string | null
  seed: MealPlanSeed
  onCopyPrevious?: () => void
  copying?: boolean
}

/** Formulario del plan de comidas: objetivos diarios e ítems por franja (todos los días o uno puntual). */
export function MealPlanEditor({ weekStart, planId, seed, onCopyPrevious, copying }: Props) {
  const [title, setTitle] = useState(seed.title)
  const [notes, setNotes] = useState(seed.notes)
  const [targets, setTargets] = useState(seed.targets)
  const [items, setItems] = useState(seed.items)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  const update = (key: string, patch: Partial<MealItemDraft>) => setItems((current) => current.map((item) => item.key === key ? { ...item, ...patch } : item))
  const dest = `#/meals/day/${weekStart}`

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (pending) return
    if (!title.trim()) { setError('Ponele un título al plan.'); return }
    const parsedTargets = draftToTargets(targets)
    if (!parsedTargets.ok) { setError(parsedTargets.error); return }
    const parsedItems = draftsToMealItems(items)
    if (!parsedItems.ok) { setError(parsedItems.error); return }
    setPending(true)
    setError('')
    try {
      await saveMealPlan({ weekStart, planId, title, notes: cleanText(notes), targets: parsedTargets.value, items: parsedItems.value })
      navigate(dest)
    } catch (cause) {
      setError(errorMessage(cause, 'No se pudo guardar el plan.'))
      setPending(false)
    }
  }

  const target = (key: keyof MealTargetsDraft, label: string, hint: string) => (
    <Field label={label}><TextInput inputMode="numeric" placeholder={hint} value={targets[key]} onChange={(event) => setTargets((current) => ({ ...current, [key]: event.target.value }))} /></Field>
  )

  return (
    <form className="editorStack" onSubmit={(event) => void submit(event)} noValidate>
      <section className="editorCard">
        <div className="editorCard__head">
          <h2>Datos del plan</h2>
          {onCopyPrevious ? <Button type="button" variant="secondary" className="button--small" loading={copying} onClick={onCopyPrevious}><Copy size={16} aria-hidden="true" />Copiar de la semana anterior</Button> : null}
        </div>
        <Field label="Título"><TextInput value={title} onChange={(event) => setTitle(event.target.value)} maxLength={80} placeholder="Por ejemplo: Déficit suave" /></Field>
        <Field label="Notas" hint="Opcional: restricciones, preferencias, recordatorios."><textarea className="input" value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={500} /></Field>
      </section>

      <section className="editorCard" aria-label="Objetivos diarios">
        <h2>Objetivos diarios</h2>
        <div className="fieldRow fieldRow--4">
          {target('kcal', 'Calorías (kcal)', '2200')}
          {target('protein_g', 'Proteína (g)', '150')}
          {target('carbs_g', 'Carbohidratos (g)', '250')}
          {target('fat_g', 'Grasas (g)', '70')}
        </div>
      </section>

      <section className="editorCard" aria-label="Comidas del plan">
        <div className="editorCard__head">
          <h2>Comidas</h2>
          <Button type="button" variant="secondary" className="button--small" onClick={() => setItems((current) => [...current, emptyMealItemDraft()])}><Plus size={16} aria-hidden="true" />Comida</Button>
        </div>
        {items.length === 0 ? <p className="dayCard__empty">Agregá comidas por franja. Dejá "Todos los días" para lo que se repite.</p> : (
          <div className="editorRows">
            {items.map((item, index) => (
              <div key={item.key} className="editorRow" role="group" aria-label={`Comida ${index + 1}`}>
                <div className="fieldRow">
                  <SelectInput aria-label="Día" value={item.day} onChange={(event) => update(item.key, { day: event.target.value })}>
                    <option value="">Todos los días</option>
                    {DAY_NAMES.map((name, dayIndex) => <option key={name} value={dayIndex + 1}>{name}</option>)}
                  </SelectInput>
                  <SelectInput aria-label="Franja" value={item.meal_slot} onChange={(event) => update(item.key, { meal_slot: event.target.value as MealSlot })}>
                    {MEAL_SLOTS.map((slot) => <option key={slot} value={slot}>{SLOT_LABELS[slot]}</option>)}
                  </SelectInput>
                </div>
                <TextInput aria-label="Descripción" placeholder="Qué se come" value={item.description} maxLength={160} onChange={(event) => update(item.key, { description: event.target.value })} />
                <div className="fieldRow fieldRow--4">
                  <TextInput className="input input--compact" aria-label="Calorías" placeholder="kcal" inputMode="numeric" value={item.kcal} onChange={(event) => update(item.key, { kcal: event.target.value })} />
                  <TextInput className="input input--compact" aria-label="Proteína en gramos" placeholder="Prot. g" inputMode="decimal" value={item.protein_g} onChange={(event) => update(item.key, { protein_g: event.target.value })} />
                  <TextInput className="input input--compact" aria-label="Carbohidratos en gramos" placeholder="Carbos g" inputMode="decimal" value={item.carbs_g} onChange={(event) => update(item.key, { carbs_g: event.target.value })} />
                  <TextInput className="input input--compact" aria-label="Grasas en gramos" placeholder="Grasas g" inputMode="decimal" value={item.fat_g} onChange={(event) => update(item.key, { fat_g: event.target.value })} />
                </div>
                <div className="editorRow__foot"><IconButton label={`Quitar ${item.description.trim() || `comida ${index + 1}`}`} onClick={() => setItems((current) => current.filter((row) => row.key !== item.key))}><Trash2 size={18} /></IconButton></div>
              </div>
            ))}
          </div>
        )}
      </section>

      {error ? <p className="formError" role="alert">{error}</p> : null}
      <div className="formActions"><Button type="button" variant="secondary" disabled={pending} onClick={() => navigate(dest)}>Cancelar</Button><Button type="submit" loading={pending}><Save size={18} aria-hidden="true" />Guardar plan</Button></div>
    </form>
  )
}
