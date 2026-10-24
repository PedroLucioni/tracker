// Skeletons puramente visuales para las vistas que cargan datos async.
// No representan progreso real (no hay porcentaje falso): son placeholders
// de forma fija que comunican "esto va a ser una fila/gráfico" mientras
// llega la respuesta. El estado real de carga queda anunciado a lectores
// de pantalla vía el texto .sr-only, separado del shimmer decorativo.

export function skeletonRows(count = 3) {
  const rows = Array.from({ length: count }, () => `
    <li class="skeleton-row" aria-hidden="true">
      <div class="skeleton-block skeleton-block--title-sm"></div>
      <div class="skeleton-block skeleton-block--bar"></div>
    </li>
  `).join('')
  return `<ul class="skeleton-list">${rows}</ul>`
}

export function skeletonScreen({ rows = 3 } = {}) {
  return `
    <div class="screen">
      <div class="skeleton-block skeleton-block--title" aria-hidden="true"></div>
      ${skeletonRows(rows)}
      <p class="sr-only" role="status">Cargando…</p>
    </div>
  `
}

export function skeletonChartScreen() {
  return `
    <div class="screen">
      <div class="skeleton-block skeleton-block--title" aria-hidden="true"></div>
      <div class="chart-card">
        <div class="skeleton-block skeleton-block--chart" aria-hidden="true"></div>
      </div>
      <p class="sr-only" role="status">Cargando…</p>
    </div>
  `
}
