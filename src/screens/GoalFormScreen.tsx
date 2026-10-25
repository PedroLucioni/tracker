import { useState } from 'react'
import { CheckCircle2 } from 'lucide-react'
import { BackButton, Button, Field, ScreenHeader, SegmentedControl, TextInput } from '../components/ui'
import { createGoal } from '../lib/goals'
import type { GoalMode, Period } from '../lib/types'
import { navigate } from '../app/router'

export function GoalFormScreen() {
  const [title, setTitle] = useState('')
  const [period, setPeriod] = useState<Period>('daily')
  const [mode, setMode] = useState<GoalMode>('boolean')
  const [targetCount, setTargetCount] = useState(2)
  const [status, setStatus] = useState<'idle' | 'pending' | 'error'>('idle')
  const [error, setError] = useState('')

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    const cleanTitle = title.trim()
    if (!cleanTitle) { setError('Escribí un título para el objetivo.'); return }
    if (mode === 'counter' && targetCount < 1) { setError('La meta debe ser al menos 1.'); return }
    setStatus('pending')
    setError('')
    try {
      await createGoal({ title: cleanTitle, period, mode, targetCount })
      navigate('#/')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo crear el objetivo.')
      setStatus('error')
    }
  }

  return <div className="screen screen--form"><BackButton /><ScreenHeader eyebrow="Nuevo ritual" title="Creá un objetivo" description="Definí qué querés sostener y con qué frecuencia. Lo demás tiene que ser simple." /><form className="formCard" onSubmit={(event) => void submit(event)}>
    <Field label="Nombre del objetivo" hint="Corto, concreto y fácil de reconocer."><TextInput autoFocus value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Por ejemplo: Entrenar" maxLength={80} /></Field>
    <Field label="Frecuencia"><SegmentedControl label="Frecuencia" value={period} onChange={setPeriod} options={[{ value: 'daily', label: 'Diario', detail: 'Cada día' }, { value: 'weekly', label: 'Semanal', detail: 'Cada semana' }, { value: 'monthly', label: 'Mensual', detail: 'Cada mes' }]} /></Field>
    <Field label="Forma de cumplimiento"><SegmentedControl label="Forma de cumplimiento" value={mode} onChange={setMode} options={[{ value: 'boolean', label: 'Una vez', detail: 'Hecho o pendiente' }, { value: 'counter', label: 'Con meta', detail: 'Varias repeticiones' }]} /></Field>
    {mode === 'counter' ? <Field label="Meta de repeticiones" hint={`El objetivo se completa al llegar a ${targetCount}.`}><TextInput type="number" min={1} step={1} value={targetCount} onChange={(event) => setTargetCount(Number(event.target.value))} /></Field> : null}
    {error ? <p className="formError" role="alert">{error}</p> : null}
    <div className="formActions"><Button type="button" variant="secondary" onClick={() => navigate('#/')}>Cancelar</Button><Button type="submit" loading={status === 'pending'}><CheckCircle2 size={18} />Crear objetivo</Button></div>
  </form></div>
}
