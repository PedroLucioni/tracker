import { describe, expect, it } from 'vitest'
import {
  draftsToPlanItems, draftsToSets, emptyExerciseDraft, emptyPlanItemDraft, firstNumber, groupItemsByDay,
  groupSessionSets, itemsToInputs, prefillExercises, sessionVolume, setVolume, weekCompliance, weeklyVolumes,
  type WorkoutSessionWithSets,
} from './training'
import type { DayOfWeek, TrainingPlanItem, WorkoutSet } from './types'

let seq = 0
function item(day: DayOfWeek, exercise: string, extra: Partial<TrainingPlanItem> = {}): TrainingPlanItem {
  seq += 1
  return {
    id: `i${seq}`, user_id: 'u', created_at: '', plan_id: 'p', day_of_week: day, exercise,
    sets: 3, reps: '8-10', target_weight_kg: 60, notes: null, sort: 0, ...extra,
  }
}
function set(exercise: string, n: number, reps: number | null, weight: number | null): WorkoutSet {
  return { id: `s${exercise}${n}`, user_id: 'u', created_at: '', session_id: 'x', exercise, set_number: n, reps, weight_kg: weight, rpe: null, notes: null }
}
function session(performedOn: string, sets: WorkoutSet[] = []): WorkoutSessionWithSets {
  seq += 1
  return { id: `w${seq}`, user_id: 'u', created_at: '', performed_on: performedOn, plan_id: 'p', day_of_week: null, notes: null, source: 'app', workout_sets: sets }
}

describe('plan items', () => {
  it('groups by day with all seven days present and sorted by sort', () => {
    const grouped = groupItemsByDay([item(2, 'B', { sort: 1 }), item(2, 'A', { sort: 0 }), item(5, 'C')])
    expect(Object.keys(grouped)).toHaveLength(7)
    expect(grouped[2].map((i) => i.exercise)).toEqual(['A', 'B'])
    expect(grouped[1]).toEqual([])
  })

  it('validates plan drafts, skipping empty rows', () => {
    const empty = emptyPlanItemDraft(1)
    const filled = { ...emptyPlanItemDraft(3), exercise: ' Sentadilla ', sets: '4', reps: '6-8', weight: '82,5', notes: ' pausa ' }
    expect(draftsToPlanItems([empty, filled])).toEqual({
      ok: true,
      value: [{ day_of_week: 3, exercise: 'Sentadilla', sets: 4, reps: '6-8', target_weight_kg: 82.5, notes: 'pausa' }],
    })
  })

  it('rejects rows without exercise name or with invalid numbers', () => {
    expect(draftsToPlanItems([{ ...emptyPlanItemDraft(1), sets: '3' }]).ok).toBe(false)
    expect(draftsToPlanItems([{ ...emptyPlanItemDraft(1), exercise: 'X', sets: '0' }]).ok).toBe(false)
    expect(draftsToPlanItems([{ ...emptyPlanItemDraft(1), exercise: 'X', weight: 'pesado' }]).ok).toBe(false)
  })

  it('copies items ordered by day and sort', () => {
    const copy = itemsToInputs([item(3, 'B', { sort: 1 }), item(1, 'A'), item(3, 'C', { sort: 0 })])
    expect(copy.map((i) => i.exercise)).toEqual(['A', 'C', 'B'])
    expect(copy[0]).not.toHaveProperty('id')
  })
})

describe('volume', () => {
  it('multiplies reps by weight and ignores incomplete sets', () => {
    expect(setVolume({ reps: 8, weight_kg: 50 })).toBe(400)
    expect(setVolume({ reps: null, weight_kg: 50 })).toBe(0)
    expect(setVolume({ reps: 8, weight_kg: null })).toBe(0)
    expect(sessionVolume({ workout_sets: [set('A', 1, 10, 20), set('A', 2, 10, 20), set('B', 1, 5, null)] })).toBe(400)
  })

  it('groups session sets by exercise', () => {
    const groups = groupSessionSets([set('Press', 2, 8, 40), set('Remo', 1, 10, 30), set('press', 1, 8, 40)])
    expect(groups.map((g) => [g.exercise, g.sets.length])).toEqual([['press', 2], ['Remo', 1]])
  })
})

