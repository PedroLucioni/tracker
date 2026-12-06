export type Period = 'daily' | 'weekly' | 'monthly'
export type GoalMode = 'boolean' | 'counter'

export interface Goal {
  id: string
  title: string
  period: Period
  mode: GoalMode
  target_count: number
  active: boolean
  created_at: string
  user_id: string | null
}

export interface GoalLog {
  id: string
  goal_id: string
  period_key: string
  count: number
  created_at?: string
}

export interface Progress {
  periodKey: string
  count: number
  target: number
  done: boolean
}

export interface HistoryPoint {
  key: string
  label: string
  count: number
  target: number
}

export interface AggregatedPoint {
  key: string
  label: string
  rate: number | null
  goalCount: number
}

export interface AggregatedMetrics {
  weekly: AggregatedPoint[]
  monthly: AggregatedPoint[]
}

// ---------------------------------------------------------------------------
// Contrato de datos de planes, revisiones y agente (docs/PLAN.md).
// Espejo de supabase/migrations/0002_auth_and_plans.sql.
// `date` llega como 'YYYY-MM-DD'; `timestamptz` como ISO string.
// ---------------------------------------------------------------------------

export type MealSlot = 'desayuno' | 'almuerzo' | 'merienda' | 'cena' | 'snack'
export const MEAL_SLOTS: readonly MealSlot[] = ['desayuno', 'almuerzo', 'merienda', 'cena', 'snack']

export type PlanStatus = 'active' | 'archived'
export type PlanCreator = 'user' | 'agent' | 'auto'
export type EntrySource = 'app' | 'agent'
export type WeeklyReviewKind = 'training' | 'meals'
export type WeeklyReviewer = 'auto' | 'agent'
/** 1 = lunes … 7 = domingo. */
export type DayOfWeek = 1 | 2 | 3 | 4 | 5 | 6 | 7

/** Columnas comunes a todas las tablas nuevas. */
export interface OwnedRow {
  id: string
  user_id: string | null
  created_at: string
}

export interface TrainingPlan extends OwnedRow {
  /** Lunes de la semana, 'YYYY-MM-DD'. */
  week_start: string
  status: PlanStatus
  title: string
  notes: string | null
  created_by: PlanCreator
}

export interface TrainingPlanItem extends OwnedRow {
  plan_id: string
  day_of_week: DayOfWeek
  exercise: string
  sets: number | null
  /** Texto libre, ej. "8-10". */
  reps: string | null
  target_weight_kg: number | null
  notes: string | null
  sort: number
}

export interface WorkoutSession extends OwnedRow {
  performed_on: string
  plan_id: string | null
  day_of_week: DayOfWeek | null
  notes: string | null
  source: EntrySource
}

export interface WorkoutSet extends OwnedRow {
  session_id: string
  exercise: string
  set_number: number
  reps: number | null
  weight_kg: number | null
  rpe: number | null
  notes: string | null
}

export interface MealPlan extends OwnedRow {
  week_start: string
  status: PlanStatus
  title: string
  notes: string | null
  created_by: PlanCreator
  target_kcal: number | null
  target_protein_g: number | null
  target_carbs_g: number | null
  target_fat_g: number | null
}

export interface MealPlanItem extends OwnedRow {
  plan_id: string
  /** null = todos los días. */
  day_of_week: DayOfWeek | null
  meal_slot: MealSlot
  description: string
  kcal: number | null
  protein_g: number | null
  carbs_g: number | null
  fat_g: number | null
  sort: number
}

export interface MealLog extends OwnedRow {
  eaten_at: string
  meal_slot: MealSlot | null
  description: string
  kcal: number | null
  protein_g: number | null
  carbs_g: number | null
  fat_g: number | null
  /** Ruta dentro del bucket privado `meal-photos`: `{user_id}/{uuid}.jpg`. */
  photo_path: string | null
  source: EntrySource
  notes: string | null
}

export interface WeeklyReview extends OwnedRow {
  week_start: string
  kind: WeeklyReviewKind
  /** 0..1 */
  adherence: number | null
  summary: Record<string, unknown>
  agent_notes: string | null
  /** training_plans.id o meal_plans.id según `kind`. */
  next_plan_id: string | null
  reviewed_by: WeeklyReviewer
}

export interface AgentToken extends OwnedRow {
  name: string
  /** sha256 hex del token completo (con prefijo "trk_"). Nunca el token plano. */
  token_hash: string
  last_used_at: string | null
  revoked_at: string | null
}

export const MEAL_PHOTOS_BUCKET = 'meal-photos'

// ---------------------------------------------------------------------------
// Asistente (docs/PLAN.md, Fase 2)
// ---------------------------------------------------------------------------

export type ChatRole = 'user' | 'assistant'

/** Fila de `chat_messages`. La escribe y lee la app; el servicio del asistente no la toca. */
export interface ChatMessage extends OwnedRow {
  role: ChatRole
  content: string
  /** Fotos adjuntas: rutas del bucket `meal-photos`. */
  images: { photo_path: string }[]
  /** Herramientas que usó el asistente en este turno. */
  tools: { name: string; summary: string }[]
}
