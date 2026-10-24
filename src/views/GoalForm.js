import { createGoal } from '../lib/goals.js'
import { icon } from '../ui/icons.js'

export function renderGoalForm(root, { onSaved, onCancel }) {
  root.innerHTML = `
    <div class="screen">
      <button id="back" class="link">${icon('chevronLeft', { size: 16 })}volver</button>
      <h1>Nuevo objetivo</h1>
      <form id="goal-form" class="stack">
        <label>
          Título
          <input type="text" id="title" placeholder="Ej: Entrenar" required />
        </label>

        <label>
          Período
          <select id="period">
            <option value="daily">Diario</option>
            <option value="weekly">Semanal</option>
            <option value="monthly">Mensual</option>
          </select>
        </label>

        <label>
          Cómo se cumple
          <select id="mode">
            <option value="boolean">Una vez (cumplido / no cumplido)</option>
            <option value="counter">Varias veces (contador con meta)</option>
          </select>
        </label>

        <label id="target-row" hidden>
          Meta de repeticiones
          <input type="number" id="targetCount" min="1" step="1" value="2" />
        </label>

        <button type="submit">Crear objetivo</button>
        <p id="form-error" class="error"></p>
      </form>
    </div>
  `

  const form = root.querySelector('#goal-form')
  const modeSelect = root.querySelector('#mode')
  const targetRow = root.querySelector('#target-row')
  const errorEl = root.querySelector('#form-error')

  modeSelect.addEventListener('change', () => {
    targetRow.hidden = modeSelect.value !== 'counter'
  })

  root.querySelector('#back').addEventListener('click', onCancel)

  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    errorEl.textContent = ''
    try {
      await createGoal({
        title: form.title.value.trim(),
        period: form.period.value,
        mode: form.mode.value,
        targetCount: Number(form.targetCount.value) || 1,
      })
      onSaved()
    } catch (err) {
      errorEl.textContent = err.message
    }
  })
}
