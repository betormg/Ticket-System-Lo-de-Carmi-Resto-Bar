// Funciones de ayuda compartidas por todas las pantallas.

// 25000 -> "25.000 Gs". Usamos es-PY para que el separador de miles sea el punto.
export function formatearGs(monto) {
  return `${Number(monto).toLocaleString('es-PY')} Gs`
}

// Escapa texto del usuario antes de meterlo en innerHTML, para que un nombre
// como "<b>hola</b>" se vea como texto y no se interprete como HTML.
export function escaparHtml(texto) {
  return String(texto ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]))
}

// "2026-12-10T15:05:00Z" -> "12:05" (hora de Asunción, sin segundos).
// Si la fecha viene mal, devolvemos '' en vez de mostrar "Invalid Date".
export function horaCorta(fechaIso) {
  const d = new Date(fechaIso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleTimeString('es-PY', {
    timeZone: 'America/Asuncion', hour: '2-digit', minute: '2-digit', hour12: false,
  })
}

// Textos para mostrar los valores que guarda la base (nunca el valor crudo).
export const CANAL = { local: 'Local', delivery: 'Delivery', vianda: 'Vianda' }
export const PAGO = {
  efectivo: 'Efectivo', transferencia: 'Transferencia', tarjeta: 'Tarjeta', pendiente: 'Paga después',
}

// Íconos dibujados en SVG (no emojis), con el color del texto que los rodea.
export const ICONO = {
  check: '<svg viewBox="0 0 24 24" width="36" height="36" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  flecha: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
}
