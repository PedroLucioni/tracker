import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TrainingPlanEditor } from './TrainingPlanEditor'
import { MealPlanEditor } from './MealPlanEditor'

const mocks = vi.hoisted(() => ({ saveTrainingPlan: vi.fn(), saveMealPlan: vi.fn() }))
vi.mock('../lib/training', async (original) => ({ ...(await original<typeof import('../lib/training')>()), saveTrainingPlan: mocks.saveTrainingPlan }))
vi.mock('../lib/meals', async (original) => ({ ...(await original<typeof import('../lib/meals')>()), saveMealPlan: mocks.saveMealPlan }))

describe('TrainingPlanEditor', () => {
  beforeEach(() => { window.location.hash = '#/training/plan/2026-12-07'; mocks.saveTrainingPlan.mockResolvedValue('p') })
  afterEach(() => { cleanup(); vi.clearAllMocks() })

  it('adds exercises per day and saves them for the week', async () => {
    const user = userEvent.setup()
    render(<TrainingPlanEditor weekStart="2026-12-07" planId={null} seed={{ title: 'Semana', notes: '', items: [] }} />)
    const monday = screen.getByRole('region', { name: 'Lunes' })
    await user.click(within(monday).getByRole('button', { name: /Ejercicio/ }))
    await user.type(within(monday).getByLabelText('Ejercicio'), 'Sentadilla')
    await user.type(within(monday).getByLabelText('Series'), '4')
    await user.type(within(monday).getByLabelText('Repeticiones (ej. 8-10)'), '6-8')
    await user.type(within(monday).getByLabelText('Peso objetivo en kilos'), '82,5')
    await user.click(screen.getByRole('button', { name: /Guardar plan/ }))

    await waitFor(() => expect(mocks.saveTrainingPlan).toHaveBeenCalledTimes(1))
    expect(mocks.saveTrainingPlan).toHaveBeenCalledWith({
      weekStart: '2026-12-07', planId: null, title: 'Semana', notes: null,
      items: [{ day_of_week: 1, exercise: 'Sentadilla', sets: 4, reps: '6-8', target_weight_kg: 82.5, notes: null }],
    })
    expect(window.location.hash).toBe('#/training/week/2026-12-07')
  })

  it('validates before saving and shows server errors', async () => {
    const user = userEvent.setup()
    render(<TrainingPlanEditor weekStart="2026-12-07" planId="p1" seed={{ title: 'Semana', notes: '', items: [] }} />)
    const tuesday = screen.getByRole('region', { name: 'Martes' })
    await user.click(within(tuesday).getByRole('button', { name: /Ejercicio/ }))
    await user.type(within(tuesday).getByLabelText('Series'), '3')
    await user.click(screen.getByRole('button', { name: /Guardar plan/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Falta el nombre de un ejercicio')
    expect(mocks.saveTrainingPlan).not.toHaveBeenCalled()

    await user.type(within(tuesday).getByLabelText('Ejercicio'), 'Remo')
    mocks.saveTrainingPlan.mockRejectedValueOnce({ message: 'RLS' })
    await user.click(screen.getByRole('button', { name: /Guardar plan/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('RLS')
    expect(window.location.hash).toBe('#/training/plan/2026-12-07')
  })

  it('removes an exercise row and offers copy only for new plans', async () => {
    const user = userEvent.setup()
    const onCopy = vi.fn()
    render(<TrainingPlanEditor weekStart="2026-12-07" planId={null} onCopyPrevious={onCopy} seed={{ title: 'S', notes: '', items: [{ key: 'k', day_of_week: 2, exercise: 'Dominadas', sets: '3', reps: '', weight: '', notes: '' }] }} />)
    await user.click(screen.getByRole('button', { name: /Copiar de la semana anterior/ }))
    expect(onCopy).toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Quitar Dominadas de Martes' }))
    expect(screen.queryByDisplayValue('Dominadas')).not.toBeInTheDocument()
  })
})

describe('MealPlanEditor', () => {
  beforeEach(() => { window.location.hash = '#/meals/plan/2026-12-07'; mocks.saveMealPlan.mockResolvedValue('p') })
  afterEach(() => { cleanup(); vi.clearAllMocks() })
  const seed = { title: 'Plan', notes: '', targets: { kcal: '', protein_g: '', carbs_g: '', fat_g: '' }, items: [] }

  it('saves targets and items by slot', async () => {
    const user = userEvent.setup()
    render(<MealPlanEditor weekStart="2026-12-07" planId={null} seed={seed} />)
    await user.type(screen.getByLabelText('Calorías (kcal)'), '2200')
    await user.type(screen.getByLabelText('Proteína (g)'), '150')
    await user.click(screen.getByRole('button', { name: /^Comida$/ }))
    const row = screen.getByRole('group', { name: 'Comida 1' })
    await user.selectOptions(within(row).getByLabelText('Franja'), 'cena')
    await user.selectOptions(within(row).getByLabelText('Día'), '3')
    await user.type(within(row).getByLabelText('Descripción'), 'Pollo con arroz')
    await user.type(within(row).getByLabelText('Calorías'), '650')
    await user.click(screen.getByRole('button', { name: /Guardar plan/ }))
    await waitFor(() => expect(mocks.saveMealPlan).toHaveBeenCalledTimes(1))
    expect(mocks.saveMealPlan).toHaveBeenCalledWith({
      weekStart: '2026-12-07', planId: null, title: 'Plan', notes: null,
      targets: { kcal: 2200, protein_g: 150, carbs_g: null, fat_g: null },
      items: [{ day_of_week: 3, meal_slot: 'cena', description: 'Pollo con arroz', kcal: 650, protein_g: null, carbs_g: null, fat_g: null }],
    })
    expect(window.location.hash).toBe('#/meals/day/2026-12-07')
  })

  it('rejects decimal targets (int columns)', async () => {
    const user = userEvent.setup()
    render(<MealPlanEditor weekStart="2026-12-07" planId="p1" seed={seed} />)
    await user.type(screen.getByLabelText('Proteína (g)'), '150,5')
    await user.click(screen.getByRole('button', { name: /Guardar plan/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('objetivos diarios')
    expect(mocks.saveMealPlan).not.toHaveBeenCalled()
  })
})
