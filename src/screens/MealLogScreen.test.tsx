import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MealLogScreen } from './MealLogScreen'

const mocks = vi.hoisted(() => ({ compressImage: vi.fn(), createMealLog: vi.fn() }))
vi.mock('../lib/meals', async (original) => ({ ...(await original<typeof import('../lib/meals')>()), ...mocks }))

describe('MealLogScreen', () => {
  beforeEach(() => {
    window.location.hash = '#/meals/log'
    mocks.createMealLog.mockResolvedValue('m1')
    URL.createObjectURL = vi.fn(() => 'blob:preview')
    URL.revokeObjectURL = vi.fn()
  })
  afterEach(() => { cleanup(); vi.clearAllMocks() })

  it('requires a description', async () => {
    const user = userEvent.setup()
    render(<MealLogScreen />)
    await user.click(screen.getByRole('button', { name: /Guardar comida/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Contá qué comiste')
    expect(mocks.createMealLog).not.toHaveBeenCalled()
  })

  it('exposes a camera input (image/*, capture=environment) and a gallery input', () => {
    render(<MealLogScreen />)
    const camera = document.getElementById('meal-photo-camera') as HTMLInputElement
    expect(camera).toHaveAttribute('accept', 'image/*')
    expect(camera).toHaveAttribute('capture', 'environment')
    expect(document.getElementById('meal-photo-gallery')).not.toHaveAttribute('capture')
  })

  it('compresses the picked photo, previews it and saves the meal with it', async () => {
    const compressed = new Blob(['jpg'], { type: 'image/jpeg' })
    mocks.compressImage.mockResolvedValue(compressed)
    const user = userEvent.setup()
    render(<MealLogScreen />)
    await user.type(screen.getByLabelText('¿Qué comiste?'), 'Pasta con tuco')
    await user.type(screen.getByLabelText('Calorías (kcal)'), '650')
    const original = new File(['raw'], 'foto.png', { type: 'image/png' })
    await user.upload(document.getElementById('meal-photo-camera') as HTMLInputElement, original)
    expect(await screen.findByRole('img', { name: /Vista previa/ })).toHaveAttribute('src', 'blob:preview')
    expect(mocks.compressImage).toHaveBeenCalledWith(original)

    await user.click(screen.getByRole('button', { name: /Guardar comida/ }))
    await waitFor(() => expect(mocks.createMealLog).toHaveBeenCalledTimes(1))
    const [input, photo] = mocks.createMealLog.mock.calls[0]
    expect(input).toMatchObject({ description: 'Pasta con tuco', kcal: 650, protein_g: null, notes: null })
    expect(['desayuno', 'almuerzo', 'merienda', 'cena', 'snack']).toContain(input.meal_slot)
    expect(photo).toBe(compressed)
    expect(window.location.hash).toMatch(/^#\/meals/)
  })

  it('reports a photo that cannot be processed and still allows saving without it', async () => {
    mocks.compressImage.mockRejectedValue(new Error('No pudimos leer esa imagen.'))
    const user = userEvent.setup()
    render(<MealLogScreen />)
    await user.upload(document.getElementById('meal-photo-gallery') as HTMLInputElement, new File(['x'], 'x.png', { type: 'image/png' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos leer esa imagen')
    await user.type(screen.getByLabelText('¿Qué comiste?'), 'Ensalada')
    await user.click(screen.getByRole('button', { name: /Guardar comida/ }))
    await waitFor(() => expect(mocks.createMealLog).toHaveBeenCalled())
    expect(mocks.createMealLog.mock.calls[0][1]).toBeNull()
  })

  it('keeps the form and shows the error when saving fails', async () => {
    mocks.createMealLog.mockRejectedValue({ message: 'storage: payload too large' })
    const user = userEvent.setup()
    render(<MealLogScreen />)
    await user.type(screen.getByLabelText('¿Qué comiste?'), 'Sopa')
    await user.click(screen.getByRole('button', { name: /Guardar comida/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('payload too large')
    expect(window.location.hash).toBe('#/meals/log')
    expect(screen.getByLabelText('¿Qué comiste?')).toHaveValue('Sopa')
  })
})
