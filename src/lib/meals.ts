import { supabase } from '../supabaseClient'
import {
  MEAL_PHOTOS_BUCKET, MEAL_SLOTS,
  type DayOfWeek, type MealLog, type MealPlan, type MealPlanItem, type MealSlot,
} from './types'
import { cleanText, localId, parseOptionalNumber } from './forms'
import type { DraftsResult } from './training'
import { dateKeyInZone, dayBounds, dayOfWeek, elapsedDaysInWeek, fromDateTimeInput, isMonday, weekBounds, weekDates } from './week'

// ---------------------------------------------------------------------------
// Puro: franjas y totales
// ---------------------------------------------------------------------------

export const SLOT_LABELS: Record<MealSlot, string> = {
  desayuno: 'Desayuno',
  almuerzo: 'Almuerzo',
  merienda: 'Merienda',
  cena: 'Cena',
  snack: 'Snack',
}

/** Franja sugerida según la hora (0..23) de Buenos Aires. */
export function suggestSlot(hour: number): MealSlot {
  if (hour < 11) return 'desayuno'
  if (hour < 16) return 'almuerzo'
  if (hour < 19) return 'merienda'
  if (hour < 23) return 'cena'
  return 'snack'
}

export interface Macros {
  kcal: number
  protein_g: number
  carbs_g: number
  fat_g: number
}

export type MacroKey = keyof Macros

export const MACRO_META: { key: MacroKey; label: string; unit: string }[] = [
  { key: 'kcal', label: 'Calorías', unit: 'kcal' },
  { key: 'protein_g', label: 'Proteína', unit: 'g' },
  { key: 'carbs_g', label: 'Carbohidratos', unit: 'g' },
  { key: 'fat_g', label: 'Grasas', unit: 'g' },
]

type MacroSource = { kcal: number | null; protein_g: number | null; carbs_g: number | null; fat_g: number | null }

export interface MacroTotals extends Macros {
  /** Cantidad de comidas sin kcal cargadas (el total de kcal puede quedar corto). */
  missingKcal: number
}

export function sumMacros(entries: MacroSource[]): MacroTotals {
  const totals: MacroTotals = { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, missingKcal: 0 }
  for (const entry of entries) {
    totals.kcal += entry.kcal ?? 0
    totals.protein_g += entry.protein_g ?? 0
    totals.carbs_g += entry.carbs_g ?? 0
    totals.fat_g += entry.fat_g ?? 0
    if (entry.kcal === null) totals.missingKcal += 1
  }
  // Evita ruido de coma flotante (0.1 + 0.2).
  for (const key of ['protein_g', 'carbs_g', 'fat_g'] as const) totals[key] = Math.round(totals[key] * 10) / 10
  return totals
}

/** Objetivos diarios del plan; las claves sin objetivo quedan `null`. */
export function macroTargets(plan: Pick<MealPlan, 'target_kcal' | 'target_protein_g' | 'target_carbs_g' | 'target_fat_g'> | null): Record<MacroKey, number | null> {
  return {
    kcal: plan?.target_kcal ?? null,
    protein_g: plan?.target_protein_g ?? null,
    carbs_g: plan?.target_carbs_g ?? null,
    fat_g: plan?.target_fat_g ?? null,
  }
}

export interface MacroProgress {
  key: MacroKey
  label: string
  unit: string
  value: number
  target: number | null
  /** value / target (puede pasar de 1), o `null` sin objetivo. */
  ratio: number | null
  remaining: number | null
}

export function macroProgress(totals: Macros, targets: Record<MacroKey, number | null>): MacroProgress[] {
  return MACRO_META.map(({ key, label, unit }) => {
    const target = targets[key]
    const value = totals[key]
    return {
      key, label, unit, value, target,
      ratio: target && target > 0 ? value / target : null,
      remaining: target === null ? null : Math.round((target - value) * 10) / 10,
    }
  })
}

