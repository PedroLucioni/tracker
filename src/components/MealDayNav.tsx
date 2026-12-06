import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from './ui'
import type { MealDayStatus } from '../lib/meals'
import { DAY_SHORT, addDays, formatDayLong, todayKey } from '../lib/week'
import './sections.css'

/** Navegador de días del diario + tira de la semana con el estado de cada día. */
export function MealDayNav({ date, days, onChange }: { date: string; days: MealDayStatus[]; onChange: (date: string) => void }) {
  const today = todayKey()
  return (
    <div className="periodNav">
      <div className="dateNavigator" role="group" aria-label="Navegar entre días">
        <button type="button" aria-label="Día anterior" onClick={() => onChange(addDays(date, -1))}><ChevronLeft size={20} aria-hidden="true" /></button>
        <div aria-live="polite"><span>{date === today ? 'Hoy' : date === addDays(today, -1) ? 'Ayer' : 'Diario'}</span><strong>{formatDayLong(date)}</strong></div>
        <button type="button" aria-label="Día siguiente" onClick={() => onChange(addDays(date, 1))}><ChevronRight size={20} aria-hidden="true" /></button>
      </div>
      <nav className="dayStrip" aria-label="Días de la semana">
        {days.map((day) => (
          <a key={day.date} href={`#/meals/day/${day.date}`} className={`dayStrip__cell ${day.date === date ? 'is-selected' : ''} ${day.status === 'en-rango' ? 'is-ok' : day.status === 'bajo' || day.status === 'excedido' ? 'is-bad' : ''}`} aria-current={day.date === date ? 'date' : undefined} aria-label={`${formatDayLong(day.date)}${day.entries ? `, ${day.entries} ${day.entries === 1 ? 'comida' : 'comidas'}` : ', sin comidas'}`}>
            {DAY_SHORT[day.day - 1]}<strong>{Number(day.date.slice(8))}</strong>
          </a>
        ))}
      </nav>
      {date === today ? null : <Button className="button--small periodNav__today" variant="ghost" onClick={() => onChange(today)}>Ir a hoy</Button>}
    </div>
  )
}
