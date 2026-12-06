import { ImageOff, Trash2 } from 'lucide-react'
import { IconButton } from './ui'
import { formatNumber } from '../lib/forms'
import { SLOT_LABELS } from '../lib/meals'
import type { MealLog } from '../lib/types'
import { toDateTimeInput } from '../lib/week'
import './sections.css'

function timeOf(iso: string) {
  return toDateTimeInput(iso).slice(11)
}

export function MealLogCard({ log, photoUrl, photoFailed, onDelete }: { log: MealLog; photoUrl?: string; photoFailed?: boolean; onDelete?: (log: MealLog) => void }) {
  const macros = [
    log.kcal !== null ? `${formatNumber(log.kcal, 0)} kcal` : null,
    log.protein_g !== null ? `${formatNumber(log.protein_g)} g prot.` : null,
    log.carbs_g !== null ? `${formatNumber(log.carbs_g)} g carbos` : null,
    log.fat_g !== null ? `${formatNumber(log.fat_g)} g grasas` : null,
  ].filter(Boolean)
  return (
    <article className="mealLog" aria-label={`${log.description}, ${timeOf(log.eaten_at)}`}>
      {log.photo_path ? (
        <div className="mealLog__photo">{photoUrl ? <img src={photoUrl} alt={`Foto de ${log.description}`} loading="lazy" /> : photoFailed ? <ImageOff size={20} aria-label="No se pudo cargar la foto" /> : <span className="srOnly">Cargando foto…</span>}</div>
      ) : null}
      <div className="mealLog__body" style={log.photo_path ? undefined : { gridColumn: '1 / 3' }}>
        <h4>{log.description}</h4>
        <div className="mealLog__meta">
          <span>{timeOf(log.eaten_at)}</span>
          {log.meal_slot ? <span>· {SLOT_LABELS[log.meal_slot]}</span> : null}
          <span className={`badge badge--${log.source}`}>{log.source === 'agent' ? 'Agente' : 'App'}</span>
        </div>
        {macros.length ? <div className="mealLog__macros">{macros.map((text) => <span key={text}>{text}</span>)}</div> : <div className="mealLog__macros"><span>Sin macros cargados</span></div>}
        {log.notes ? <div className="mealLog__macros"><span>{log.notes}</span></div> : null}
      </div>
      {onDelete ? <IconButton label={`Borrar ${log.description}`} onClick={() => onDelete(log)}><Trash2 size={18} /></IconButton> : <span />}
    </article>
  )
}