export type KcalStatus = 'sin-objetivo' | 'sin-datos' | 'bajo' | 'en-rango' | 'excedido'
/** Misma tolerancia que la revisión semanal automática (±10 %). */
export const KCAL_TOLERANCE = 0.1

export function kcalStatus(total: number | null, target: number | null): KcalStatus {
  if (!target || target <= 0) return 'sin-objetivo'
  if (total === null) return 'sin-datos'
  if (total < target * (1 - KCAL_TOLERANCE)) return 'bajo'
  if (total > target * (1 + KCAL_TOLERANCE)) return 'excedido'
  return 'en-rango'
}

// ---------------------------------------------------------------------------
// Puro: plan semanal
// ---------------------------------------------------------------------------

/** Ítems del plan que aplican a un día (los de `day_of_week` null valen todos los días), por franja y `sort`. */
export function planItemsForDay(items: MealPlanItem[], day: DayOfWeek): MealPlanItem[] {
  return items
    .filter((item) => item.day_of_week === null || item.day_of_week === day)
    .sort((a, b) => MEAL_SLOTS.indexOf(a.meal_slot) - MEAL_SLOTS.indexOf(b.meal_slot) || a.sort - b.sort)
}

export function groupBySlot<T extends { meal_slot: MealSlot | null }>(entries: T[]): { slot: MealSlot | null; entries: T[] }[] {
  const groups: { slot: MealSlot | null; entries: T[] }[] = []
  for (const slot of [...MEAL_SLOTS, null] as (MealSlot | null)[]) {
    const matching = entries.filter((entry) => entry.meal_slot === slot)
    if (matching.length) groups.push({ slot, entries: matching })
  }
  return groups
}

/** Datos de un ítem del plan listos para insertar. */
export interface MealItemInput {
  day_of_week: DayOfWeek | null
  meal_slot: MealSlot
  description: string
  kcal: number | null
  protein_g: number | null
  carbs_g: number | null
  fat_g: number | null
}

export interface MealItemDraft {
  key: string
  day: string // '' = todos los días, '1'..'7'
  meal_slot: MealSlot
  description: string
  kcal: string
  protein_g: string
  carbs_g: string
  fat_g: string
}

/** Macros opcionales ya validados. */
export type MacroInputs = { kcal: number | null; protein_g: number | null; carbs_g: number | null; fat_g: number | null }

export interface MealTargetsDraft { kcal: string; protein_g: string; carbs_g: string; fat_g: string }

export function emptyMealItemDraft(slot: MealSlot = 'almuerzo', day = ''): MealItemDraft {
  return { key: localId(), day, meal_slot: slot, description: '', kcal: '', protein_g: '', carbs_g: '', fat_g: '' }
}

const toText = (value: number | null) => (value === null ? '' : String(value).replace('.', ','))

export function mealItemToDraft(item: MealPlanItem): MealItemDraft {
  return {
    key: localId(),
    day: item.day_of_week === null ? '' : String(item.day_of_week),
    meal_slot: item.meal_slot,
    description: item.description,
    kcal: toText(item.kcal),
    protein_g: toText(item.protein_g),
    carbs_g: toText(item.carbs_g),
    fat_g: toText(item.fat_g),
  }
}

export function mealItemsToInputs(items: MealPlanItem[]): MealItemInput[] {
  return [...items]
    .sort((a, b) => (a.day_of_week ?? 0) - (b.day_of_week ?? 0) || MEAL_SLOTS.indexOf(a.meal_slot) - MEAL_SLOTS.indexOf(b.meal_slot) || a.sort - b.sort)
    .map((item) => ({
      day_of_week: item.day_of_week,
      meal_slot: item.meal_slot,
      description: item.description,
      kcal: item.kcal,
      protein_g: item.protein_g,
      carbs_g: item.carbs_g,
      fat_g: item.fat_g,
    }))
}

