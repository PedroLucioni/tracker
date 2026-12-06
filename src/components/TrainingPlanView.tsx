import { Check } from 'lucide-react'
import type { PlanCreator, TrainingPlan, TrainingPlanItem } from '../lib/types'
import { creatorLabel, groupItemsByDay, type TrainingDayStatus } from '../lib/training'
import { DAY_NAMES, formatDayMonth } from '../lib/week'
import './sections.css'

/** Quién creó el plan: vos, el agente de ChatGPT o la revisión automática. */
export function CreatorBadge({ creator }: { creator: PlanCreator }) {
  return <span className={`badge badge--${creator}`} title={creator === 'user' ? 'Creado por vos' : creator === 'agent' ? 'Creado por el agente' : 'Creado automáticamente'}>{creatorLabel(creator)}</span>
}

function describeItem(item: TrainingPlanItem) {
  const parts: string[] = []
  if (item.sets !== null && item.reps) parts.push(`${item.sets} × ${item.reps}`)
  else if (item.sets !== null) parts.push(`${item.sets} series`)
  else if (item.reps) parts.push(`${item.reps} reps`)
  if (item.target_weight_kg !== null) parts.push(`${String(item.target_weight_kg).replace('.', ',')} kg`)
  return parts.join(' · ')
}

export function TrainingPlanView({ plan, items, days }: { plan: TrainingPlan; items: TrainingPlanItem[]; days: TrainingDayStatus[] }) {
  const grouped = groupItemsByDay(items)
  return (
    <div>
      <div className="planHeader">
        <div>
          <h3>{plan.title}</h3>
          <div className="planHeader__meta"><CreatorBadge creator={plan.created_by} /><span>{items.length} {items.length === 1 ? 'ejercicio' : 'ejercicios'}</span></div>
        </div>
      </div>
      {plan.notes ? <p className="planNotes">{plan.notes}</p> : null}
      <div className="dayGrid">
        {days.map((status) => {
          const dayItems = grouped[status.day]
          const rest = dayItems.length === 0
          return (
            <section key={status.day} className={`dayCard ${status.isToday ? 'is-today' : ''} ${status.trained ? 'is-trained' : ''} ${rest ? 'is-rest' : ''}`} aria-label={`${DAY_NAMES[status.day - 1]} ${formatDayMonth(status.date)}`}>
              <div className="dayCard__head">
                <h3>{DAY_NAMES[status.day - 1]}<small>{formatDayMonth(status.date)}</small></h3>
                <span>
                  {status.trained ? <span className="badge badge--done"><Check size={12} aria-hidden="true" />Entrenado</span> : status.isToday ? <span className="badge">Hoy</span> : !rest && status.isPast ? <span className="badge badge--warn">Pendiente</span> : null}
                </span>
              </div>
              {rest ? <p className="dayCard__empty">Descanso</p> : (
                <ul className="itemList">
                  {dayItems.map((item) => (
                    <li key={item.id}>
                      <strong>{item.exercise}</strong>
                      {describeItem(item) ? <span>{describeItem(item)}</span> : null}
                      {item.notes ? <em>{item.notes}</em> : null}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )
        })}
      </div>
    </div>
  )
}
