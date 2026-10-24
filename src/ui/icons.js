// Sistema propio de iconos SVG inline (sin librerías) para "Ember Ledger".
// Reemplaza los emojis/símbolos sueltos por trazos lineales coherentes:
// mismo viewBox, mismo grosor de trazo, mismas terminaciones redondeadas.
// Decorativos → aria-hidden (lo pone el caller en el wrapper); los
// controles mantienen su propio aria-label en el elemento interactivo.

const PATHS = {
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v3M12 18.5v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2.5 12h3M18.5 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="16" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17"/>',
  moon: '<path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3.2 2"/>',
  chartBar: '<path d="M4 20V11M10 20V4M16 20v-7M4 20h16"/>',
  logout: '<path d="M9 4H5.5A1.5 1.5 0 0 0 4 5.5v13A1.5 1.5 0 0 0 5.5 20H9"/><path d="M14 8l4 4-4 4M18 12H9"/>',
  chevronLeft: '<path d="M15 5l-7 7 7 7"/>',
  chevronRight: '<path d="M9 5l7 7-7 7"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  sprout: '<path d="M12 21v-7"/><path d="M12 14c0-4-3-6-7-6 0 4 3 7 7 6z"/><path d="M12 11c0-3.5 2.5-6 6-6 0 3.5-2.2 6.5-6 6z"/>',
  inbox: '<path d="M4 13l2.2-7.3A2 2 0 0 1 8.1 4.2h7.8a2 2 0 0 1 1.9 1.5L20 13"/><path d="M4 13v5.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V13"/><path d="M4 13h4.2a1 1 0 0 1 .95.68L9.6 15a1 1 0 0 0 .95.68h2.9A1 1 0 0 0 14.4 15l.45-1.32A1 1 0 0 1 15.8 13H20"/>',
  trash: '<path d="M5 7h14M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M7 7l.8 12.1A1.5 1.5 0 0 0 9.3 20.5h5.4a1.5 1.5 0 0 0 1.5-1.4L17 7"/><path d="M10 11v6M14 11v6"/>',
  lock: '<rect x="5.5" y="10.5" width="13" height="9.5" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
}

export function icon(name, { size = 20, strokeWidth = 1.75 } = {}) {
  const inner = PATHS[name]
  if (!inner) throw new Error(`Icono desconocido: ${name}`)
  return `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${inner}</svg>`
}
