import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createWorkoutSession, saveTrainingPlan } from './training'
import { createMealLog, getMealPhotoUrls, uploadMealPhoto, deleteMealLog, saveMealPlan, type MealLogInput } from './meals'

type Result = { data: unknown; error: unknown }
const state = vi.hoisted(() => ({
  calls: [] as { table: string; method: string; args: unknown[] }[],
  respond: (() => ({ data: null, error: null })) as (table: string, methods: string[]) => { data: unknown; error: unknown },
  uploads: [] as { path: string; blob: Blob; options: unknown }[],
  removed: [] as string[][],
  uploadError: null as unknown,
  userId: 'user-1' as string | null,
  signed: { data: [] as unknown[], error: null as unknown },
}))

vi.mock('../supabaseClient', () => {
  function makeChain(table: string) {
    const methods: string[] = []
    const proxy: unknown = new Proxy({}, {
      get(_target, prop: string) {
        if (prop === 'then') {
          const result = state.respond(table, methods)
          return (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => Promise.resolve(result).then(resolve, reject)
        }
        return (...args: unknown[]) => {
          methods.push(prop)
          state.calls.push({ table, method: prop, args })
          return proxy
        }
      },
    })
    return proxy
  }
  return {
    supabase: {
      from: (table: string) => makeChain(table),
      auth: { getUser: async () => ({ data: { user: state.userId ? { id: state.userId } : null }, error: null }) },
      storage: {
        from: () => ({
          upload: async (path: string, blob: Blob, options: unknown) => { state.uploads.push({ path, blob, options }); return { error: state.uploadError } },
          remove: async (paths: string[]) => { state.removed.push(paths); return { error: null } },
          createSignedUrls: async () => state.signed,
        }),
      },
    },
  }
})

const calls = (table: string, method: string) => state.calls.filter((call) => call.table === table && call.method === method)

beforeEach(() => {
  state.calls = []
  state.uploads = []
  state.removed = []
  state.uploadError = null
  state.userId = 'user-1'
  state.signed = { data: [], error: null }
  state.respond = (_table, methods): Result => methods.includes('single') ? { data: { id: 'new-id' }, error: null } : { data: [], error: null }
})

describe('training plan writes', () => {
  const items = [
    { day_of_week: 1 as const, exercise: 'Sentadilla', sets: 4, reps: '6-8', target_weight_kg: 80, notes: null },
    { day_of_week: 1 as const, exercise: 'Prensa', sets: 3, reps: '10', target_weight_kg: null, notes: 'lento' },
    { day_of_week: 3 as const, exercise: 'Press', sets: 3, reps: '8', target_weight_kg: 40, notes: null },
  ]

  it('creates a plan sending every NOT NULL column and a sort per day', async () => {
    const id = await saveTrainingPlan({ weekStart: '2026-12-07', planId: null, title: ' Fuerza ', notes: null, items })
    expect(id).toBe('new-id')
    expect(calls('training_plans', 'insert')[0].args[0]).toEqual({ week_start: '2026-12-07', status: 'active', title: 'Fuerza', notes: null, created_by: 'user' })
    const rows = calls('training_plan_items', 'insert')[0].args[0] as { day_of_week: number; sort: number; plan_id: string }[]
    expect(rows.map((row) => [row.day_of_week, row.sort])).toEqual([[1, 0], [1, 1], [3, 0]])
    expect(rows.every((row) => row.plan_id === 'new-id')).toBe(true)
  })

  it('refuses weeks that do not start on Monday before touching the database', async () => {
    await expect(saveTrainingPlan({ weekStart: '2026-12-08', planId: null, title: 'x', notes: null, items })).rejects.toThrow('lunes')
    expect(state.calls).toHaveLength(0)
  })

  it('reports a concurrent active plan (unique violation) in plain Spanish', async () => {
    state.respond = (table, methods) => table === 'training_plans' && methods.includes('insert') ? { data: null, error: { code: '23505', message: 'duplicate key' } } : { data: [], error: null }
    await expect(saveTrainingPlan({ weekStart: '2026-12-07', planId: null, title: 'x', notes: null, items })).rejects.toThrow('ya tiene un plan activo')
  })

  it('rolls the plan back when its items fail to insert', async () => {
    state.respond = (table, methods) => {
      if (table === 'training_plan_items' && methods.includes('insert')) return { data: null, error: { message: 'boom' } }
      return methods.includes('single') ? { data: { id: 'new-id' }, error: null } : { data: [], error: null }
    }
    await expect(saveTrainingPlan({ weekStart: '2026-12-07', planId: null, title: 'x', notes: null, items })).rejects.toMatchObject({ message: 'boom' })
    expect(calls('training_plans', 'delete')).toHaveLength(1)
  })

  it('on edit inserts the new items before deleting the old ones', async () => {
    state.respond = (table, methods) => table === 'training_plan_items' && methods.includes('select') ? { data: [{ id: 'old-1' }], error: null } : { data: null, error: null }
    await saveTrainingPlan({ weekStart: '2026-12-07', planId: 'plan-1', title: 'x', notes: null, items })
    const order = state.calls.filter((call) => call.table === 'training_plan_items').map((call) => call.method)
    expect(order.indexOf('insert')).toBeLessThan(order.indexOf('delete'))
    expect(calls('training_plan_items', 'in')[0].args).toEqual(['id', ['old-1']])
    expect(calls('training_plans', 'insert')).toHaveLength(0)
  })

  it('logs a session with source app and removes it if the sets fail', async () => {
    await createWorkoutSession({ performedOn: '2026-12-06', planId: 'p', dayOfWeek: 7, notes: null, sets: [{ exercise: 'A', set_number: 1, reps: 5, weight_kg: 10, rpe: null }] })
    expect(calls('workout_sessions', 'insert')[0].args[0]).toEqual({ performed_on: '2026-12-06', plan_id: 'p', day_of_week: 7, notes: null, source: 'app' })
    expect(calls('workout_sets', 'insert')[0].args[0]).toEqual([{ session_id: 'new-id', exercise: 'A', set_number: 1, reps: 5, weight_kg: 10, rpe: null, notes: null }])

    state.calls = []
    state.respond = (table, methods) => table === 'workout_sets' && methods.includes('insert') ? { data: null, error: { message: 'sets failed' } } : methods.includes('single') ? { data: { id: 'new-id' }, error: null } : { data: [], error: null }
    await expect(createWorkoutSession({ performedOn: '2026-12-06', planId: null, dayOfWeek: null, notes: null, sets: [{ exercise: 'A', set_number: 1, reps: 5, weight_kg: null, rpe: null }] })).rejects.toMatchObject({ message: 'sets failed' })
    expect(calls('workout_sessions', 'delete')).toHaveLength(1)
  })
})

describe('meal plan writes', () => {
  it('creates the plan with targets, status and created_by, and meal_slot / sort on every item', async () => {
    await saveMealPlan({
      weekStart: '2026-12-07', planId: null, title: 'Plan', notes: 'n',
      targets: { kcal: 2200, protein_g: 150, carbs_g: null, fat_g: 70 },
      items: [
        { day_of_week: null, meal_slot: 'desayuno', description: 'Avena', kcal: 400, protein_g: null, carbs_g: null, fat_g: null },
        { day_of_week: null, meal_slot: 'desayuno', description: 'Café', kcal: null, protein_g: null, carbs_g: null, fat_g: null },
        { day_of_week: 2, meal_slot: 'cena', description: 'Pollo', kcal: 600, protein_g: 45, carbs_g: null, fat_g: null },
      ],
    })
    expect(calls('meal_plans', 'insert')[0].args[0]).toEqual({
      week_start: '2026-12-07', status: 'active', created_by: 'user', title: 'Plan', notes: 'n',
      target_kcal: 2200, target_protein_g: 150, target_carbs_g: null, target_fat_g: 70,
    })
    const rows = calls('meal_plan_items', 'insert')[0].args[0] as { meal_slot: string; sort: number; day_of_week: number | null }[]
    expect(rows.map((row) => [row.day_of_week, row.meal_slot, row.sort])).toEqual([[null, 'desayuno', 0], [null, 'desayuno', 1], [2, 'cena', 0]])
  })
})

describe('meal photos and logs', () => {
  const input: MealLogInput = { eaten_at: '2026-12-06T16:00:00.000Z', meal_slot: 'almuerzo', description: 'Pasta', kcal: 600, protein_g: null, carbs_g: null, fat_g: null, notes: null }

  it('uploads to {user_id}/{uuid}.jpg as image/jpeg', async () => {
    const path = await uploadMealPhoto(new Blob(['x'], { type: 'image/jpeg' }))
    expect(path).toMatch(/^user-1\/[0-9a-f-]{36}\.jpg$/)
    expect(state.uploads[0]).toMatchObject({ path, options: { contentType: 'image/jpeg', upsert: false } })
  })

  it('rejects photos over 10 MB and missing sessions without uploading', async () => {
    await expect(uploadMealPhoto({ size: 10 * 1024 * 1024 + 1 } as Blob)).rejects.toThrow('10 MB')
    state.userId = null
    await expect(uploadMealPhoto(new Blob(['x']))).rejects.toThrow('sesión')
    expect(state.uploads).toHaveLength(0)
  })

  it('saves the log with source app and the photo path', async () => {
    await createMealLog(input, new Blob(['x']))
    const row = calls('meal_logs', 'insert')[0].args[0] as Record<string, unknown>
    expect(row).toMatchObject({ description: 'Pasta', meal_slot: 'almuerzo', source: 'app', photo_path: state.uploads[0].path })
  })

  it('saves without photo and does not touch storage', async () => {
    await createMealLog(input, null)
    expect(calls('meal_logs', 'insert')[0].args[0]).toMatchObject({ photo_path: null, source: 'app' })
    expect(state.uploads).toHaveLength(0)
  })

  it('removes the uploaded photo when the insert fails', async () => {
    state.respond = () => ({ data: null, error: { message: 'insert failed' } })
    await expect(createMealLog(input, new Blob(['x']))).rejects.toMatchObject({ message: 'insert failed' })
    expect(state.removed).toEqual([[state.uploads[0].path]])
  })

  it('removes the photo when deleting a log', async () => {
    await deleteMealLog({ id: 'm1', photo_path: 'user-1/a.jpg' })
    expect(state.removed).toEqual([['user-1/a.jpg']])
  })

  it('maps signed URLs by path and skips failed ones', async () => {
    state.signed = { data: [{ path: 'a.jpg', signedUrl: 'https://s/a', error: null }, { path: 'b.jpg', signedUrl: null, error: 'Object not found' }], error: null }
    expect(await getMealPhotoUrls(['a.jpg', 'b.jpg', 'a.jpg'])).toEqual({ 'a.jpg': 'https://s/a' })
    expect(await getMealPhotoUrls([])).toEqual({})
  })
})
