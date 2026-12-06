import { z } from 'zod'
import {
  activePlan,
  type Context,
  goalFields,
  goalHistory,
  listGoals,
  mealFields,
  metrics,
  ownedGoal,
  page,
  reviewFields,
  selectOwn,
} from './data.ts'
import { AgentError, checked } from './errors.ts'
import { addDays, dayOfWeek, localDate, periodKey, startOfLocalDay, timeZone, weekStart } from './periods.ts'
import { downloadPhoto } from './photos.ts'

const uuid = z.guid()
const date = z.iso.date().refine(
  (value) => value >= '1900-01-01' && value < '9999-01-01',
  'Fecha fuera de rango.',
)
const monday = date.refine((value) => dayOfWeek(value) === 1, 'La semana debe empezar un lunes.')
  .describe('Fecha del lunes, en formato YYYY-MM-DD.')
const shortText = z.string().trim().min(1).max(200)
const description = z.string().trim().min(1).max(600)
const notes = z.string().trim().max(1000).nullish()
const amount = z.number().min(0).max(100_000)
const kcal = amount.int()
const weekday = z.number().int().min(1).max(7)
const period = z.enum(['daily', 'weekly', 'monthly'])
const kind = z.enum(['training', 'meals'])
const slot = z.enum(['desayuno', 'almuerzo', 'merienda', 'cena', 'snack'])
const pageFields = {
  offset: z.number().int().min(0).max(100_000).default(0),
  limit: z.number().int().min(1).max(25).default(15),
}
const planPage = z.strictObject({ week_start: monday, ...pageFields })
const dateRange = z.strictObject({
  from: date.describe('Primer día local incluido.'),
  to: date.describe('Último día local incluido.'),
  ...pageFields,
}).refine(({ from, to }) => from <= to && to <= addDays(from, 92), 'Elegí un rango de hasta 93 días.')
const goalReference = { goal_id: uuid.optional(), title: shortText.optional() }
const exactlyOneGoal = ({ goal_id, title }: { goal_id?: string; title?: string }) =>
  Boolean(goal_id) !== Boolean(title)
const summary = z.record(z.string(), z.unknown())
  .refine((value) => JSON.stringify(value).length <= 6000, 'El resumen supera 6000 caracteres.')
const macros = {
  kcal: kcal.nullish(),
  protein_g: amount.nullish(),
  carbs_g: amount.nullish(),
  fat_g: amount.nullish(),
}
const set = z.strictObject({
  reps: z.number().int().min(0).max(1000).nullish(),
  weight_kg: amount.nullish(),
  rpe: z.number().min(0).max(10).nullish(),
  notes,
})
const plan = {
  week_start: monday,
  title: shortText,
  notes,
  expected_plan_id: uuid.nullable().optional()
    .describe('ID del plan activo consultado. Usá null si no había plan; si cambió, la escritura falla.'),
}
const mealInput = z.strictObject({
  description,
  meal_slot: slot.nullish(),
  eaten_at: z.iso.datetime({ offset: true }).optional()
    .describe('Fecha y hora ISO 8601 con offset, p. ej. 2026-12-05T13:00:00-03:00. Por defecto ahora.'),
  ...macros,
  notes,
  photo_path: z.string().regex(/^[a-f0-9-]{36}\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.jpg$/i).max(77)
    .optional()
    .describe('Ruta de un JPEG ya subido al bucket meal-photos, en formato {user_id}/{uuid}.jpg.'),
  openaiFileIdRefs: z.array(z.strictObject({
    name: z.string().max(300),
    id: z.string().max(300),
    mime_type: z.string().max(100),
    download_link: z.url().max(8000),
  })).length(1).optional().describe('Adjuntá una foto JPEG de la comida, de hasta 10 MB.'),
})

