import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { UiTool } from '../lib/assistantChat'
import { AgentActivity, toSteps } from './AgentActivity'

const tool = (id: string, name: string, summary: string, status: UiTool['status'] = 'done'): UiTool => ({ id, name, summary, status })

describe('AgentActivity', () => {
  it('names each step, merges repeated ones and maps old generic summaries', () => {
    const steps = toSteps([
      tool('1', 'list_meals', 'Revisé tus comidas · del 1 al 7 dic'),
      tool('2', 'list_meals', 'Revisé tus comidas · del 1 al 7 dic'),
      tool('3', 'list_goals', 'Consulté los datos de Tracker.'),
    ])
    expect(steps.map(({ title, detail, count }) => ({ title, detail, count }))).toEqual([
      { title: 'Revisé tus comidas', detail: 'del 1 al 7 dic', count: 2 },
      { title: 'Revisé tus objetivos', detail: undefined, count: 1 },
    ])
  })

  it('folds when done and opens on click', async () => {
    const tools = [tool('1', 'get_overview', 'Revisé tu resumen general'), tool('2', 'list_meals', 'Revisé tus comidas · el 8 dic')]
    render(<AgentActivity tools={tools} streaming={false} elapsed={2400} />)
    const header = screen.getByRole('button', { name: /Revisé tus datos de Tracker/ })
    expect(header).toHaveAttribute('aria-expanded', 'false')
    expect(header).toHaveTextContent('2 pasos · 2,4 s')
    await userEvent.click(header)
    expect(header).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('el 8 dic')).toBeInTheDocument()
  })

  it('shows the running step as the headline', () => {
    render(<AgentActivity tools={[tool('1', 'list_workouts', 'Buscando tus entrenamientos · del 1 al 7 dic', 'start')]} streaming />)
    expect(screen.getByRole('button', { name: /Buscando tus entrenamientos…/ })).toHaveAttribute('aria-expanded', 'true')
  })
})
