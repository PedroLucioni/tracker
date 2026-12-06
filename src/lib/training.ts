import { supabase } from '../supabaseClient'
import type {
  DayOfWeek, PlanCreator, TrainingPlan, TrainingPlanItem, WorkoutSession, WorkoutSet,
} from './types'
import { cleanText, localId, parseOptionalNumber } from './forms'
import { DAYS, addDays, dayOfWeek, isMonday, weekDates } from './week'

// ---------------------------------------------------------------------------
// Puro: plan semanal
// ---------------------------------------------------------------------------

export function creatorLabel(creator: PlanCreator): string {
  return creator === 'user' ? 'Vos' : creator === 'agent' ? 'Agente' : 'Auto'
}

/** Ítems agrupados por día (1..7), ordenados por `sort`. Siempre trae los 7 días. */
export function groupItemsByDay<T extends { day_of_week: DayOfWeek; sort: number }>(items: T[]): Record<DayOfWeek, T[]> {
  const grouped = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [], 7: [] } as Record<DayOfWeek, T[]>
  for (const item of items) grouped[item.day_of_week].push(item)
  for (const day of DAYS) grouped[day].sort((a, b) => a.sort - b.sort)
  return grouped
}

export function plannedDaySet(items: { day_of_week: DayOfWeek }[]): Set<DayOfWeek> {
  return new Set(items.map((item) => item.day_of_week))
}

/** Datos de un ítem del plan listos para insertar (sin ids). */
export interface PlanItemInput {
  day_of_week: DayOfWeek
  exercise: string
  sets: number | null
  reps: string | null
  target_weight_kg: number | null
  notes: string | null
}

/** Fila editable del formulario del plan (todo texto). */
export interface PlanItemDraft {
  key: string
  day_of_week: DayOfWeek
  exercise: string
  sets: string
  reps: string
  weight: string
  notes: string
}

export function emptyPlanItemDraft(day: DayOfWeek): PlanItemDraft {
  return { key: localId(), day_of_week: day, exercise: '', sets: '', reps: '', weight: '', notes: '' }
}

export function itemToDraft(item: TrainingPlanItem): PlanItemDraft {
  return {
    key: localId(),
    day_of_week: item.day_of_week,
    exercise: item.exercise,
    sets: item.sets === null ? '' : String(item.sets),
    reps: item.reps ?? '',
    weight: item.target_weight_kg === null ? '' : String(item.target_weight_kg).replace('.', ','),
    notes: item.notes ?? '',
  }
}

export function itemsToInputs(items: TrainingPlanItem[]): PlanItemInput[] {
  const sorted = [...items].sort((a, b) => a.day_of_week - b.day_of_week || a.sort - b.sort)
  return sorted.map((item) => ({
    day_of_week: item.day_of_week,
    exercise: item.exercise,
    sets: item.sets,
    reps: item.reps,
    target_weight_kg: item.target_weight_kg,
    notes: item.notes,
  }))
}

export type DraftsResult<T> = { ok: true; value: T } | { ok: false; error: string }

/** Valida el formulario del plan. Las filas totalmente vacías se ignoran. */
export function draftsToPlanItems(drafts: PlanItemDraft[]): DraftsResult<PlanItemInput[]> {
  const items: PlanItemInput[] = []
  for (const draft of drafts) {
    const exercise = draft.exercise.trim()
    const untouched = !exercise && !draft.sets.trim() && !draft.reps.trim() && !draft.weight.trim() && !draft.notes.trim()
    if (untouched) continue
    if (!exercise) return { ok: false, error: 'Falta el nombre de un ejercicio.' }
    const sets = parseOptionalNumber(draft.sets, { integer: true, min: 1, max: 99 })
    if (!sets.ok) return { ok: false, error: `Las series de "${exercise}" tienen que ser un entero entre 1 y 99.` }
    const weight = parseOptionalNumber(draft.weight, { max: 2000 })
    if (!weight.ok) return { ok: false, error: `El peso de "${exercise}" no es válido.` }
    items.push({
      day_of_week: draft.day_of_week,
      exercise,
      sets: sets.value,
      reps: cleanText(draft.reps),
      target_weight_kg: weight.value,
      notes: cleanText(draft.notes),
    })
  }
  return { ok: true, value: items }
}

// ---------------------------------------------------------------------------
// Puro: sesiones, volumen y cumplimiento
// ---------------------------------------------------------------------------

