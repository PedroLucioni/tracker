import { supabase } from '../supabaseClient'
import type { WeeklyReview, WeeklyReviewKind } from './types'

export interface ReviewStat {
  label: string
  value: string
}

export interface LatestReviews {
  weekStart: string
  auto: WeeklyReview | null
  agent: WeeklyReview | null
}

const RULE_LABELS: Record<string, string> = {
  increase_weight: 'Subir el peso objetivo un 2,5 %',
  reduce_sets: 'Bajar una serie por ejercicio',
  copy: 'Repetir la semana tal cual',
  existing_next_plan: 'Ya había un plan para la semana siguiente',
  no_source_plan: 'No había plan para copiar',
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/**
 * Elige la semana más reciente y, dentro de ella, la revisión automática y la
 * del agente (si existen). `rows` puede venir en cualquier orden.
 */
export function pickLatestReviews(rows: WeeklyReview[]): LatestReviews | null {
  if (!rows.length) return null
  const weekStart = rows.reduce((latest, row) => (row.week_start > latest ? row.week_start : latest), rows[0].week_start)
  const ofWeek = rows.filter((row) => row.week_start === weekStart)
  return {
    weekStart,
    auto: ofWeek.find((row) => row.reviewed_by === 'auto') ?? null,
    agent: ofWeek.find((row) => row.reviewed_by === 'agent') ?? null,
  }
}

/**
 * Traduce el `summary` jsonb a datos legibles. Solo lee claves conocidas y
 * con el tipo esperado: el agente puede escribir cualquier cosa ahí.
 */
export function describeReviewSummary(kind: WeeklyReviewKind, summary: Record<string, unknown> | null): ReviewStat[] {
  const data = summary ?? {}
  const stats: ReviewStat[] = []
  const push = (label: string, value: number | null, suffix = '') => {
    if (value !== null) stats.push({ label, value: `${value}${suffix}` })
  }
  if (kind === 'training') {
    const planned = asNumber(data.planned_days)
    const completed = asNumber(data.completed_days)
    if (planned !== null && completed !== null) stats.push({ label: 'Días entrenados', value: `${completed} de ${planned}` })
    if (typeof data.all_sets_completed === 'boolean') {
      stats.push({ label: 'Series completas', value: data.all_sets_completed ? 'Sí' : 'No' })
    }
  } else {
    const logged = asNumber(data.logged_days)
    const total = asNumber(data.total_days) ?? 7
    const within = asNumber(data.days_within_target)
    push('Objetivo diario', asNumber(data.target_kcal), ' kcal')
    if (logged !== null) stats.push({ label: 'Días con registro', value: `${logged} de ${total}` })
    if (within !== null) stats.push({ label: 'Días dentro del objetivo', value: `${within} de ${total}` })
  }
  const rule = typeof data.next_plan_rule === 'string' ? RULE_LABELS[data.next_plan_rule] : undefined
  if (rule) stats.push({ label: 'Plan siguiente', value: rule })
  return stats
}

/** Últimas revisiones del tipo pedido (la semana más reciente, auto + agente). */
export async function getLatestReviews(kind: WeeklyReviewKind): Promise<LatestReviews | null> {
  const { data, error } = await supabase
    .from('weekly_reviews')
    .select('*')
    .eq('kind', kind)
    .order('week_start', { ascending: false })
    .limit(4)
  if (error) throw error
  return pickLatestReviews((data ?? []) as WeeklyReview[])
}
