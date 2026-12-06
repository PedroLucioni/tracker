import { describe, expect, it } from 'vitest'
import {
  draftToMealLog, draftToTargets, draftsToMealItems, emptyMealItemDraft, fitWithin, groupBySlot, kcalStatus,
  macroProgress, macroTargets, mealItemsToInputs, mealWeekCompliance, photoPath, planItemsForDay, suggestSlot, sumMacros,
} from './meals'
import type { DayOfWeek, MealLog, MealPlanItem, MealSlot } from './types'

let seq = 0
function planItem(day: DayOfWeek | null, slot: MealSlot, description: string, sort = 0): MealPlanItem {
  seq += 1
  return { id: `m${seq}`, user_id: 'u', created_at: '', plan_id: 'p', day_of_week: day, meal_slot: slot, description, kcal: null, protein_g: null, carbs_g: null, fat_g: null, sort }
}
function log(eatenAt: string, kcal: number | null, protein: number | null = null): Pick<MealLog, 'eaten_at' | 'kcal' | 'protein_g' | 'carbs_g' | 'fat_g'> {
  return { eaten_at: eatenAt, kcal, protein_g: protein, carbs_g: null, fat_g: null }
}

describe('macros', () => {
  it('sums macros treating missing values as zero and counting meals without kcal', () => {
    const totals = sumMacros([
      { kcal: 400, protein_g: 20.1, carbs_g: null, fat_g: 10 },
      { kcal: null, protein_g: 10.2, carbs_g: 30, fat_g: null },
    ])
    expect(totals).toEqual({ kcal: 400, protein_g: 30.3, carbs_g: 30, fat_g: 10, missingKcal: 1 })
  })

  it('computes progress against optional targets', () => {
    const progress = macroProgress(
      { kcal: 1100, protein_g: 90, carbs_g: 100, fat_g: 20 },
      macroTargets({ target_kcal: 2200, target_protein_g: 150, target_carbs_g: null, target_fat_g: null }),
    )
    expect(progress[0]).toMatchObject({ key: 'kcal', ratio: 0.5, remaining: 1100 })
    expect(progress[1]).toMatchObject({ key: 'protein_g', ratio: 0.6, remaining: 60 })
    expect(progress[2]).toMatchObject({ target: null, ratio: null, remaining: null })
    expect(macroTargets(null).kcal).toBeNull()
  })

  it('classifies calories with the same ±10% tolerance as the weekly review', () => {
    expect(kcalStatus(2000, 2200)).toBe('en-rango') // -9.09%
    expect(kcalStatus(1900, 2200)).toBe('bajo')
    expect(kcalStatus(2420, 2200)).toBe('en-rango')
    expect(kcalStatus(2500, 2200)).toBe('excedido')
    expect(kcalStatus(100, null)).toBe('sin-objetivo')
    expect(kcalStatus(null, 2200)).toBe('sin-datos')
  })

  it('suggests a slot from the hour', () => {
    expect([8, 13, 17, 21, 23].map(suggestSlot)).toEqual(['desayuno', 'almuerzo', 'merienda', 'cena', 'snack'])
  })
})

describe('plan items', () => {
  it('applies all-day items plus the day items, ordered by slot', () => {
    const items = [planItem(2, 'cena', 'Pollo'), planItem(null, 'desayuno', 'Avena'), planItem(3, 'almuerzo', 'Otro día'), planItem(2, 'almuerzo', 'Arroz')]
    expect(planItemsForDay(items, 2).map((item) => item.description)).toEqual(['Avena', 'Arroz', 'Pollo'])
  })

  it('groups entries by slot, null slot last', () => {
    const groups = groupBySlot([{ meal_slot: null }, { meal_slot: 'cena' as MealSlot }, { meal_slot: 'desayuno' as MealSlot }])
    expect(groups.map((group) => group.slot)).toEqual(['desayuno', 'cena', null])
  })

  it('validates plan item drafts and maps "all days" to null', () => {
    const filled = { ...emptyMealItemDraft('cena', ''), description: ' Milanesa ', kcal: '650', protein_g: '40,5' }
    expect(draftsToMealItems([emptyMealItemDraft(), filled])).toEqual({
      ok: true,
      value: [{ day_of_week: null, meal_slot: 'cena', description: 'Milanesa', kcal: 650, protein_g: 40.5, carbs_g: null, fat_g: null }],
    })
    expect(draftsToMealItems([{ ...emptyMealItemDraft('cena', '4'), description: 'X' }])).toMatchObject({ ok: true, value: [{ day_of_week: 4 }] })
    expect(draftsToMealItems([{ ...emptyMealItemDraft(), kcal: '300' }]).ok).toBe(false)
    expect(draftsToMealItems([{ ...emptyMealItemDraft(), description: 'X', kcal: '3.5' }]).ok).toBe(false)
  })

  it('requires integer targets because the columns are int', () => {
    expect(draftToTargets({ kcal: '2200', protein_g: '150', carbs_g: '', fat_g: '70' })).toEqual({
      ok: true, value: { kcal: 2200, protein_g: 150, carbs_g: null, fat_g: 70 },
    })
    expect(draftToTargets({ kcal: '2200', protein_g: '150,5', carbs_g: '', fat_g: '' }).ok).toBe(false)
  })

  it('copies items keeping day and slot order', () => {
    const copy = mealItemsToInputs([planItem(2, 'cena', 'b'), planItem(null, 'cena', 'a'), planItem(2, 'desayuno', 'c')])
    expect(copy.map((item) => item.description)).toEqual(['a', 'c', 'b'])
  })
})

