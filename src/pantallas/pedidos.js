// Pantalla de Pedidos de hoy: tablero de cocina.
// Lo más viejo arriba (es lo que más espera), filtros por estado, un solo botón por tarjeta.
import { supabase } from '../supabase.js'
import { formatearGs, escaparHtml, horaCorta, CANAL, PAGO, ICONO } from '../utils.js'
import { hoyAsuncion } from './stock.js'

// Orden del flujo. Cada estado apunta al siguiente; "entregado" es el final.
const SIGUIENTE = {
  pendiente: { estado: 'en_cocina', texto: 'A cocina' },
  en_cocina: { estado: 'listo', texto: 'Listo' },
  listo: { estado: 'entregado', texto: 'Entregar' },
}

const ETIQUETA = {
  pendiente: 'Pendiente',
  en_cocina: 'En cocina',
  listo: 'Listo',
  entregado: 'Entregado',
  anulado: 'Anulado',
}

const FILTROS = {
  curso: { texto: 'En curso', estados: ['pendiente', 'en_cocina', 'listo'] },
  entregado: { texto: 'Entregados', estados: ['entregado'] },
  anulado: { texto: 'Anulados', estados: ['anulado'] },
}

// "hace 35 min" a partir de la hora del pedido.
function hace(fechaIso) {
  const min = Math.floor((Date.now() - new Date(fechaIso).getTime()) / 60000)
  if (Number.isNaN(min)) return ''
  if (min < 2) return 'recién'
  if (min < 60) return `hace ${min} min`
  return `hace ${Math.floor(min / 60)} h ${min % 60} min`
}

