// Markup de una fila de objetivo (check / +1 -1 / barra de progreso).
// Compartido por Dashboard.js (período actual) e History.js (período pasado).
import { icon } from '../ui/icons.js'

export function progressBar({ count, target, done }) {
  const pct = Math.min(100, Math.round((count / target) * 100))
  return `
    <div class="progress-bar">
      <div class="progress-fill ${done ? 'done' : ''}" style="width:${pct}%"></div>
    </div>
  `
}

export function goalRow(goal, progress) {
  const actionHtml =
    goal.mode === 'boolean'
      ? `<button class="check ${progress.done ? 'done' : ''}" data-action="toggle" data-goal="${goal.id}" aria-pressed="${progress.done}" aria-label="${progress.done ? 'Marcar como no cumplido' : 'Marcar como cumplido'}">
           ${progress.done ? icon('check', { size: 18 }) : ''}
         </button>`
      : `<div class="counter-actions">
           <button class="counter-btn" data-action="decrement" data-goal="${goal.id}" aria-label="Restar uno" ${progress.count <= 0 ? 'disabled' : ''}>
             −1
           </button>
           <button class="counter-btn counter-btn--increment" data-action="increment" data-goal="${goal.id}" aria-label="Sumar uno" ${progress.done ? 'disabled' : ''}>
             +1
           </button>
         </div>`

  return `
    <li class="goal-row" data-row="${goal.id}">
      <div class="goal-info">
        <a class="goal-title" href="#/goal/${goal.id}">${goal.title}</a>
        ${progressBar(progress)}
        <span class="muted small">${progress.count} / ${progress.target}</span>
      </div>
      ${actionHtml}
    </li>
  `
}
