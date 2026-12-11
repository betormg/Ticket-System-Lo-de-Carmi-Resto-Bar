// Pantalla de Reportes: ventas de un día (total, cobrado y por forma de pago) y ranking de platos.
import { supabase } from '../supabase.js'
import { formatearGs, escaparHtml } from '../utils.js'
import { hoyAsuncion } from './stock.js'

export async function mostrarReportes(contenedor) {
  contenedor.innerHTML = `
    <section class="pantalla">
      <header class="cab"><h2>Reportes</h2></header>
      <label class="reporte-fecha">Fecha
        <input class="campo" type="date" id="rep-fecha" value="${hoyAsuncion()}" max="${hoyAsuncion()}">
      </label>
      <p class="login-error" role="alert" hidden></p>
      <div class="reporte-cuerpo" aria-live="polite">Cargando…</div>
    </section>
  `
  const inputFecha = contenedor.querySelector('#rep-fecha')
  const cuerpo = contenedor.querySelector('.reporte-cuerpo')
  const error = contenedor.querySelector('.login-error')

  async function cargar() {
    const fecha = inputFecha.value
    error.hidden = true
    if (!fecha) return
    cuerpo.textContent = 'Cargando…'

    // Las dos vistas se piden en paralelo, filtradas por la fecha elegida.
    const [diaRes, platosRes] = await Promise.all([
      supabase.from('v_ventas_por_dia').select('*').eq('fecha', fecha).maybeSingle(),
      supabase.from('v_ventas_por_plato').select('*').eq('fecha', fecha),
    ])
    // Si el usuario cambió la fecha mientras cargaba, descartamos esta respuesta.
    if (fecha !== inputFecha.value) return

    if (diaRes.error || platosRes.error) {
      cuerpo.textContent = ''
      error.textContent = 'No se pudo cargar el reporte. Revisá la conexión.'
      error.hidden = false
      return
    }

    const dia = diaRes.data
    if (!dia) {
      cuerpo.innerHTML = '<p class="carrito-vacio">No hay ventas en esta fecha.</p>'
      return
    }

    // "Más vendidos" = más unidades; si empatan, el que más recaudó.
    const ranking = [...platosRes.data].sort((a, b) => b.unidades - a.unidades || b.recaudado - a.recaudado)
    const falta = dia.pendiente_cobro ?? 0
    const formas = [
      ['Efectivo', dia.efectivo],
      ['Transferencia', dia.transferencia],
      ['Tarjeta', dia.tarjeta],
    ]
    cuerpo.innerHTML = `
      <article class="reporte-resumen">
        <p class="reporte-total">Total vendido · ${dia.pedidos} pedido${dia.pedidos === 1 ? '' : 's'}
          <span class="reporte-num">${formatearGs(dia.total_vendido)}</span></p>
        <div class="reporte-cobro">
          <div><small>Cobrado</small><strong class="monto">${formatearGs(dia.total_vendido - falta)}</strong></div>
          <div><small>Falta cobrar</small><strong class="monto">${formatearGs(falta)}</strong></div>
        </div>
        <ul class="reporte-lista">
          ${formas.map(([nombre, monto]) => `
            <li><span>${nombre}</span><span class="monto">${formatearGs(monto ?? 0)}</span></li>`).join('')}
        </ul>
      </article>
      <h3 class="menu-cat">Platos más vendidos</h3>
      ${ranking.length ? `
      <ol class="reporte-lista reporte-ranking">
        ${ranking.map((p, i) => `
          <li><span>${i + 1}. ${escaparHtml(p.plato)} <small>· ${p.unidades} u.</small></span>
          <span class="monto">${formatearGs(p.recaudado)}</span></li>`).join('')}
      </ol>` : '<p class="carrito-vacio">Sin platos vendidos.</p>'}
    `
  }

  inputFecha.addEventListener('change', cargar)
  await cargar()
}