describe('mealWeekCompliance', () => {
  const weekStart = '2026-12-07'
  const plan = { target_kcal: 2000 }

  it('counts days within ±10% of the target, using Buenos Aires days', () => {
    const logs = [
      log('2026-12-07T13:00:00Z', 1000), log('2026-12-07T22:00:00Z', 1000), // lun: 2000 → en rango
      log('2026-12-08T13:00:00Z', 1200), // mar: bajo
      log('2026-12-09T13:00:00Z', 2100), log('2026-12-09T20:00:00Z', null), // mié: incompleto → no medible
      log('2026-12-11T02:30:00Z', 2000), // 23:30 ART del jueves 10 → en rango
    ]
    const result = mealWeekCompliance(weekStart, plan, logs, '2026-12-11')
    expect(result.days.map((day) => day.status)).toEqual(['en-rango', 'bajo', 'sin-datos', 'en-rango', 'sin-datos', 'sin-datos', 'sin-datos'])
    expect(result.daysWithinTarget).toBe(2)
    expect(result.loggedDays).toBe(4)
    expect(result.measuredDays).toBe(3)
    expect(result.consideredDays).toBe(5)
    expect(result.adherence).toBeCloseTo(2 / 5)
    expect(result.days[4]).toMatchObject({ isToday: true, isFuture: false })
    expect(result.days[5].isFuture).toBe(true)
  })

  it('divides by 7 once the week is over (same as the weekly job)', () => {
    const logs = [log('2026-12-07T13:00:00Z', 2000), log('2026-12-08T13:00:00Z', 2000)]
    expect(mealWeekCompliance(weekStart, plan, logs, '2026-12-20').adherence).toBeCloseTo(2 / 7)
  })

  it('has no adherence without a calorie target and reports averages of logged days', () => {
    const logs = [log('2026-12-07T13:00:00Z', 1800, 100), log('2026-12-08T13:00:00Z', 2200, 120)]
    const result = mealWeekCompliance(weekStart, { target_kcal: null }, logs, '2026-12-09')
    expect(result.adherence).toBeNull()
    expect(result.averages).toEqual({ kcal: 2000, protein_g: 110, carbs_g: 0, fat_g: 0 })
    expect(mealWeekCompliance(weekStart, null, [], '2026-12-09').averages).toBeNull()
  })

  it('returns zero considered days for a future week', () => {
    expect(mealWeekCompliance('2026-12-14', plan, [], '2026-12-09')).toMatchObject({ consideredDays: 0, adherence: null })
  })
})

describe('photos', () => {
  it('scales the longest side down to 1280 and never enlarges', () => {
    expect(fitWithin(4000, 3000)).toEqual({ width: 1280, height: 960 })
    expect(fitWithin(3000, 4000)).toEqual({ width: 960, height: 1280 })
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 })
    expect(fitWithin(10000, 1)).toEqual({ width: 1280, height: 1 })
  })

  it('builds the bucket path {user_id}/{uuid}.jpg', () => {
    expect(photoPath('user-1', 'abc')).toBe('user-1/abc.jpg')
  })
})

describe('draftToMealLog', () => {
  const base = { slot: 'almuerzo' as MealSlot, description: ' Ensalada ', eatenAt: '2026-12-06T13:30', kcal: '450', protein_g: '', carbs_g: '', fat_g: '', notes: '' }
  it('builds the insert payload with Buenos Aires time', () => {
    expect(draftToMealLog(base)).toEqual({
      ok: true,
      value: { eaten_at: '2026-12-06T16:30:00.000Z', meal_slot: 'almuerzo', description: 'Ensalada', kcal: 450, protein_g: null, carbs_g: null, fat_g: null, notes: null },
    })
  })
  it('rejects missing description, bad date and bad numbers', () => {
    expect(draftToMealLog({ ...base, description: ' ' }).ok).toBe(false)
    expect(draftToMealLog({ ...base, eatenAt: '' }).ok).toBe(false)
    expect(draftToMealLog({ ...base, kcal: '4,5' }).ok).toBe(false)
  })
})