export async function mostrarPedidos(contenedor) {
  contenedor.innerHTML = `
    <section class="pantalla">
      <header class="cab">
        <h2>Pedidos</h2>
        <p class="cab-sub pedidos-resumen"></p>
      </header>
      <div class="chips pedidos-filtros" role="group" aria-label="Mostrar"></div>
      <p class="login-error" role="alert" hidden></p>
      <p class="aviso-ok" role="status" hidden></p>
      <div class="pedidos-lista">Cargando…</div>
    </section>
  `
  const lista = contenedor.querySelector('.pedidos-lista')
  const filtrosEl = contenedor.querySelector('.pedidos-filtros')
  const resumen = contenedor.querySelector('.pedidos-resumen')
  const error = contenedor.querySelector('.login-error')
  const ok = contenedor.querySelector('.aviso-ok')

  let pedidos = []
  let filtro = 'curso'

  function avisar(el, texto) {
    error.hidden = true
    ok.hidden = true
    el.textContent = texto
    el.hidden = !texto
  }

  async function cargar() {
    // Un solo pedido a la base: orders + sus renglones + el nombre de cada plato
    // (join anidado de PostgREST: order_items -> menu_items).
    const { data, error: err } = await supabase
      .from('orders')
      .select('*, order_items(qty, unit_price, menu_items(name))')
      .eq('order_date', hoyAsuncion())
      .order('ticket_no', { ascending: true })
    if (err) {
      lista.textContent = 'No se pudieron cargar los pedidos. Revisá la conexión.'
      return
    }
    pedidos = data
    dibujar()
  }

  function dibujar() {
    const cuenta = (f) => pedidos.filter((p) => FILTROS[f].estados.includes(p.status)).length
    const enCurso = cuenta('curso')
    resumen.textContent = pedidos.length
      ? `${pedidos.length} hoy · ${enCurso} en curso`
      : 'Todavía no hay pedidos hoy.'
    filtrosEl.innerHTML = Object.entries(FILTROS).map(([id, f]) => `
      <button type="button" class="chip" data-filtro="${id}" aria-pressed="${id === filtro}">${f.texto} · ${cuenta(id)}</button>`).join('')

    let visibles = pedidos.filter((p) => FILTROS[filtro].estados.includes(p.status))
    // En curso: lo más viejo arriba. Entregados y anulados: lo último arriba.
    if (filtro !== 'curso') visibles = [...visibles].reverse()
    lista.innerHTML = visibles.length
      ? visibles.map(tarjeta).join('')
      : `<p class="carrito-vacio">${filtro === 'curso' ? 'No hay pedidos en curso.' : 'No hay pedidos acá.'}</p>`
  }

  function tarjeta(p) {
    const sig = SIGUIENTE[p.status]
    const enCurso = Boolean(sig) // entregados y anulados ya no se pueden anular
    const datos = [
      horaCorta(p.created_at),
      enCurso ? hace(p.created_at) : '',
      p.payment_method === 'pendiente' ? 'Paga después' : PAGO[p.payment_method],
    ].filter(Boolean).join(' · ')
    const cliente = [p.customer_name, p.customer_phone].filter(Boolean).map(escaparHtml).join(' · ')
    return `
      <article class="pedido" data-id="${p.id}" data-ticket="${p.ticket_no}">
        <header class="pedido-cab">
          <strong>#${p.ticket_no} · ${escaparHtml(CANAL[p.channel] ?? p.channel)}</strong>
          <span class="estado estado-${p.status}">${ETIQUETA[p.status] ?? escaparHtml(p.status)}</span>
        </header>
        <p class="ticket-meta">${escaparHtml(datos)}</p>
        ${cliente ? `<p class="ticket-meta">${cliente}</p>` : ''}
        <ul class="pedido-items">
          ${p.order_items.map((i) => `
            <li><span>${i.qty} × ${escaparHtml(i.menu_items?.name ?? 'Plato')}</span></li>`).join('')}
        </ul>
        ${p.notes ? `<p class="ticket-meta"><strong>Nota:</strong> ${escaparHtml(p.notes)}</p>` : ''}
        <div class="pedido-pie">
          <span class="monto">${formatearGs(p.total)}</span>
          ${enCurso ? '<button type="button" class="btn-texto" data-accion="anular">Anular</button>' : ''}
          ${sig ? `<button type="button" class="btn-borde" data-accion="avanzar" data-estado="${sig.estado}">${sig.texto} ${ICONO.flecha}</button>` : ''}
        </div>
        <div class="pedido-confirmar" hidden>
          <p>¿Anular el pedido #${p.ticket_no}? El stock vuelve a la caja.</p>
          <button type="button" class="btn-grande btn-peligro" data-accion="confirmar-anular">Sí, anular</button>
          <button type="button" class="btn-grande btn-sec" data-accion="cancelar">No</button>
        </div>
      </article>`
  }

  filtrosEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-filtro]')
    if (!b) return
    filtro = b.dataset.filtro
    avisar(ok, '')
    dibujar()
  })

  // Un solo listener en la lista (delegación): sirve para todos los botones,
  // incluso los que se crean después de recargar.
  lista.addEventListener('click', async (e) => {
    const boton = e.target.closest('button[data-accion]')
    if (!boton) return
    const tarjetaEl = boton.closest('.pedido')
    const id = tarjetaEl.dataset.id
    const ticket = tarjetaEl.dataset.ticket
    const accion = boton.dataset.accion
    const pie = tarjetaEl.querySelector('.pedido-pie')
    const confirmar = tarjetaEl.querySelector('.pedido-confirmar')
    avisar(ok, '')

    // confirm() del navegador se bloquea en algunos entornos (apps, celulares),
    // así que la confirmación es un paso dentro de la propia tarjeta.
    if (accion === 'anular' || accion === 'cancelar') {
      pie.hidden = accion === 'anular'
      confirmar.hidden = accion === 'cancelar'
      if (accion === 'anular') confirmar.querySelector('[data-accion=cancelar]').focus()
      return
    }

    boton.disabled = true
    if (accion === 'confirmar-anular') {
      // cancel_order marca anulado y devuelve el stock en una sola operación.
      const { error: err } = await supabase.rpc('cancel_order', { p_order_id: id })
      if (err) avisar(error, `No se pudo anular el pedido #${ticket}. Revisá la conexión e intentá de nuevo.`)
      else avisar(ok, `Pedido #${ticket} anulado. El stock volvió a la caja.`)
    } else {
      const { error: err } = await supabase
        .from('orders').update({ status: boton.dataset.estado }).eq('id', id)
      if (err) avisar(error, `No se pudo actualizar el pedido #${ticket}. Revisá la conexión e intentá de nuevo.`)
      else avisar(ok, `Pedido #${ticket}: ${ETIQUETA[boton.dataset.estado]}.`)
    }
    await cargar()
  })

  await cargar()

  // Se actualiza solo cada 30 s, por si toman pedidos desde otro celular.
  // Cuando se cambia de pantalla, la lista sale del documento y el reloj se apaga.
  const reloj = setInterval(() => {
    if (!lista.isConnected) return clearInterval(reloj)
    if (!lista.querySelector('.pedido-confirmar:not([hidden])')) cargar()
  }, 30000)
}