function parseMacroFields(source: { kcal: string; protein_g: string; carbs_g: string; fat_g: string }, subject: string, integerOnly: boolean): DraftsResult<MacroInputs> {
  const kcal = parseOptionalNumber(source.kcal, { integer: true, max: 20000 })
  if (!kcal.ok) return { ok: false, error: `Las calorías de ${subject} tienen que ser un entero.` }
  const protein = parseOptionalNumber(source.protein_g, { integer: integerOnly, max: 2000 })
  const carbs = parseOptionalNumber(source.carbs_g, { integer: integerOnly, max: 2000 })
  const fat = parseOptionalNumber(source.fat_g, { integer: integerOnly, max: 2000 })
  if (!protein.ok || !carbs.ok || !fat.ok) return { ok: false, error: `Los macros de ${subject} no son válidos.` }
  return { ok: true, value: { kcal: kcal.value, protein_g: protein.value, carbs_g: carbs.value, fat_g: fat.value } }
}

/** Objetivos diarios: kcal y macros enteros (columnas `int` en `meal_plans`). */
export function draftToTargets(draft: MealTargetsDraft): DraftsResult<MacroInputs> {
  return parseMacroFields(draft, 'los objetivos diarios', true)
}

export function draftsToMealItems(drafts: MealItemDraft[]): DraftsResult<MealItemInput[]> {
  const items: MealItemInput[] = []
  for (const draft of drafts) {
    const description = draft.description.trim()
    const untouched = !description && !draft.kcal.trim() && !draft.protein_g.trim() && !draft.carbs_g.trim() && !draft.fat_g.trim()
    if (untouched) continue
    if (!description) return { ok: false, error: 'Falta la descripción de una comida del plan.' }
    const macros = parseMacroFields(draft, `"${description}"`, false)
    if (!macros.ok) return macros
    items.push({
      day_of_week: draft.day === '' ? null : (Number(draft.day) as DayOfWeek),
      meal_slot: draft.meal_slot,
      description,
      ...macros.value,
    })
  }
  return { ok: true, value: items }
}

// ---------------------------------------------------------------------------
// Puro: registros y cumplimiento
// ---------------------------------------------------------------------------

export interface MealDayStatus {
  date: string
  day: DayOfWeek
  kcal: number
  entries: number
  /** Todas las comidas del día tienen kcal (si no, el día no se puede medir). */
  measured: boolean
  status: KcalStatus
  isToday: boolean
  isFuture: boolean
}

export interface MealWeekCompliance {
  days: MealDayStatus[]
  loggedDays: number
  measuredDays: number
  daysWithinTarget: number
  /** Días contra los que se mide: 7 si la semana terminó, los transcurridos si está en curso. */
  consideredDays: number
  /** daysWithinTarget / consideredDays, o `null` sin objetivo calórico o sin días. */
  adherence: number | null
  /** Promedio de macros de los días con registro. */
  averages: Macros | null
}

/** Cumplimiento semanal: un día "cumple" si todas sus comidas tienen kcal y el total está a ±10 % del objetivo. */
export function mealWeekCompliance(
  weekStart: string,
  plan: Pick<MealPlan, 'target_kcal'> | null,
  logs: Pick<MealLog, 'eaten_at' | 'kcal' | 'protein_g' | 'carbs_g' | 'fat_g'>[],
  today: string,
): MealWeekCompliance {
  const target = plan?.target_kcal ?? null
  const dates = weekDates(weekStart)
  const byDate = new Map<string, typeof logs>()
  for (const log of logs) {
    const key = dateKeyInZone(log.eaten_at)
    byDate.set(key, [...(byDate.get(key) ?? []), log])
  }
  const days: MealDayStatus[] = dates.map((date) => {
    const entries = byDate.get(date) ?? []
    const totals = sumMacros(entries)
    const measured = entries.length > 0 && totals.missingKcal === 0
    return {
      date,
      day: dayOfWeek(date),
      kcal: totals.kcal,
      entries: entries.length,
      measured,
      status: entries.length === 0 ? (target ? 'sin-datos' : 'sin-objetivo') : measured ? kcalStatus(totals.kcal, target) : (target ? 'sin-datos' : 'sin-objetivo'),
      isToday: date === today,
      isFuture: date > today,
    }
  })
  const consideredDays = elapsedDaysInWeek(weekStart, today)
  const daysWithinTarget = days.filter((day) => day.status === 'en-rango').length
  const logged = days.filter((day) => day.entries > 0)
  const sums = sumMacros(logs.filter((log) => dates.includes(dateKeyInZone(log.eaten_at))))
  return {
    days,
    loggedDays: logged.length,
    measuredDays: days.filter((day) => day.measured).length,
    daysWithinTarget,
    consideredDays,
    adherence: target && consideredDays > 0 ? Math.min(1, daysWithinTarget / consideredDays) : null,
    averages: logged.length
      ? {
        kcal: Math.round(sums.kcal / logged.length),
        protein_g: Math.round(sums.protein_g / logged.length),
        carbs_g: Math.round(sums.carbs_g / logged.length),
        fat_g: Math.round(sums.fat_g / logged.length),
      }
      : null,
  }
}

