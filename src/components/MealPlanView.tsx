import { formatNumber } from '../lib/forms'
import { macroTargets, MACRO_META, SLOT_LABELS, planItemsForDay } from '../lib/meals'
import type { MealPlan, MealPlanItem } from '../lib/types'
import { DAYS, DAY_NAMES } from '../lib/week'
import { CreatorBadge } from './TrainingPlanView'
import './sections.css'

function describe(item: MealPlanItem) {
  const parts = [
    item.kcal !== null ? `${formatNumber(item.kcal, 0)} kcal` : null,
    item.protein_g !== null ? `P ${formatNumber(item.protein_g)} g` : null,
    item.carbs_g !== null ? `C ${formatNumber(item.carbs_g)} g` : null,
    item.fat_g !== null ? `G ${formatNumber(item.fat_g)} g` : null,
  ].filter(Boolean)
  return parts.join(' · ')
}

function Items({ items }: { items: MealPlanItem[] }) {
  return (
    <ul className="itemList">
      {items.map((item) => (
        <li key={item.id}>
          <span className="itemList__slot">{SLOT_LABELS[item.meal_slot]}</span>
          <strong>{item.description}</strong>
          {describe(item) ? <span>{describe(item)}</span> : null}
        </li>
      ))}
    </ul>
  )
}

/** Plan semanal de comidas: objetivos diarios, ítems de todos los días y de cada día. */
export function MealPlanView({ plan, items }: { plan: MealPlan; items: MealPlanItem[] }) {
  const targets = macroTargets(plan)
  const allDays = planItemsForDay(items.filter((item) => item.day_of_week === null), 1)
  return (
    <div>
      <div className="planHeader">
        <div>
          <h3>{plan.title}</h3>
          <div className="planHeader__meta"><CreatorBadge creator={plan.created_by} /><span>{items.length} {items.length === 1 ? 'comida planificada' : 'comidas planificadas'}</span></div>
        </div>
      </div>
      {plan.notes ? <p className="planNotes">{plan.notes}</p> : null}
      <div className="statGrid" aria-label="Objetivos diarios">
        {MACRO_META.map(({ key, label, unit }) => <article key={key}><span>{label}</span><strong>{targets[key] === null ? '—' : formatNumber(targets[key] as number, 0)}</strong><small>{targets[key] === null ? 'sin objetivo' : `${unit} por día`}</small></article>)}
      </div>
      {items.length === 0 ? <p className="dayCard__empty">El plan todavía no tiene comidas cargadas.</p> : (
        <div className="dayGrid">
          {allDays.length ? <section className="dayCard" aria-label="Todos los días"><div className="dayCard__head"><h3>Todos los días</h3></div><Items items={allDays} /></section> : null}
          {DAYS.map((day) => {
            const own = planItemsForDay(items.filter((item) => item.day_of_week === day), day)
            if (!own.length) return null
            return <section key={day} className="dayCard" aria-label={DAY_NAMES[day - 1]}><div className="dayCard__head"><h3>{DAY_NAMES[day - 1]}</h3></div><Items items={own} /></section>
          })}
        </div>
      )}
    </div>
  )
}
