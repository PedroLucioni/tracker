import { ClipboardCheck } from 'lucide-react'
import { formatPercent } from '../lib/forms'
import { describeReviewSummary, type LatestReviews } from '../lib/reviews'
import type { WeeklyReview, WeeklyReviewKind } from '../lib/types'
import { formatWeekRange } from '../lib/week'
import './sections.css'

/** Última revisión semanal (resumen automático + notas del agente). Compartida por Entrenamiento y Comidas. */
export function WeeklyReviewPanel({ kind, reviews }: { kind: WeeklyReviewKind; reviews: LatestReviews | null }) {
  const noun = kind === 'training' ? 'entrenamiento' : 'comidas'
  if (!reviews || (!reviews.auto && !reviews.agent)) {
    return (
      <section className="reviewCard" aria-label={`Revisión semanal de ${noun}`}>
        <div className="reviewCard__head"><div><h3>Última revisión semanal</h3><p>Todavía no hay una revisión de {noun}. Se genera los domingos a la noche.</p></div></div>
      </section>
    )
  }
  const source: WeeklyReview = reviews.auto ?? (reviews.agent as WeeklyReview)
  const stats = describeReviewSummary(kind, source.summary)
  const adherence = source.adherence ?? reviews.agent?.adherence ?? null
  const notes = reviews.agent?.agent_notes ?? reviews.auto?.agent_notes ?? null
  return (
    <section className="reviewCard" aria-label={`Revisión semanal de ${noun}`}>
      <div className="reviewCard__head">
        <div>
          <h3><ClipboardCheck size={16} aria-hidden="true" style={{ verticalAlign: '-2px', marginRight: 7, color: 'var(--accent)' }} />Última revisión semanal</h3>
          <p>Semana del {formatWeekRange(reviews.weekStart)}</p>
        </div>
        <div className="sectionHead__actions">
          {adherence !== null ? <span className="badge badge--done">Cumplimiento {formatPercent(adherence)}</span> : null}
          {reviews.auto ? <span className="badge badge--auto">Auto</span> : null}
          {reviews.agent ? <span className="badge badge--agent">Agente</span> : null}
        </div>
      </div>
      {stats.length ? <dl className="reviewCard__stats">{stats.map((stat) => <div key={stat.label}><dt>{stat.label}</dt><dd>{stat.value}</dd></div>)}</dl> : null}
      {notes ? <p className="reviewCard__notes"><strong>Notas del agente</strong>{notes}</p> : null}
    </section>
  )
}

export function TrainingReviewCard({ reviews }: { reviews: LatestReviews | null }) {
  return <WeeklyReviewPanel kind="training" reviews={reviews} />
}
