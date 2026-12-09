import { useEffect, useState, type ComponentType } from 'react'
import {
  AlertTriangle, Check, ChartColumn, ChevronDown, ClipboardList, Dumbbell, History, LayoutDashboard, LoaderCircle,
  Search, Target, Trash2, Utensils, type LucideProps,
} from 'lucide-react'
import type { UiTool } from '../lib/assistantChat'

const ICONS: Record<string, ComponentType<LucideProps>> = {
  get_overview: LayoutDashboard,
  list_goals: Target, create_goal: Target, log_goal: Target,
  get_goal_history: History,
  get_metrics: ChartColumn,
  get_training_plan: Dumbbell, list_workouts: Dumbbell, log_workout: Dumbbell, upsert_training_plan: Dumbbell,
  get_meal_plan: Utensils, list_meals: Utensils, log_meal: Utensils, upsert_meal_plan: Utensils,
  get_weekly_review: ClipboardList, save_weekly_review: ClipboardList,
  delete_meal_log: Trash2, delete_workout: Trash2,
}

/** Textos para el historial guardado antes de que cada herramienta tuviera el suyo. */
const LEGACY_DONE: Record<string, string> = {
  get_overview: 'Revisé tu resumen general', list_goals: 'Revisé tus objetivos', get_goal_history: 'Revisé el historial del objetivo',
  get_metrics: 'Calculé tu cumplimiento', get_training_plan: 'Revisé tu plan de entrenamiento', list_workouts: 'Revisé tus entrenamientos',
  get_meal_plan: 'Revisé tu plan de comidas', list_meals: 'Revisé tus comidas', get_weekly_review: 'Leí la revisión semanal',
}

const WRITES = /^(log_|create_|upsert_|save_|delete_)/

export interface Step {
  key: string
  name: string
  status: UiTool['status']
  title: string
  detail?: string
  count: number
  ms?: number
}

function split(tool: UiTool): { title: string; detail?: string } {
  let summary = tool.summary.trim()
  if (!summary || summary === 'Consulté los datos de Tracker.' || summary === 'Consultando Tracker.') {
    summary = tool.status === 'start' ? 'Consultando Tracker' : LEGACY_DONE[tool.name] ?? 'Consulté Tracker'
  }
  const legacyMeal = /^Registré: (.+)$/.exec(summary)
  if (legacyMeal) return { title: 'Registré la comida', detail: legacyMeal[1] }
  const [title, ...rest] = summary.replace(/\.$/, '').split(' · ')
  return { title: title!, detail: rest.join(' · ') || undefined }
}

/** Une los pasos seguidos que dicen exactamente lo mismo ("Revisé tus comidas ×2"). */
export function toSteps(tools: UiTool[]): Step[] {
  const steps: Step[] = []
  for (const tool of tools) {
    const { title, detail } = split(tool)
    const ms = tool.startedAt && tool.endedAt ? tool.endedAt - tool.startedAt : undefined
    const last = steps.at(-1)
    if (last && last.status === tool.status && tool.status !== 'start' && last.title === title && last.detail === detail) {
      last.count++
      if (ms !== undefined) last.ms = (last.ms ?? 0) + ms
      continue
    }
    steps.push({ key: tool.id, name: tool.name, status: tool.status, title, detail, count: 1, ms })
  }
  return steps
}

export function formatSeconds(ms: number) {
  return `${(Math.max(ms, 100) / 1000).toFixed(1).replace('.', ',')} s`
}

function headline(tools: UiTool[], steps: Step[], running: boolean) {
  if (running) {
    const current = [...steps].reverse().find((step) => step.status === 'start')
    return `${current?.title ?? 'Consultando Tracker'}…`
  }
  const writes = steps.filter((step) => step.status === 'done' && WRITES.test(step.name))
  if (writes.length === 1 && writes[0]!.count === 1) return writes[0]!.title
  if (writes.length) return `Hice ${writes.reduce((sum, step) => sum + step.count, 0)} cambios en Tracker`
  const reads = tools.filter((tool) => tool.status === 'done').length
  return reads ? 'Revisé tus datos de Tracker' : 'No pude consultar Tracker'
}

/** Lo que hizo el asistente en este turno: una línea de estado plegable con la lista de pasos. */
export function AgentActivity({ tools, streaming, elapsed }: { tools: UiTool[]; streaming: boolean; elapsed?: number }) {
  const running = tools.some((tool) => tool.status === 'start')
  const failed = tools.filter((tool) => tool.status === 'error').length
  const steps = toSteps(tools)
  // Abierto mientras trabaja; se pliega solo al terminar salvo que la persona lo haya tocado.
  const [manual, setManual] = useState<boolean | null>(null)
  const active = streaming && running
  useEffect(() => { if (active) setManual(null) }, [active])
  const open = manual ?? active

  const state = running ? 'running' : failed ? 'error' : 'done'
  const Badge = running ? LoaderCircle : failed ? AlertTriangle : Check
  const meta = [
    `${tools.length} ${tools.length === 1 ? 'paso' : 'pasos'}`,
    failed ? `${failed} con error` : null,
    !running && elapsed ? formatSeconds(elapsed) : null,
  ].filter(Boolean).join(' · ')

  return (
    <div className={`activity activity--${state}`}>
      <button type="button" className="activity__header" aria-expanded={open} onClick={() => setManual(!open)}>
        <span className="activity__badge" aria-hidden="true"><Badge size={13} strokeWidth={2.6} className={running ? 'spin' : undefined} /></span>
        <span className={`activity__title ${running ? 'shimmerText' : ''}`}>{headline(tools, steps, running)}</span>
        <span className="activity__meta">{meta}</span>
        <ChevronDown size={15} aria-hidden="true" className="activity__chevron" />
      </button>
      <div className="activity__body" data-open={open} inert={!open}>
        <div>
          <ol className="steps" aria-label="Pasos del asistente">
            {steps.map((step) => {
              const Icon = step.status === 'start' ? LoaderCircle : step.status === 'error' ? AlertTriangle : ICONS[step.name] ?? Search
              return (
                <li key={step.key} className={`step step--${step.status}`}>
                  <span className="step__icon" aria-hidden="true"><Icon size={14} className={step.status === 'start' ? 'spin' : undefined} /></span>
                  <span className="step__text">
                    <span className="srOnly">{step.status === 'start' ? 'En curso: ' : step.status === 'error' ? 'Error: ' : ''}</span>
                    <span className={`step__title ${step.status === 'start' ? 'shimmerText' : ''}`}>{step.title}</span>
                    {step.detail ? <span className="step__detail">{step.detail}</span> : null}
                  </span>
                  {step.status !== 'start' && (step.count > 1 || step.ms !== undefined)
                    ? <span className="step__meta">{[step.count > 1 ? `×${step.count}` : null, step.ms !== undefined ? formatSeconds(step.ms) : null].filter(Boolean).join(' · ')}</span>
                    : null}
                </li>
              )
            })}
          </ol>
        </div>
      </div>
    </div>
  )
}
