import { Trash2 } from 'lucide-react'
import { IconButton } from './ui'
import { formatNumber } from '../lib/forms'
import { groupSessionSets, sessionVolume, type WorkoutSessionWithSets } from '../lib/training'
import type { WorkoutSet } from '../lib/types'
import { DAY_NAMES, dayOfWeek, formatDayMonth } from '../lib/week'
import './sections.css'

function describeSet(set: WorkoutSet) {
  const parts: string[] = []
  if (set.reps !== null) parts.push(`${set.reps} reps`)
  if (set.weight_kg !== null) parts.push(`${formatNumber(set.weight_kg)} kg`)
  if (set.rpe !== null) parts.push(`RPE ${formatNumber(set.rpe)}`)
  return parts
}

export function TrainingSessionCard({ session, onDelete }: { session: WorkoutSessionWithSets; onDelete?: (session: WorkoutSessionWithSets) => void }) {
  const groups = groupSessionSets(session.workout_sets)
  const volume = sessionVolume(session)
  const label = `${DAY_NAMES[dayOfWeek(session.performed_on) - 1]} ${formatDayMonth(session.performed_on)}`
  return (
    <article className="sessionCard" aria-label={`Sesión del ${label}`}>
      <div className="sessionCard__head">
        <div>
          <h3>{label}</h3>
          <p>{session.workout_sets.length} {session.workout_sets.length === 1 ? 'serie' : 'series'}{volume > 0 ? ` · ${formatNumber(volume, 0)} kg de volumen` : ''}</p>
          <div className="sessionCard__tags">
            {session.source === 'agent' ? <span className="badge badge--agent">Agente</span> : <span className="badge badge--app">App</span>}
            {session.day_of_week ? <span className="badge">Día del plan: {DAY_NAMES[session.day_of_week - 1]}</span> : null}
          </div>
        </div>
        {onDelete ? <IconButton label={`Borrar la sesión del ${label}`} onClick={() => onDelete(session)}><Trash2 size={18} /></IconButton> : null}
      </div>
      {groups.length ? (
        <div className="setTable">
          {groups.map((group) => (
            <div key={group.exercise.toLowerCase()} className="setTable__row">
              <strong>{group.exercise}</strong>
              {group.sets.map((set) => <span key={set.id}>{describeSet(set).join(' · ') || `Serie ${set.set_number}`}</span>)}
            </div>
          ))}
        </div>
      ) : <p className="sessionNote">Sin series cargadas.</p>}
      {session.notes ? <p className="sessionNote">{session.notes}</p> : null}
    </article>
  )
}
