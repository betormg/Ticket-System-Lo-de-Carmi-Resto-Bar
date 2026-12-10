// Historial: todos los pedidos de un día, solo para consultar.
// El trabajo del día (avanzar, cobrar, anular) se hace en Pedidos, Cocina y Caja.
import { supabase } from '../supabase.js'
import { formatearGs, escaparHtml as esc } from '../utils.js'
import { hoyAsuncion } from '../ui.js'

const ESTADO = { pendiente: 'Pendiente', en_cocina: 'En cocina', listo: 'Listo', entregado: 'Entregado', anulado: 'Anulado' }
const PAGO = { efectivo: 'Efectivo', transferencia: 'Transferencia', tarjeta: 'Tarjeta', pendiente: 'Sin cobrar' }

function donde(p) {
  if (p.table_name) return p.table_name
  if (p.channel === 'delivery') return 'Delivery'
  if (p.channel === 'vianda') return 'Para llevar'
  return 'Local'
}

export async function mostrarPedidos(contenedor) {
  const hoy = hoyAsuncion()
  contenedor.innerHTML = `
    <header class="top"><div><h1>Historial</h1><p class="sub">Pedidos de cualquier día, para consultar</p></div></header>
    <section class="glass pad row between wrap" style="margin-bottom:18px">
      <label class="row" style="gap:10px"><span class="lbl" style="margin:0">Día</span>
        <input type="date" class="field" id="hist-fecha" value="${hoy}" max="${hoy}" style="width:auto"></label>
      <span class="muted" id="hist-resumen" style="font-size:14px"></span>
    </section>
    <div class="dgrid" id="hist-lista"><div class="empty">Cargando…</div></div>
  `
  const lista = contenedor.querySelector('#hist-lista')
  const resumen = contenedor.querySelector('#hist-resumen')
  const fecha = contenedor.querySelector('#hist-fecha')

  async function cargar() {
    lista.innerHTML = '<div class="empty">Cargando…</div>'
    const { data, error } = await supabase
      .from('orders')
      .select('*, order_items(qty, unit_price, guarnicion, menu_items(name))')
      .eq('order_date', fecha.value || hoy)
      .order('ticket_no', { ascending: false })
    if (error) { lista.innerHTML = '<div class="errorbox">No se pudieron cargar los pedidos. Revisá la conexión.</div>'; return }
    const vivos = data.filter((p) => p.status !== 'anulado')
    resumen.innerHTML = `<b>${vivos.length}</b> pedidos · vendido <b>${formatearGs(vivos.reduce((a, p) => a + p.total, 0))}</b>${data.length - vivos.length ? ` · ${data.length - vivos.length} anulados` : ''}`
    lista.innerHTML = data.map((p) => {
      const hora = new Date(p.created_at).toLocaleTimeString('es-PY', { timeZone: 'America/Asuncion', hour: '2-digit', minute: '2-digit' })
      const cliente = [p.customer_name, p.customer_phone].filter(Boolean).map(esc).join(' · ')
      const cobrado = p.paid_at || (p.payment_method && p.payment_method !== 'pendiente')
      return `<article class="kcard" style="${p.status === 'anulado' ? 'opacity:.55' : ''}">
        <div class="row between"><b style="font-size:17px">#${p.ticket_no} · ${esc(donde(p))}${p.source === 'web' ? '<span class="tag tag-web">Web</span>' : ''}</b>
          <span class="pill p-${p.status === 'anulado' ? 'anulado' : p.status}">${ESTADO[p.status] ?? esc(p.status)}</span></div>
        <span class="muted" style="font-size:13px">${hora}${cliente ? ' · ' + cliente : ''}</span>
        ${p.delivery_address ? `<span class="muted" style="font-size:13px">${esc(p.delivery_address)}</span>` : ''}
        <div>${p.order_items.map((i) => `<div class="it"><b>${i.qty}×</b><span>${esc(i.menu_items?.name ?? 'Plato')}${i.guarnicion ? ` <small>· ${esc(i.guarnicion)}</small>` : ''}</span></div>`).join('')}</div>
        ${p.notes ? `<div class="knote">Nota: ${esc(p.notes)}</div>` : ''}
        <div class="row between"><b>${formatearGs(p.total)}</b><span class="muted" style="font-size:13px">${p.status === 'anulado' ? '' : cobrado ? PAGO[p.payment_method] || 'Cobrado' : 'Sin cobrar'}${p.invoice_no ? ' · Fact. ' + esc(p.invoice_no) : ''}</span></div>
      </article>`
    }).join('') || '<div class="glass pad empty" style="grid-column:1/-1">No hay pedidos ese día.</div>'
  }
  fecha.addEventListener('change', cargar)
  cargar()
}
