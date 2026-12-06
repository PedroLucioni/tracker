/** Helpers puros para formularios de planes y registros. */

export type NumberParse = { ok: true; value: number | null } | { ok: false }

export interface NumberRules {
  integer?: boolean
  min?: number
  max?: number
}

const NUMERIC_LIMIT = 1_000_000

/**
 * Convierte el texto de un input numérico. Vacío → `null` (campo opcional).
 * Acepta coma o punto como separador decimal ("82,5").
 */
export function parseOptionalNumber(text: string, rules: NumberRules = {}): NumberParse {
  const clean = text.trim().replace(',', '.')
  if (clean === '') return { ok: true, value: null }
  if (!/^-?\d+(\.\d+)?$/.test(clean)) return { ok: false }
  const value = Number(clean)
  if (!Number.isFinite(value)) return { ok: false }
  if (rules.integer && !Number.isInteger(value)) return { ok: false }
  if (value < (rules.min ?? 0) || value > (rules.max ?? NUMERIC_LIMIT)) return { ok: false }
  return { ok: true, value }
}

/** Texto recortado; vacío → `null`. */
export function cleanText(text: string): string | null {
  const clean = text.trim()
  return clean === '' ? null : clean
}

/** Mensaje legible desde cualquier cosa que lance supabase-js (PostgrestError no siempre es `Error`). */
export function errorMessage(cause: unknown, fallback: string): string {
  if (cause instanceof Error && cause.message) return cause.message
  if (cause && typeof cause === 'object' && 'message' in cause && typeof cause.message === 'string' && cause.message) {
    return cause.message
  }
  return fallback
}

/** Número en es-AR sin ceros de más ("82,5", "1.250"). */
export function formatNumber(value: number, maxDecimals = 1): string {
  return value.toLocaleString('es-AR', { maximumFractionDigits: maxDecimals })
}

export function formatPercent(ratio: number | null): string {
  return ratio === null ? '—' : `${Math.round(ratio * 100)}%`
}

/** Fracción en 0..1 acotada. */
export function clampRatio(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(1, Math.max(0, value))
}

let counter = 0
/** Id local para keys de filas de formulario (no va a la base). */
export function localId(): string {
  counter += 1
  return `row-${counter}`
}