// ---------------------------------------------------------------------------
// Puro: foto
// ---------------------------------------------------------------------------

export const MAX_PHOTO_BYTES = 10 * 1024 * 1024
export const MAX_PHOTO_SIDE = 1280
export const PHOTO_QUALITY = 0.8

/** Tamaño final manteniendo proporción, con el lado mayor ≤ `max` (nunca agranda). */
export function fitWithin(width: number, height: number, max = MAX_PHOTO_SIDE): { width: number; height: number } {
  const longest = Math.max(width, height)
  if (longest <= max) return { width, height }
  const scale = max / longest
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

/** `{user_id}/{uuid}.jpg`, la forma que exigen las policies del bucket. */
export function photoPath(userId: string, id: string): string {
  return `${userId}/${id}.jpg`
}

async function decodeImage(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; release: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file)
      return { source: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() }
    } catch { /* cae al <img> */ }
  }
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.decoding = 'async'
    image.src = url
    await image.decode()
    return { source: image, width: image.naturalWidth, height: image.naturalHeight, release: () => URL.revokeObjectURL(url) }
  } catch (cause) {
    URL.revokeObjectURL(url)
    throw cause
  }
}

/** Reduce la foto a ≤1280 px y la reencodea como JPEG (~0.8) en el cliente. */
export async function compressImage(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new Error('El archivo tiene que ser una imagen.')
  let decoded
  try {
    decoded = await decodeImage(file)
  } catch {
    throw new Error('No pudimos leer esa imagen. Probá con otra foto (JPG o PNG).')
  }
  try {
    const { width, height } = fitWithin(decoded.width, decoded.height)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Tu navegador no pudo procesar la foto.')
    context.fillStyle = '#ffffff' // PNG con transparencia → fondo blanco en el JPEG
    context.fillRect(0, 0, width, height)
    context.drawImage(decoded.source, 0, 0, width, height)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', PHOTO_QUALITY))
    if (!blob) throw new Error('No pudimos comprimir la foto.')
    if (blob.size > MAX_PHOTO_BYTES) throw new Error('La foto sigue pesando más de 10 MB. Probá con otra.')
    return blob
  } finally {
    decoded.release()
  }
}

// ---------------------------------------------------------------------------
// Supabase: planes
// ---------------------------------------------------------------------------

export interface MealWeek {
  plan: MealPlan
  items: MealPlanItem[]
}

export interface SaveMealPlanInput {
  weekStart: string
  planId: string | null
  title: string
  notes: string | null
  targets: MacroInputs
  items: MealItemInput[]
}

function toItemRows(planId: string, items: MealItemInput[]) {
  const counters = new Map<string, number>()
  return items.map((item) => {
    const bucket = `${item.day_of_week ?? 'all'}-${item.meal_slot}`
    const sort = counters.get(bucket) ?? 0
    counters.set(bucket, sort + 1)
    return { plan_id: planId, ...item, sort }
  })
}

