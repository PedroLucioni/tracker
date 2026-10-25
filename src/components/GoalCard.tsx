import { Check, ChevronRight, Minus, Plus } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import type { Goal, Progress } from '../lib/types'

export type GoalAction = 'toggle' | 'increment' | 'decrement'

function ProgressTrack({ progress }: { progress: Progress }) {
  const percent = Math.min(100, Math.round((progress.count / progress.target) * 100))
  return <div className="goalProgress" aria-label={`${percent}% completado`}><motion.span className={`goalProgress__fill ${progress.done ? 'is-done' : ''}`} initial={false} animate={{ width: `${percent}%` }} /></div>
}

function CompletionButton({ done, pending, celebrating, onClick }: { done: boolean; pending: boolean; celebrating: boolean; onClick: () => void }) {
  return <motion.button className={`completionButton ${done ? 'is-done' : ''}`} aria-label={done ? 'Marcar como no cumplido' : 'Marcar como cumplido'} aria-pressed={done} disabled={pending} onClick={onClick} animate={celebrating ? { scale: [1, 1.13, 1] } : { scale: 1 }} transition={{ duration: .42 }}><AnimatePresence mode="wait">{done ? <motion.span key="check" initial={{ scale: .4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: .5, opacity: 0 }}><Check size={25} strokeWidth={2.5} /></motion.span> : <motion.span key="empty" className="completionButton__empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }} />}</AnimatePresence>{pending ? <span className="completionButton__pending" /> : null}</motion.button>
}

function CounterControl({ progress, pending, celebrating, onAction }: { progress: Progress; pending: boolean; celebrating: boolean; onAction: (action: GoalAction) => void }) {
  return <div className={`counterControl ${progress.done ? 'is-done' : ''}`}><button aria-label="Restar uno" disabled={pending || progress.count <= 0} onClick={() => onAction('decrement')}><Minus size={18} /></button><motion.span key={progress.count} className="counterControl__value" initial={{ opacity: .35, y: 6 }} animate={celebrating ? { opacity: 1, y: 0, scale: [1, 1.18, 1] } : { opacity: 1, y: 0, scale: 1 }}>{progress.count}</motion.span><button aria-label="Sumar uno" disabled={pending || progress.done} onClick={() => onAction('increment')}><Plus size={18} /></button></div>
}

export function GoalCard({ goal, progress, pending, celebrating, onAction }: { goal: Goal; progress: Progress; pending: boolean; celebrating: boolean; onAction: (action: GoalAction) => void }) {
  return (
    <motion.article layout className={`goalCard ${progress.done ? 'is-done' : ''}`}>
      <div className="goalCard__main">
        <a className="goalCard__title" href={`#/goal/${goal.id}`}>{goal.title}<ChevronRight size={16} aria-hidden="true" /></a>
        <div className="goalCard__status"><span>{progress.done ? 'Completado' : 'En progreso'}</span><strong>{progress.count} <small>/ {progress.target}</small></strong></div>
        <ProgressTrack progress={progress} />
      </div>
      <div className="goalCard__action">
        {goal.mode === 'boolean' ? <CompletionButton done={progress.done} pending={pending} celebrating={celebrating} onClick={() => onAction('toggle')} /> : <CounterControl progress={progress} pending={pending} celebrating={celebrating} onAction={onAction} />}
      </div>
      {pending ? <span className="goalCard__pending" aria-live="polite">Guardando…</span> : null}
    </motion.article>
  )
}

export function GoalSection({ label, caption, icon, children }: { label: string; caption: string; icon: React.ReactNode; children: React.ReactNode }) {
  return <section className="goalSection"><header className="goalSection__header"><span className="goalSection__icon">{icon}</span><div><h2>{label}</h2><p>{caption}</p></div></header><div className="goalGrid">{children}</div></section>
}
