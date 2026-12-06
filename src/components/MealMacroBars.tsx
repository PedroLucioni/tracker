import { formatNumber } from '../lib/forms'
import { macroProgress, type MacroKey, type Macros } from '../lib/meals'
import './sections.css'

function fillClass(ratio: number | null, key: MacroKey) {
  if (ratio === null) return 'is-none'
  if (ratio > 1.1 && key === 'kcal') return 'is-over'
  if (ratio >= 0.9) return 'is-ok'
  return ''
}

/** Totales del día contra los objetivos del plan. Sin objetivo se muestra solo el valor. */
export function MealMacroBars({ totals, targets, only }: { totals: Macros; targets: Record<MacroKey, number | null>; only?: MacroKey[] }) {
  const rows = macroProgress(totals, targets).filter((row) => !only || only.includes(row.key))
  return (
    <div className="macroBars" role="group" aria-label="Totales del día contra el objetivo">
      {rows.map((row) => {
        const percent = row.ratio === null ? 0 : Math.min(100, Math.round(row.ratio * 100))
        return (
          <div key={row.key} className="macroBar">
            <div className="macroBar__head">
              <strong>{row.label}</strong>
              <span>{formatNumber(row.value, 0)}{row.target !== null ? ` / ${formatNumber(row.target, 0)}` : ''} {row.unit}</span>
            </div>
            <div className="macroBar__track" role="progressbar" aria-label={row.label} aria-valuemin={0} aria-valuemax={row.target ?? undefined} aria-valuenow={Math.round(row.value)} aria-valuetext={row.target === null ? `${Math.round(row.value)} ${row.unit}, sin objetivo` : `${Math.round(row.value)} de ${row.target} ${row.unit}`}>
              <span className={`macroBar__fill ${fillClass(row.ratio, row.key)}`} style={{ width: `${row.ratio === null ? 100 : percent}%`, opacity: row.ratio === null ? 0.25 : 1 }} />
            </div>
          </div>
        )
      })}
    </div>
  )
}