export async function getMealWeek(weekStart: string): Promise<MealWeek | null> {
  const { data: plan, error } = await supabase
    .from('meal_plans')
    .select('*')
    .eq('week_start', weekStart)
    .eq('status', 'active')
    .maybeSingle()
  if (error) throw error
  if (!plan) return null
  const { data: items, error: itemsError } = await supabase
    .from('meal_plan_items')
    .select('*')
    .eq('plan_id', (plan as MealPlan).id)
    .order('sort', { ascending: true })
  if (itemsError) throw itemsError
  return { plan: plan as MealPlan, items: (items ?? []) as MealPlanItem[] }
}

/** Crea o actualiza el plan (ítems nuevos primero, después se borran los viejos). */
export async function saveMealPlan(input: SaveMealPlanInput): Promise<string> {
  if (!isMonday(input.weekStart)) throw new Error('La semana tiene que empezar un lunes.')
  const title = input.title.trim()
  if (!title) throw new Error('El plan necesita un título.')
  const fields = {
    title,
    notes: input.notes,
    target_kcal: input.targets.kcal,
    target_protein_g: input.targets.protein_g,
    target_carbs_g: input.targets.carbs_g,
    target_fat_g: input.targets.fat_g,
  }

  if (input.planId) {
    const { error } = await supabase.from('meal_plans').update(fields).eq('id', input.planId)
    if (error) throw error
    const { data: old, error: oldError } = await supabase.from('meal_plan_items').select('id').eq('plan_id', input.planId)
    if (oldError) throw oldError
    if (input.items.length) {
      const { error: insertError } = await supabase.from('meal_plan_items').insert(toItemRows(input.planId, input.items))
      if (insertError) throw insertError
    }
    const oldIds = ((old ?? []) as { id: string }[]).map((row) => row.id)
    if (oldIds.length) {
      const { error: deleteError } = await supabase.from('meal_plan_items').delete().in('id', oldIds)
      if (deleteError) throw deleteError
    }
    return input.planId
  }

  const { data, error } = await supabase
    .from('meal_plans')
    .insert({ week_start: input.weekStart, status: 'active', created_by: 'user', ...fields })
    .select('id')
    .single()
  if (error) {
    if ((error as { code?: string }).code === '23505') throw new Error('Esa semana ya tiene un plan activo. Recargá la pantalla.')
    throw error
  }
  const planId = (data as { id: string }).id
  if (input.items.length) {
    const { error: itemsError } = await supabase.from('meal_plan_items').insert(toItemRows(planId, input.items))
    if (itemsError) {
      await supabase.from('meal_plans').delete().eq('id', planId)
      throw itemsError
    }
  }
  return planId
}

export async function copyMealPlan(fromWeek: string, toWeek: string): Promise<string> {
  const source = await getMealWeek(fromWeek)
  if (!source) throw new Error('La semana anterior no tiene un plan para copiar.')
  return saveMealPlan({
    weekStart: toWeek,
    planId: null,
    title: source.plan.title,
    notes: source.plan.notes,
    targets: {
      kcal: source.plan.target_kcal,
      protein_g: source.plan.target_protein_g,
      carbs_g: source.plan.target_carbs_g,
      fat_g: source.plan.target_fat_g,
    },
    items: mealItemsToInputs(source.items),
  })
}

export async function deleteMealPlan(planId: string): Promise<void> {
  const { error } = await supabase.from('meal_plans').delete().eq('id', planId)
  if (error) throw error
}

// ---------------------------------------------------------------------------
// Supabase: registros y fotos
// ---------------------------------------------------------------------------

/** Comidas registradas en un día calendario de Buenos Aires, en orden cronológico. */
export async function listMealLogsForDay(dateKey: string): Promise<MealLog[]> {
  const { from, to } = dayBounds(dateKey)
  return listMealLogsBetween(from, to)
}

export async function listMealLogsForWeek(weekStart: string): Promise<MealLog[]> {
  const { from, to } = weekBounds(weekStart)
  return listMealLogsBetween(from, to)
}

