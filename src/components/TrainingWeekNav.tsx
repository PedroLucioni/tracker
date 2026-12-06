import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from './ui'
import { currentWeekStart, formatWeekLabel, formatWeekRange, shiftWeek } from '../lib/week'
import './sections.css'

/** Navegador de semanas (lunes a domingo). Reusa el estilo `.dateNavigator`. */
export function TrainingWeekNav({ weekStart, onChange }: { weekStart: string; onChange: (weekStart: string) => void }) {
  const current = currentWeekStart()
  const isCurrent = weekStart === current
  return (
    <div className="periodNav">
      <div className="dateNavigator" role="group" aria-label="Navegar entre semanas">
        <button type="button" aria-label="Semana anterior" onClick={() => onChange(shiftWeek(weekStart, -1))}><ChevronLeft size={20} aria-hidden="true" /></button>
        <div aria-live="polite">
          <span>{isCurrent ? 'Esta semana' : weekStart > current ? 'Semana próxima' : formatWeekLabel(weekStart)}</span>
          <strong>{formatWeekRange(weekStart)}</strong>
        </div>
        <button type="button" aria-label="Semana siguiente" onClick={() => onChange(shiftWeek(weekStart, 1))}><ChevronRight size={20} aria-hidden="true" /></button>
      </div>
      {isCurrent ? null : <Button className="button--small periodNav__today" variant="ghost" onClick={() => onChange(current)}>Ir a esta semana</Button>}
    </div>
  )
}