export interface WorkoutSessionWithSets extends WorkoutSession {
  workout_sets: WorkoutSet[]
}

/** Volumen de una serie (reps × kg). Series sin reps o sin peso no suman. */
export function setVolume(set: Pick<WorkoutSet, 'reps' | 'weight_kg'>): number {
  if (!set.reps || !set.weight_kg || set.reps < 0 || set.weight_kg < 0) return 0
  return set.reps * set.weight_kg
}

export function sessionVolume(session: Pick<WorkoutSessionWithSets, 'workout_sets'>): number {
  return session.workout_sets.reduce((sum, set) => sum + setVolume(set), 0)
}

/** Series agrupadas por ejercicio, en orden de aparición y por número de serie. */
export function groupSessionSets(sets: WorkoutSet[]): { exercise: string; sets: WorkoutSet[] }[] {
  const groups = new Map<string, WorkoutSet[]>()
  for (const set of sets) {
    const key = set.exercise.trim().toLowerCase()
    groups.set(key, [...(groups.get(key) ?? []), set])
  }
  return [...groups.values()].map((group) => {
    const ordered = [...group].sort((a, b) => a.set_number - b.set_number)
    return { exercise: ordered[0].exercise, sets: ordered }
  })
}

export interface TrainingDayStatus {
  day: DayOfWeek
  date: string
  /** Ejercicios planificados ese día. */
  planned: number
  /** Hubo al menos una sesión ese día. */
  trained: boolean
  isToday: boolean
  isPast: boolean
}

export interface WeekCompliance {
  plannedDays: number
  /** Días planificados en los que hubo sesión (mismo criterio que la revisión automática). */
  completedDays: number
  /** Días con sesión que no estaban en el plan. */
  extraDays: number
  /** completedDays / plannedDays, o `null` si no hay plan. */
  adherence: number | null
  sessionCount: number
  volume: number
  days: TrainingDayStatus[]
}

export function weekCompliance(
  weekStart: string,
  items: Pick<TrainingPlanItem, 'day_of_week'>[],
  sessions: WorkoutSessionWithSets[],
  today: string,
): WeekCompliance {
  const dates = weekDates(weekStart)
  const inWeek = sessions.filter((session) => session.performed_on >= dates[0] && session.performed_on <= dates[6])
  const trainedDates = new Set(inWeek.map((session) => session.performed_on))
  const planned = plannedDaySet(items)
  const perDay = new Map<DayOfWeek, number>()
  for (const item of items) perDay.set(item.day_of_week, (perDay.get(item.day_of_week) ?? 0) + 1)

  let completedDays = 0
  let extraDays = 0
  for (const date of trainedDates) {
    if (planned.has(dayOfWeek(date))) completedDays += 1
    else extraDays += 1
  }
  return {
    plannedDays: planned.size,
    completedDays,
    extraDays,
    adherence: planned.size ? completedDays / planned.size : null,
    sessionCount: inWeek.length,
    volume: inWeek.reduce((sum, session) => sum + sessionVolume(session), 0),
    days: DAYS.map((day, index) => ({
      day,
      date: dates[index],
      planned: perDay.get(day) ?? 0,
      trained: trainedDates.has(dates[index]),
      isToday: dates[index] === today,
      isPast: dates[index] < today,
    })),
  }
}

export interface WeekVolumePoint {
  weekStart: string
  volume: number
  sessionCount: number
  trainedDays: number
}

/** Volumen y días entrenados por semana, para el gráfico. */
export function weeklyVolumes(sessions: WorkoutSessionWithSets[], weekStarts: string[]): WeekVolumePoint[] {
  return weekStarts.map((weekStart) => {
    const end = addDays(weekStart, 6)
    const inWeek = sessions.filter((session) => session.performed_on >= weekStart && session.performed_on <= end)
    return {
      weekStart,
      volume: inWeek.reduce((sum, session) => sum + sessionVolume(session), 0),
      sessionCount: inWeek.length,
      trainedDays: new Set(inWeek.map((session) => session.performed_on)).size,
    }
  })
}

// ---------------------------------------------------------------------------
// Puro: borrador de sesión
// ---------------------------------------------------------------------------

export interface SetDraft { key: string; reps: string; weight: string; rpe: string }
export interface ExerciseDraft { key: string; exercise: string; sets: SetDraft[] }

export function emptySetDraft(base?: Partial<SetDraft>): SetDraft {
  return { key: localId(), reps: '', weight: '', rpe: '', ...base }
}

