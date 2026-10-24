// Helper puramente presentacional: Chart.js necesita colores resueltos
// (no puede leer var(--token) directamente en todas sus opciones), así que
// este módulo lee las custom properties del tema activo una sola vez por
// render y se las pasa. Así el tema vive solo en style.css — ningún hex de
// marca queda duplicado en los módulos de vista.

function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}

export function getChartTheme() {
  return {
    text: cssVar('--color-text-muted'),
    grid: cssVar('--color-border'),
    accent: cssVar('--color-accent'),
    success: cssVar('--color-success'),
    danger: cssVar('--color-danger'),
    meta: cssVar('--color-meta'),
    neutral: cssVar('--color-neutral-chart'),
  }
}

// Mismo corte que en toda la app: >=80% éxito, 40-79% acento, <40% peligro,
// sin objetivos ese período → neutral. No altera ningún cálculo, solo mapea
// la tasa ya calculada a un color del tema.
export function rateColor(rate, theme) {
  if (rate === null) return theme.neutral
  if (rate >= 0.8) return theme.success
  if (rate >= 0.4) return theme.accent
  return theme.danger
}
