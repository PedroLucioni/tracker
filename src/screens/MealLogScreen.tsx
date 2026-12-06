import { useEffect, useRef, useState } from 'react'
import { Camera, Image as ImageIcon, Save, X } from 'lucide-react'
import { BackButton, Button, Field, ScreenHeader, SelectInput, TextInput } from '../components/ui'
import '../components/sections.css'
import { errorMessage } from '../lib/forms'
import { compressImage, createMealLog, draftToMealLog, SLOT_LABELS, suggestSlot, type MealLogDraft } from '../lib/meals'
import { MEAL_SLOTS, type MealSlot } from '../lib/types'
import { dateKeyInZone, toDateTimeInput, todayKey } from '../lib/week'
import { navigate } from '../app/router'

function initialDraft(): MealLogDraft {
  const now = new Date()
  const input = toDateTimeInput(now)
  return { slot: suggestSlot(Number(input.slice(11, 13))), description: '', eatenAt: input, kcal: '', protein_g: '', carbs_g: '', fat_g: '', notes: '' }
}

/** Registrar una comida (#/meals/log): franja, descripción, macros y foto opcionales. */
export function MealLogScreen() {
  const [draft, setDraft] = useState<MealLogDraft>(initialDraft)
  const [photo, setPhoto] = useState<{ blob: Blob; previewUrl: string } | null>(null)
  const [processing, setProcessing] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [photoError, setPhotoError] = useState('')
  const previewRef = useRef<string | null>(null)

  useEffect(() => () => { if (previewRef.current) URL.revokeObjectURL(previewRef.current) }, [])

  const patch = (change: Partial<MealLogDraft>) => setDraft((current) => ({ ...current, ...change }))
  const clearPhoto = () => {
    if (previewRef.current) URL.revokeObjectURL(previewRef.current)
    previewRef.current = null
    setPhoto(null)
  }

  const pickPhoto = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = '' // permite elegir de nuevo la misma foto
    if (!file) return
    setPhotoError('')
    setProcessing(true)
    try {
      const blob = await compressImage(file)
      clearPhoto()
      const previewUrl = URL.createObjectURL(blob)
      previewRef.current = previewUrl
      setPhoto({ blob, previewUrl })
    } catch (cause) {
      setPhotoError(errorMessage(cause, 'No pudimos procesar la foto.'))
    } finally { setProcessing(false) }
  }

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (pending || processing) return
    const parsed = draftToMealLog(draft)
    if (!parsed.ok) { setError(parsed.error); return }
    setPending(true)
    setError('')
    try {
      await createMealLog(parsed.value, photo?.blob ?? null)
      const day = dateKeyInZone(parsed.value.eaten_at)
      navigate(day === todayKey() ? '#/meals' : `#/meals/day/${day}`)
    } catch (cause) {
      setError(errorMessage(cause, 'No se pudo guardar la comida.'))
      setPending(false)
    }
  }

  const macro = (key: 'kcal' | 'protein_g' | 'carbs_g' | 'fat_g', label: string, mode: 'numeric' | 'decimal') => (
    <Field label={label}><TextInput inputMode={mode} value={draft[key]} onChange={(event) => patch({ [key]: event.target.value })} placeholder="Opcional" /></Field>
  )

  return (
    <div className="screen">
      <BackButton fallback="#/meals" />
      <ScreenHeader eyebrow="Comidas" title="Registrar comida" description="Contá qué comiste. Las calorías y los macros son opcionales, pero sin calorías el día no entra en el cumplimiento." />
      <form className="editorStack" onSubmit={(event) => void submit(event)} noValidate>
        <section className="editorCard">
          <div className="fieldRow">
            <Field label="Franja">
              <SelectInput value={draft.slot} onChange={(event) => patch({ slot: event.target.value as MealSlot })}>
                {MEAL_SLOTS.map((slot) => <option key={slot} value={slot}>{SLOT_LABELS[slot]}</option>)}
              </SelectInput>
            </Field>
            <Field label="Fecha y hora"><TextInput type="datetime-local" value={draft.eatenAt} onChange={(event) => patch({ eatenAt: event.target.value })} /></Field>
          </div>
          <Field label="¿Qué comiste?"><TextInput autoFocus value={draft.description} maxLength={200} placeholder="Por ejemplo: milanesa de pollo con ensalada" onChange={(event) => patch({ description: event.target.value })} /></Field>
        </section>

        <section className="editorCard" aria-label="Macros">
          <h2>Calorías y macros</h2>
          <div className="fieldRow fieldRow--4">
            {macro('kcal', 'Calorías (kcal)', 'numeric')}
            {macro('protein_g', 'Proteína (g)', 'decimal')}
            {macro('carbs_g', 'Carbohidratos (g)', 'decimal')}
            {macro('fat_g', 'Grasas (g)', 'decimal')}
          </div>
        </section>

        <section className="editorCard photoPicker" aria-label="Foto">
          <h2>Foto</h2>
          {photo ? <div className="photoPicker__preview"><img src={photo.previewUrl} alt="Vista previa de la foto de la comida" /></div> : <p className="dayCard__empty">Opcional. Se reduce a 1280 px antes de subirla.</p>}
          <div className="photoPicker__actions">
            <input id="meal-photo-camera" className="fileInput" type="file" accept="image/*" capture="environment" disabled={processing || pending} onChange={(event) => void pickPhoto(event)} />
            <label htmlFor="meal-photo-camera" className="button button--secondary"><span><Camera size={18} aria-hidden="true" />{photo ? 'Sacar otra foto' : 'Sacar foto'}</span></label>
            <input id="meal-photo-gallery" className="fileInput" type="file" accept="image/*" disabled={processing || pending} onChange={(event) => void pickPhoto(event)} />
            <label htmlFor="meal-photo-gallery" className="button button--secondary"><span><ImageIcon size={18} aria-hidden="true" />Elegir de la galería</span></label>
            {photo ? <Button type="button" variant="ghost" onClick={clearPhoto} disabled={pending}><X size={18} aria-hidden="true" />Quitar foto</Button> : null}
          </div>
          {processing ? <p className="infoNote" role="status">Procesando la foto…</p> : null}
          {photoError ? <p className="formError" role="alert">{photoError}</p> : null}
        </section>

        <section className="editorCard">
          <Field label="Notas"><textarea className="input" value={draft.notes} maxLength={300} placeholder="Opcional" onChange={(event) => patch({ notes: event.target.value })} /></Field>
        </section>

        {error ? <p className="formError" role="alert">{error}</p> : null}
        <div className="formActions"><Button type="button" variant="secondary" disabled={pending} onClick={() => navigate('#/meals')}>Cancelar</Button><Button type="submit" loading={pending} disabled={processing}><Save size={18} aria-hidden="true" />Guardar comida</Button></div>
      </form>
    </div>
  )
}