export function emptyExerciseDraft(exercise = '', sets = 3): ExerciseDraft {
  return { key: localId(), exercise, sets: Array.from({ length: sets }, () => emptySetDraft()) }
}

/** "8-10" → "8"; "12" → "12"; texto sin número → "". */
export function firstNumber(text: string | null): string {
  return text?.match(/\d+/)?.[0] ?? ''
}

/** Ejercicios del día del plan convertidos en borrador, con series, reps y peso objetivo precargados. */
export function prefillExercises(items: TrainingPlanItem[]): ExerciseDraft[] {
  return [...items].sort((a, b) => a.sort - b.sort).map((item) => {
    const count = item.sets && item.sets > 0 ? Math.min(item.sets, 20) : 3
    const base = {
      reps: firstNumber(item.reps),
      weight: item.target_weight_kg === null ? '' : String(item.target_weight_kg).replace('.', ','),
    }
    return { key: localId(), exercise: item.exercise, sets: Array.from({ length: count }, () => emptySetDraft(base)) }
  })
}

export interface WorkoutSetInput {
  exercise: string
  set_number: number
  reps: number | null
  weight_kg: number | null
  rpe: number | null
}

/** Valida y aplana el borrador. Series vacías se descartan; `set_number` queda 1..n por ejercicio. */
export function draftsToSets(exercises: ExerciseDraft[]): DraftsResult<WorkoutSetInput[]> {
  const sets: WorkoutSetInput[] = []
  for (const exercise of exercises) {
    const name = exercise.exercise.trim()
    let number = 0
    for (const draft of exercise.sets) {
      if (!draft.reps.trim() && !draft.weight.trim() && !draft.rpe.trim()) continue
      if (!name) return { ok: false, error: 'Hay series cargadas en un ejercicio sin nombre.' }
      const reps = parseOptionalNumber(draft.reps, { integer: true, max: 1000 })
      if (!reps.ok) return { ok: false, error: `Las repeticiones de "${name}" tienen que ser un entero.` }
      const weight = parseOptionalNumber(draft.weight, { max: 2000 })
      if (!weight.ok) return { ok: false, error: `El peso de "${name}" no es válido.` }
      const rpe = parseOptionalNumber(draft.rpe, { max: 10 })
      if (!rpe.ok) return { ok: false, error: `El RPE de "${name}" tiene que estar entre 0 y 10.` }
      number += 1
      sets.push({ exercise: name, set_number: number, reps: reps.value, weight_kg: weight.value, rpe: rpe.value })
    }
  }
  if (!sets.length) return { ok: false, error: 'Cargá al menos una serie con repeticiones, peso o RPE.' }
  return { ok: true, value: sets }
}

// ---------------------------------------------------------------------------
// Supabase
// ---------------------------------------------------------------------------

export interface TrainingWeek {
  plan: TrainingPlan
  items: TrainingPlanItem[]
}

export interface SaveTrainingPlanInput {
  weekStart: string
  /** `null` crea un plan nuevo; con id reemplaza los ítems del plan existente. */
  planId: string | null
  title: string
  notes: string | null
  items: PlanItemInput[]
}

function assertMonday(weekStart: string) {
  if (!isMonday(weekStart)) throw new Error('La semana tiene que empezar un lunes.')
}

function toItemRows(planId: string, items: PlanItemInput[]) {
  const perDay = new Map<DayOfWeek, number>()
  return items.map((item) => {
    const sort = perDay.get(item.day_of_week) ?? 0
    perDay.set(item.day_of_week, sort + 1)
    return { plan_id: planId, ...item, sort }
  })
}

/** Plan activo de la semana con sus ítems, o `null` si no hay. */
export async function getTrainingWeek(weekStart: string): Promise<TrainingWeek | null> {
  const { data: plan, error } = await supabase
    .from('training_plans')
    .select('*')
    .eq('week_start', weekStart)
    .eq('status', 'active')
    .maybeSingle()
  if (error) throw error
  if (!plan) return null
  const { data: items, error: itemsError } = await supabase
    .from('training_plan_items')
    .select('*')
    .eq('plan_id', (plan as TrainingPlan).id)
    .order('day_of_week', { ascending: true })
    .order('sort', { ascending: true })
  if (itemsError) throw itemsError
  return { plan: plan as TrainingPlan, items: (items ?? []) as TrainingPlanItem[] }
}