function tool<S extends z.ZodObject, Output>(
  description: string,
  method: 'GET' | 'POST' | 'DELETE',
  schema: S,
  run: (ctx: Context, input: z.output<S>) => Promise<Output>,
  options: { photo?: true; destructive?: true; idempotent?: true } = {},
) {
  return {
    description,
    method,
    schema,
    ...options,
    async execute(ctx: Context, input: unknown) {
      const parsed = schema.safeParse(input)
      if (!parsed.success) {
        const details = parsed.error.issues.slice(0, 5).map((issue) => {
          const field = issue.path.join('.')
          return field ? `${field}: ${issue.message}` : issue.message
        })
        throw new AgentError(400, 'invalid_input', details.join(' | '))
      }
      return await run(ctx, parsed.data)
    },
  }
}

async function removePhoto(ctx: Context, path: string) {
  const [owner, file, ...rest] = path.split('/')
  if (owner !== ctx.userId || !file || file === '.' || file === '..' || rest.length) return false
  try {
    const { error } = await ctx.db.storage.from('meal-photos').remove([path])
    if (!error) return true
  } catch {
    // Storage and Postgres have separate transactions.
  }
  console.error('Tracker agent could not clean up a meal photo')
  return false
}

export const tools = {
  get_overview: tool(
    'Resume objetivos, planes activos de la semana y últimas revisiones.',
    'GET',
    z.strictObject({}),
    async (ctx) => {
      const today = localDate(ctx.now)
      const week = weekStart(today)
      const [goals, training, meals, ...reviews] = await Promise.all([
        listGoals(ctx, 0, 15),
        activePlan(ctx, 'training', week, 0, 10),
        activePlan(ctx, 'meals', week, 0, 10),
        ...(['training', 'meals'] as const).flatMap((kind) =>
          (['auto', 'agent'] as const).map(async (reviewer) =>
            checked(
              await selectOwn(ctx, 'weekly_reviews', 'id,kind,week_start,adherence,reviewed_by,next_plan_id')
                .eq('kind', kind).eq('reviewed_by', reviewer).order('week_start', { ascending: false }).limit(
                  1,
                ),
            )
          )
        ),
      ])
      return { today, time_zone: timeZone, week_start: week, goals, training, meals, reviews: reviews.flat() }
    },
  ),

  list_goals: tool(
    'Lista objetivos con su avance en el período actual.',
    'GET',
    z.strictObject({ ...pageFields, include_inactive: z.boolean().default(false) }),
    (ctx, input) => listGoals(ctx, input.offset, input.limit, input.include_inactive),
  ),

  get_goal_history: tool(
    'Consulta el progreso de un objetivo por período.',
    'GET',
    z.strictObject({ ...goalReference, periods: z.number().int().min(1).max(52).default(8) })
      .refine(exactlyOneGoal, 'Indicá goal_id o title.'),
    async (ctx, input) => goalHistory(ctx, await ownedGoal(ctx, input), input.periods),
  ),

  get_metrics: tool(
    'Calcula el cumplimiento agregado de objetivos activos por semana y mes.',
    'GET',
    z.strictObject({
      weekly_count: z.number().int().min(1).max(16).default(8),
      monthly_count: z.number().int().min(1).max(12).default(6),
    }),
    (ctx, input) => metrics(ctx, input.weekly_count, input.monthly_count),
  ),

  get_training_plan: tool(
    'Lee el plan activo de entrenamiento de un lunes.',
    'GET',
    planPage,
    (ctx, input) => activePlan(ctx, 'training', input.week_start, input.offset, input.limit),
  ),

  list_workouts: tool(
    'Lista sesiones y sus series entre dos fechas locales incluidas.',
    'GET',
    dateRange,
    async (ctx, input) => {
      const rows = checked(
        await selectOwn(
          ctx,
          'workout_sessions',
          'id,performed_on,plan_id,day_of_week,notes,source,workout_sets(exercise,set_number,reps,weight_kg,rpe,notes)',
        )
          .eq('workout_sets.user_id', ctx.userId).gte('performed_on', input.from).lte(
            'performed_on',
            input.to,
          )
          .order('performed_on', { ascending: false }).order('id')
          .order('exercise', { referencedTable: 'workout_sets' })
          .order('set_number', { referencedTable: 'workout_sets' }).order('id', {
            referencedTable: 'workout_sets',
          })
          .range(input.offset, input.offset + input.limit),
      )
      return page(rows ?? [], input.offset, input.limit)
    },
  ),

  get_meal_plan: tool(
    'Lee los objetivos y comidas del plan activo de un lunes.',
    'GET',
    planPage,
    (ctx, input) => activePlan(ctx, 'meals', input.week_start, input.offset, input.limit),
  ),

  list_meals: tool(
    'Lista registros de comidas entre dos fechas locales incluidas.',
    'GET',
    dateRange,
    async (ctx, input) => {
      const rows = checked(
        await selectOwn(ctx, 'meal_logs', mealFields)
          .gte('eaten_at', startOfLocalDay(input.from)).lt('eaten_at', startOfLocalDay(addDays(input.to, 1)))
          .order('eaten_at', { ascending: false }).order('id').range(
            input.offset,
            input.offset + input.limit,
          ),
      )
      return page(rows ?? [], input.offset, input.limit)
    },
  ),

  get_weekly_review: tool(
    'Lee las revisiones automática y del agente de una semana y categoría.',
    'GET',
    z.strictObject({ week_start: monday, kind }),
    async (ctx, input) => ({
      reviews: checked(
        await selectOwn(ctx, 'weekly_reviews', reviewFields)
          .eq('week_start', input.week_start).eq('kind', input.kind).order('reviewed_by'),
      ),
    }),
  ),

  log_goal: tool(
    'Fija el total de un objetivo activo para el período que contiene la fecha.',
    'POST',
    z.strictObject({
      ...goalReference,
      date: date.optional().describe('Fecha local del registro. Por defecto hoy.'),
      count: z.number().int().min(1).max(1_000_000).default(1).describe('Total final del período.'),
    }).refine(exactlyOneGoal, 'Indicá goal_id o title.'),
    async (ctx, input) => {
      const goal = await ownedGoal(ctx, input)
      if (!goal.active) throw new AgentError(409, 'inactive_goal', 'El objetivo está archivado.')
      if (goal.mode === 'boolean' && input.count !== 1) {
        throw new AgentError(400, 'invalid_count', 'Un objetivo booleano se registra con count igual a 1.')
      }
      const period_key = periodKey(goal.period, input.date ?? localDate(ctx.now))
      const count = input.count
      const id = checked(
        await ctx.db.rpc('tracker_agent_log_goal', {
          p_user_id: ctx.userId,
          p_goal_id: goal.id,
          p_period_key: period_key,
          p_count: count,
        }),
      )
      return { id, goal_id: goal.id, period_key, count }
    },
    { idempotent: true },
  ),

  create_goal: tool(
    'Crea un objetivo activo con frecuencia y modalidad.',
    'POST',
    z.strictObject({
      title: shortText,
      period,
      mode: z.enum(['boolean', 'counter']),
      target_count: z.number().int().min(1).max(1_000_000).optional(),
    }).refine(
      ({ mode, target_count }) => mode !== 'counter' || target_count !== undefined,
      'Indicá target_count para un contador.',
    ),
    async (ctx, input) =>
      checked(
        await ctx.db.from('goals').insert({
          ...input,
          user_id: ctx.userId,
          target_count: input.mode === 'counter' ? input.target_count : 1,
        }).select(goalFields).single(),
      ),
  ),

  log_workout: tool(
    'Registra una sesión con los ejercicios y sus series realizadas.',
    'POST',
    z.strictObject({
      performed_on: date,
      plan_id: uuid.nullish().describe(
        'ID de un plan de esa semana. Omitilo para usar el plan activo, si existe.',
      ),
      notes,
      exercises: z.array(z.strictObject({
        exercise: shortText,
        sets: z.array(set).min(1).max(30),
      })).min(1).max(30).refine(
        (exercises) => exercises.reduce((sum, item) => sum + item.sets.length, 0) <= 100,
        'La sesión admite hasta 100 series.',
      ),
    }),
    async (ctx, { performed_on, exercises, plan_id, notes }) => {
      const numbers = new Map<string, number>()
      const sets = exercises.flatMap(({ exercise, sets }) =>
        sets.map((entry) => {
          const key = exercise.toLowerCase()
          const set_number = (numbers.get(key) ?? 0) + 1
          numbers.set(key, set_number)
          return { ...entry, exercise, set_number }
        })
      )
      const id = checked(
        await ctx.db.rpc('tracker_agent_log_workout', {
          p_user_id: ctx.userId,
          p_performed_on: performed_on,
          p_plan_id: plan_id ?? null,
          p_notes: notes ?? null,
          p_sets: sets,
        }),
      )
      return { id, performed_on, set_count: sets.length }
    },
  ),

  log_meal: tool(
    'Registra una comida, sus macros estimados y una foto JPEG opcional adjunta.',
    'POST',
    mealInput,
    async (ctx, { openaiFileIdRefs, photo_path: existingPhoto, ...meal }) => {
      if (existingPhoto) {
        if (
          openaiFileIdRefs || !existingPhoto.startsWith(`${ctx.userId}/`) || !existingPhoto.endsWith('.jpg')
        ) {
          throw new AgentError(400, 'invalid_photo_path', 'Usá una sola foto JPEG de tu carpeta de Tracker.')
        }
        const { data: exists } = await ctx.db.storage.from('meal-photos').exists(existingPhoto)
        if (!exists) {
          throw new AgentError(422, 'photo_unavailable', 'La foto ya no está en Tracker. Volvé a adjuntarla.')
        }
      }
      const id = crypto.randomUUID()
      const uploadedPhoto = openaiFileIdRefs ? `${ctx.userId}/${id}.jpg` : null
      if (openaiFileIdRefs && uploadedPhoto) {
        const bytes = await downloadPhoto(openaiFileIdRefs[0].download_link, ctx.fetchPhoto)
        checked(
          await ctx.db.storage.from('meal-photos').upload(uploadedPhoto, bytes, {
            contentType: 'image/jpeg',
            upsert: false,
          }),
        )
      }
      const eaten_at = meal.eaten_at ?? ctx.now.toISOString()
      const result = await ctx.db.from('meal_logs').insert({
        ...meal,
        id,
        eaten_at,
        user_id: ctx.userId,
        photo_path: existingPhoto ?? uploadedPhoto,
        source: 'agent',
      }).select('id,eaten_at,photo_path').single()
      // Only remove on a definite DB rejection; a lost HTTP response can follow a successful insert.
      if (uploadedPhoto && result.error?.code && /^[0-9A-Z]{5}$/.test(result.error.code)) {
        await removePhoto(ctx, uploadedPhoto)
      }
      return checked(result)
    },
    { photo: true },
  ),

  upsert_training_plan: tool(
    'Guarda un plan de entrenamiento y archiva el plan activo anterior de esa semana.',
    'POST',
    z.strictObject({
      ...plan,
      items: z.array(z.strictObject({
        day_of_week: weekday,
        exercise: shortText,
        sets: z.number().int().min(1).max(30).nullish(),
        reps: z.string().trim().min(1).max(80).nullish(),
        target_weight_kg: amount.nullish(),
        notes,
        sort: z.number().int().min(0).max(100_000).optional(),
      })).max(50),
    }),
    (ctx, input) => savePlan(ctx, 'training', input),
    { destructive: true },
  ),

  upsert_meal_plan: tool(
    'Guarda un plan de comidas y archiva el plan activo anterior de esa semana.',
    'POST',
    z.strictObject({
      ...plan,
      target_kcal: kcal.min(1).nullish(),
      target_protein_g: kcal.nullish(),
      target_carbs_g: kcal.nullish(),
      target_fat_g: kcal.nullish(),
      items: z.array(z.strictObject({
        day_of_week: weekday.nullish().describe('1–7 para lunes a domingo; null para todos los días.'),
        meal_slot: slot,
        description,
        ...macros,
        sort: z.number().int().min(0).max(100_000).optional(),
      })).max(50),
    }),
    (ctx, input) => savePlan(ctx, 'meals', input),
    { destructive: true },
  ),

  save_weekly_review: tool(
    'Guarda la revisión del agente y vincula un plan propio de la semana siguiente.',
    'POST',
    z.strictObject({
      week_start: monday,
      kind,
      adherence: z.number().min(0).max(1).nullable(),
      summary,
      agent_notes: notes,
      next_plan_id: uuid.nullish(),
    }),
    async (ctx, input) => {
      if (input.next_plan_id) {
        const table = input.kind === 'training' ? 'training_plans' : 'meal_plans'
        const plan = checked(
          await selectOwn(ctx, table, 'id').eq('id', input.next_plan_id)
            .eq('week_start', addDays(input.week_start, 7)).maybeSingle(),
        )
        if (!plan) {
          throw new AgentError(
            404,
            'not_found',
            'No se encontró un plan propio para la semana siguiente.',
          )
        }
      }
      return checked(
        await ctx.db.from('weekly_reviews').upsert({
          ...input,
          agent_notes: input.agent_notes ?? null,
          next_plan_id: input.next_plan_id ?? null,
          user_id: ctx.userId,
          reviewed_by: 'agent',
        }, { onConflict: 'user_id,week_start,kind,reviewed_by' }).select('id,week_start,kind,next_plan_id')
          .single(),
      )
    },
    { idempotent: true },
  ),

  delete_meal_log: tool(
    'Borra una comida registrada, identificada por su ID.',
    'DELETE',
    z.strictObject({ id: uuid }),
    async (ctx, { id }) => {
      const row = checked(
        await ctx.db.from('meal_logs').delete().eq('user_id', ctx.userId)
          .eq('id', id).select('photo_path').maybeSingle(),
      )
      if (!row) throw new AgentError(404, 'not_found', 'No se encontró la comida.')
      return {
        id,
        deleted: true,
        photo_deleted: row.photo_path ? await removePhoto(ctx, row.photo_path) : null,
      }
    },
    { destructive: true, idempotent: true },
  ),

  delete_workout: tool(
    'Borra una sesión de entrenamiento y sus series, identificada por su ID.',
    'DELETE',
    z.strictObject({ id: uuid }),
    async (ctx, { id }) => {
      const row = checked(
        await ctx.db.from('workout_sessions').delete().eq('user_id', ctx.userId)
          .eq('id', id).select('id').maybeSingle(),
      )
      if (!row) throw new AgentError(404, 'not_found', 'No se encontró la sesión.')
      return { id, deleted: true }
    },
    { destructive: true, idempotent: true },
  ),
}

async function savePlan(
  ctx: Context,
  kind: 'training' | 'meals',
  { week_start, expected_plan_id, ...data }: {
    week_start: string
    expected_plan_id?: string | null
    title: string
    items: object[]
  },
) {
  const result = checked(
    await ctx.db.rpc('tracker_agent_save_plan', {
      p_user_id: ctx.userId,
      p_kind: kind,
      p_week_start: week_start,
      p_plan: data,
      p_check_expected: expected_plan_id !== undefined,
      p_expected_plan_id: expected_plan_id ?? null,
    }),
  )
  return { id: result, kind, week_start }
}

export type ToolName = keyof typeof tools
export const toolNames = Object.keys(tools) as ToolName[]
export function isToolName(name: string): name is ToolName {
  return Object.hasOwn(tools, name)
}