describe('weekCompliance', () => {
  const items = [item(1, 'A'), item(1, 'B'), item(3, 'C'), item(5, 'D')] // lun, mié, vie
  const weekStart = '2026-12-07'

  it('counts trained planned days like the weekly auto review', () => {
    const sessions = [
      session('2026-12-07', [set('A', 1, 10, 100)]),
      session('2026-12-07', [set('B', 1, 10, 50)]), // mismo día: cuenta una vez
      session('2026-12-09'),
      session('2026-12-10'), // jueves: no planificado
      session('2026-11-30'), // otra semana: ignorada
    ]
    const result = weekCompliance(weekStart, items, sessions, '2026-12-11')
    expect(result.plannedDays).toBe(3)
    expect(result.completedDays).toBe(2)
    expect(result.extraDays).toBe(1)
    expect(result.adherence).toBeCloseTo(2 / 3)
    expect(result.sessionCount).toBe(4)
    expect(result.volume).toBe(1500)
    expect(result.days[0]).toMatchObject({ day: 1, planned: 2, trained: true, isPast: true, isToday: false })
    expect(result.days[4]).toMatchObject({ day: 5, planned: 1, trained: false, isToday: true })
  })

  it('has null adherence when there is no plan', () => {
    expect(weekCompliance(weekStart, [], [session('2026-12-08')], '2026-12-11').adherence).toBeNull()
  })
})

describe('weeklyVolumes', () => {
  it('buckets sessions by week', () => {
    const sessions = [session('2026-12-07', [set('A', 1, 10, 10)]), session('2026-11-30', [set('A', 1, 5, 10)]), session('2026-12-08')]
    const points = weeklyVolumes(sessions, ['2026-11-30', '2026-12-07'])
    expect(points).toEqual([
      { weekStart: '2026-11-30', volume: 50, sessionCount: 1, trainedDays: 1 },
      { weekStart: '2026-12-07', volume: 100, sessionCount: 2, trainedDays: 2 },
    ])
  })
})

describe('session drafts', () => {
  it('prefills exercises with the planned sets, first rep number and target weight', () => {
    const [first, second] = prefillExercises([item(1, 'Sentadilla', { sets: 4, reps: '8-10', target_weight_kg: 82.5, sort: 0 }), item(1, 'Plancha', { sets: null, reps: null, target_weight_kg: null, sort: 1 })])
    expect(first.exercise).toBe('Sentadilla')
    expect(first.sets).toHaveLength(4)
    expect(first.sets[0]).toMatchObject({ reps: '8', weight: '82,5', rpe: '' })
    expect(second.sets).toHaveLength(3)
    expect(second.sets[0]).toMatchObject({ reps: '', weight: '' })
    expect(firstNumber('AMRAP')).toBe('')
  })

  it('flattens drafts to numbered sets and drops empty ones', () => {
    const exercise = emptyExerciseDraft('Press', 3)
    exercise.sets[0] = { ...exercise.sets[0], reps: '8', weight: '40', rpe: '8,5' }
    exercise.sets[2] = { ...exercise.sets[2], reps: '6' }
    const result = draftsToSets([exercise, emptyExerciseDraft('Vacío', 2)])
    expect(result).toEqual({
      ok: true,
      value: [
        { exercise: 'Press', set_number: 1, reps: 8, weight_kg: 40, rpe: 8.5 },
        { exercise: 'Press', set_number: 2, reps: 6, weight_kg: null, rpe: null },
      ],
    })
  })

  it('rejects empty sessions, bad numbers and unnamed exercises', () => {
    expect(draftsToSets([emptyExerciseDraft('X', 2)]).ok).toBe(false)
    const bad = emptyExerciseDraft('X', 1)
    bad.sets[0].reps = '8.5'
    expect(draftsToSets([bad]).ok).toBe(false)
    const rpe = emptyExerciseDraft('X', 1)
    rpe.sets[0].rpe = '11'
    expect(draftsToSets([rpe]).ok).toBe(false)
    const unnamed = emptyExerciseDraft('', 1)
    unnamed.sets[0].reps = '5'
    expect(draftsToSets([unnamed]).ok).toBe(false)
  })
})
