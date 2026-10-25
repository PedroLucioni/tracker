import { useState } from 'react'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ConfirmDialog, Field, SegmentedControl } from './ui'

function DialogHarness() {
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)
  return <><button onClick={() => setOpen(true)}>Archivar</button><a href="#outside">Fuera</a><ConfirmDialog open={open} pending={pending} title="Confirmar" description="Descripción" confirmLabel="Aceptar" onConfirm={() => setPending(true)} onClose={() => setOpen(false)} /></>
}

describe('UI accessibility contracts', () => {
  it('uses group semantics instead of nesting a radiogroup inside a label', () => {
    render(<Field label="Frecuencia"><SegmentedControl value="daily" label="Frecuencia" onChange={vi.fn()} options={[{ value: 'daily', label: 'Diario' }, { value: 'weekly', label: 'Semanal' }]} /></Field>)
    const group = screen.getByRole('radiogroup', { name: 'Frecuencia' })
    expect(group.closest('label')).toBeNull()
    expect(group.closest('fieldset')).not.toBeNull()
  })

  it('traps focus inside the modal and restores it to the trigger', async () => {
    const user = userEvent.setup()
    render(<DialogHarness />)
    const trigger = screen.getByRole('button', { name: 'Archivar' })
    await user.click(trigger)
    const cancel = screen.getByRole('button', { name: 'Cancelar' })
    expect(cancel).toHaveFocus()
    await user.tab({ shift: true })
    expect(screen.getByRole('button', { name: 'Cerrar' })).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(trigger).toHaveFocus()
  })

  it('keeps focus inside the modal while the destructive action is pending', async () => {
    const user = userEvent.setup()
    const view = render(<DialogHarness />)
    const local = within(view.container)
    await user.click(local.getByRole('button', { name: 'Archivar' }))
    await user.click(local.getByRole('button', { name: 'Aceptar' }))
    const dialog = local.getByRole('alertdialog')
    expect(dialog).toHaveFocus()
    await user.tab()
    expect(dialog).toHaveFocus()
  })
})