async function listMealLogsBetween(from: string, to: string): Promise<MealLog[]> {
  const { data, error } = await supabase
    .from('meal_logs')
    .select('*')
    .gte('eaten_at', from)
    .lt('eaten_at', to)
    .order('eaten_at', { ascending: true })
  if (error) throw error
  return (data ?? []) as MealLog[]
}

/** Sube la foto ya comprimida a `meal-photos/{user_id}/{uuid}.jpg` y devuelve la ruta. */
export async function uploadMealPhoto(blob: Blob): Promise<string> {
  if (blob.size > MAX_PHOTO_BYTES) throw new Error('La foto pesa más de 10 MB.')
  const { data, error } = await supabase.auth.getUser()
  if (error) throw error
  const userId = data.user?.id
  if (!userId) throw new Error('Tu sesión expiró. Volvé a entrar.')
  const path = photoPath(userId, crypto.randomUUID())
  const { error: uploadError } = await supabase.storage
    .from(MEAL_PHOTOS_BUCKET)
    .upload(path, blob, { contentType: 'image/jpeg', upsert: false })
  if (uploadError) throw uploadError
  return path
}

export async function removeMealPhotos(paths: string[]): Promise<void> {
  if (!paths.length) return
  const { error } = await supabase.storage.from(MEAL_PHOTOS_BUCKET).remove(paths)
  if (error) throw error
}

const SIGNED_URL_SECONDS = 60 * 60

/** URLs firmadas (1 h) para mostrar fotos del bucket privado. Las rutas que fallen quedan afuera. */
export async function getMealPhotoUrls(paths: string[]): Promise<Record<string, string>> {
  const unique = [...new Set(paths.filter(Boolean))]
  if (!unique.length) return {}
  const { data, error } = await supabase.storage.from(MEAL_PHOTOS_BUCKET).createSignedUrls(unique, SIGNED_URL_SECONDS)
  if (error) throw error
  const urls: Record<string, string> = {}
  for (const entry of data ?? []) {
    if (entry.path && entry.signedUrl && !entry.error) urls[entry.path] = entry.signedUrl
  }
  return urls
}

export interface MealLogDraft {
  slot: MealSlot
  description: string
  eatenAt: string // valor de <input type="datetime-local">
  kcal: string
  protein_g: string
  carbs_g: string
  fat_g: string
  notes: string
}

export interface MealLogInput {
  eaten_at: string
  meal_slot: MealSlot
  description: string
  kcal: number | null
  protein_g: number | null
  carbs_g: number | null
  fat_g: number | null
  notes: string | null
}

export function draftToMealLog(draft: MealLogDraft): DraftsResult<MealLogInput> {
  const description = draft.description.trim()
  if (!description) return { ok: false, error: 'Contá qué comiste.' }
  const eaten = fromDateTimeInput(draft.eatenAt)
  if (!eaten) return { ok: false, error: 'La fecha y hora no son válidas.' }
  const macros = parseMacroFields(draft, 'esta comida', false)
  if (!macros.ok) return macros
  return {
    ok: true,
    value: { eaten_at: eaten, meal_slot: draft.slot, description, notes: cleanText(draft.notes), ...macros.value },
  }
}

/** Guarda la comida (con foto opcional ya comprimida). Si el insert falla, borra la foto subida. */
export async function createMealLog(input: MealLogInput, photo: Blob | null): Promise<string> {
  const photoPathValue = photo ? await uploadMealPhoto(photo) : null
  const { data, error } = await supabase
    .from('meal_logs')
    .insert({ ...input, photo_path: photoPathValue, source: 'app' })
    .select('id')
    .single()
  if (error) {
    if (photoPathValue) await removeMealPhotos([photoPathValue]).catch(() => undefined)
    throw error
  }
  return (data as { id: string }).id
}

export async function deleteMealLog(log: Pick<MealLog, 'id' | 'photo_path'>): Promise<void> {
  const { error } = await supabase.from('meal_logs').delete().eq('id', log.id)
  if (error) throw error
  if (log.photo_path) await removeMealPhotos([log.photo_path]).catch(() => undefined)
}