/**
 * Crea o actualiza el plan. No hay transacciones desde el cliente: se insertan
 * los ítems nuevos antes de borrar los viejos, así un fallo nunca deja el plan vacío.
 */
export async function saveTrainingPlan(input: SaveTrainingPlanInput): Promise<string> {
  assertMonday(input.weekStart)
  const title = input.title.trim()
  if (!title) throw new Error('El plan necesita un título.')

  if (input.planId) {
    const { error } = await supabase.from('training_plans').update({ title, notes: input.notes }).eq('id', input.planId)
    if (error) throw error
    const { data: old, error: oldError } = await supabase.from('training_plan_items').select('id').eq('plan_id', input.planId)
    if (oldError) throw oldError
    if (input.items.length) {
      const { error: insertError } = await supabase.from('training_plan_items').insert(toItemRows(input.planId, input.items))
      if (insertError) throw insertError
    }
    const oldIds = ((old ?? []) as { id: string }[]).map((row) => row.id)
    if (oldIds.length) {
      const { error: deleteError } = await supabase.from('training_plan_items').delete().in('id', oldIds)
      if (deleteError) throw deleteError
    }
    return input.planId
  }

  const { data, error } = await supabase
    .from('training_plans')
    .insert({ week_start: input.weekStart, status: 'active', title, notes: input.notes, created_by: 'user' })
    .select('id')
    .single()
  if (error) {
    if ((error as { code?: string }).code === '23505') throw new Error('Esa semana ya tiene un plan activo. Recargá la pantalla.')
    throw error
  }
  const planId = (data as { id: string }).id
  if (input.items.length) {
    const { error: itemsError } = await supabase.from('training_plan_items').insert(toItemRows(planId, input.items))
    if (itemsError) {
      await supabase.from('training_plans').delete().eq('id', planId)
      throw itemsError
    }
  }
  return planId
}

/** Copia el plan activo de `fromWeek` a `toWeek` (que no tiene que tener plan activo). */
export async function copyTrainingPlan(fromWeek: string, toWeek: string): Promise<string> {
  const source = await getTrainingWeek(fromWeek)
  if (!source) throw new Error('La semana anterior no tiene un plan para copiar.')
  return saveTrainingPlan({
    weekStart: toWeek,
    planId: null,
    title: source.plan.title,
    notes: source.plan.notes,
    items: itemsToInputs(source.items),
  })
}

export async function deleteTrainingPlan(planId: string): Promise<void> {
  const { error } = await supabase.from('training_plans').delete().eq('id', planId)
  if (error) throw error
}

/** Sesiones con sus series entre dos fechas 'YYYY-MM-DD' (inclusive), las más nuevas primero. */
export async function listWorkoutSessions(fromDate: string, toDate: string): Promise<WorkoutSessionWithSets[]> {
  const { data, error } = await supabase
    .from('workout_sessions')
    .select('*, workout_sets(*)')
    .gte('performed_on', fromDate)
    .lte('performed_on', toDate)
    .order('performed_on', { ascending: false })
    .order('created_at', { ascending: false })
  if (error) throw error
  return ((data ?? []) as WorkoutSessionWithSets[]).map((session) => ({
    ...session,
    workout_sets: [...(session.workout_sets ?? [])].sort((a, b) => a.set_number - b.set_number),
  }))
}

export interface CreateWorkoutInput {
  performedOn: string
  planId: string | null
  dayOfWeek: DayOfWeek | null
  notes: string | null
  sets: WorkoutSetInput[]
}

export async function createWorkoutSession(input: CreateWorkoutInput): Promise<string> {
  const { data, error } = await supabase
    .from('workout_sessions')
    .insert({
      performed_on: input.performedOn,
      plan_id: input.planId,
      day_of_week: input.dayOfWeek,
      notes: input.notes,
      source: 'app',
    })
    .select('id')
    .single()
  if (error) throw error
  const sessionId = (data as { id: string }).id
  const { error: setsError } = await supabase
    .from('workout_sets')
    .insert(input.sets.map((set) => ({ session_id: sessionId, ...set, notes: null })))
  if (setsError) {
    await supabase.from('workout_sessions').delete().eq('id', sessionId)
    throw setsError
  }
  return sessionId
}

export async function deleteWorkoutSession(sessionId: string): Promise<void> {
  const { error } = await supabase.from('workout_sessions').delete().eq('id', sessionId)
  if (error) throw error
}
