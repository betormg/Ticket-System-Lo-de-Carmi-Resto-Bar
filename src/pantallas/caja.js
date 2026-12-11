// Pantalla de Caja: platos de hoy + pedido con total siempre a la vista.
// Celular: barra fija "Cobrar" abajo que abre una hoja con el pedido.
// Compu (1024 px o más): dos columnas, el pedido queda fijo a la derecha (lo hace el CSS).
import { supabase } from '../supabase.js'
import { formatearGs, escaparHtml, horaCorta, CANAL, PAGO, ICONO } from '../utils.js'
import { hoyAsuncion } from './stock.js'

// Orden del negocio: primero los platos, después postres y bebidas (no alfabético).
const ORDEN_TIPO = { plato: 0, postre: 1, bebida: 2 }

// Opciones de un toque (radio buttons con forma de chip).
function chips(nombre, opciones, marcado) {
  return Object.entries(opciones).map(([valor, texto]) => `
    <label class="chip"><input type="radio" name="${nombre}" value="${valor}" ${valor === marcado ? 'checked' : ''}>
    <span>${texto}</span></label>`).join('')
}

export async function mostrarCaja(contenedor) {
  const fecha = new Date().toLocaleDateString('es-PY', {
    timeZone: 'America/Asuncion', weekday: 'long', day: 'numeric', month: 'numeric',
  })
  contenedor.innerHTML = `
    <section class="pantalla pantalla-caja">
      <header class="cab">
        <h2>Caja</h2>
        <p class="cab-sub">${fecha.charAt(0).toUpperCase() + fecha.slice(1)}</p>
      </header>
      <div class="caja-grid">
        <div>
        <input class="campo caja-buscar" type="search" placeholder="Buscar plato…  ( / )" aria-label="Buscar plato" autocomplete="off" />
        <div class="caja-platos">Cargando…</div>
        </div>
        <aside class="caja-panel" aria-labelledby="titulo-pedido">
          <div class="hoja-asa"></div>
          <div class="caja-panel-cab">
            <h3 id="titulo-pedido" tabindex="-1">Pedido</h3>
            <button type="button" class="btn-texto caja-cerrar">Seguir eligiendo</button>
          </div>
          <div class="caja-carrito"></div>
          <form class="caja-form" novalidate>
            <fieldset class="chips"><legend>Canal</legend>${chips('canal', CANAL, 'local')}</fieldset>
            <fieldset class="chips"><legend>Pago</legend>${chips('pago', PAGO, 'efectivo')}</fieldset>
            <button type="button" class="btn-texto btn-texto-marca caja-mas" aria-expanded="false">+ Datos del cliente y nota</button>
            <div class="caja-extra" hidden>
              <label>Nombre<input class="campo" name="nombre" type="text" autocomplete="off" /></label>
              <label>Teléfono (para mandar el ticket por WhatsApp)<input class="campo" name="telefono" type="tel" inputmode="tel" autocomplete="off" /></label>
              <label>Nota<input class="campo" name="nota" type="text" autocomplete="off" placeholder="Ej.: sin cebolla" /></label>
            </div>
            <p class="login-error" role="alert" hidden></p>
            <button type="submit" class="btn-grande">Confirmar</button>
          </form>
        </aside>
      </div>
      <button type="button" class="barra-cobrar" hidden>
        <span class="barra-cobrar-info" aria-live="polite"><small></small><strong class="monto"></strong></span>
        <span class="barra-cobrar-accion">Cobrar ${ICONO.flecha}</span>
      </button>
      <div class="velo caja-velo" hidden></div>
    </section>
  `
  const seccion = contenedor.querySelector('.pantalla-caja')
  const zonaPlatos = contenedor.querySelector('.caja-platos')
  const zonaCarrito = contenedor.querySelector('.caja-carrito')
  const panel = contenedor.querySelector('.caja-panel')
  const velo = contenedor.querySelector('.caja-velo')
  const barra = contenedor.querySelector('.barra-cobrar')
  const form = contenedor.querySelector('.caja-form')
  const extra = form.querySelector('.caja-extra')
  const btnMas = form.querySelector('.caja-mas')
  const error = form.querySelector('.login-error')
  const btnConfirmar = form.querySelector('[type=submit]')

  // Estado: platos de hoy (con su disponible) y carrito (item_id -> cantidad).
  // Un Map mantiene el orden en que se agregaron los platos.
  let platos = []
  const carrito = new Map()

  async function cargar() {
    // Leemos daily_stock con join a menu_items (v_stock_hoy no trae item_id).
    const { data, error } = await supabase
      .from('daily_stock')
      .select('*, menu_items(*)')
      .eq('stock_date', hoyAsuncion())
    if (error) {
      zonaPlatos.textContent = 'No se pudo cargar el menú de hoy. Revisá la conexión.'
      return
    }
    platos = data
      // Las guarniciones del día también tienen fila en daily_stock, pero no se venden solas.
      .filter((s) => s.menu_items?.active && s.menu_items.kind !== 'guarnicion')
      .map((s) => ({
        id: s.item_id,
        nombre: s.menu_items.name,
        categoria: s.menu_items.category,
        tipo: ORDEN_TIPO[s.menu_items.kind] ?? 1,
        precio: s.menu_items.price,
        inicial: s.qty_initial,
        disponible: s.qty_initial - s.qty_sold,
      }))
      // Dentro de cada categoría, los agotados van al final (no estorban arriba).
      .sort((a, b) => a.tipo - b.tipo || a.categoria.localeCompare(b.categoria)
        || (a.disponible <= 0) - (b.disponible <= 0) || a.nombre.localeCompare(b.nombre))
    // Si el stock cambió (otro pedido desde otra compu), ajustamos el carrito sin borrarlo.
    for (const [id, cant] of carrito) {
      const p = platos.find((x) => x.id === id)
      if (!p || p.disponible <= 0) carrito.delete(id)
      else if (cant > p.disponible) carrito.set(id, p.disponible)
    }
    if (!platos.length) {
      zonaPlatos.textContent = 'No hay platos con stock cargado para hoy. Cargalo en Stock.'
      dibujarCarrito()
      return
    }
    dibujar()
  }

  function dibujar() {
    // Agrupamos por categoría (ya vienen ordenados).
    const grupos = new Map()
    for (const p of platos) {
      if (!grupos.has(p.categoria)) grupos.set(p.categoria, [])
      grupos.get(p.categoria).push(p)
    }
    zonaPlatos.innerHTML = [...grupos].map(([cat, items]) => `
      <h3 class="menu-cat">${escaparHtml(cat)}</h3>
      <div class="caja-grupo">
      ${items.map((p) => {
        const cant = carrito.get(p.id) || 0
        const agotado = p.disponible <= 0
        const quedan = p.disponible - cant // baja a medida que se suma al pedido
        const nombre = escaparHtml(p.nombre)
        return `
          <div class="menu-plato${agotado ? ' agotado' : ''}${cant ? ' elegido' : ''}">
            <span class="menu-plato-info">
              <strong>${nombre}</strong>
              <span>${agotado
                ? `Agotado · se vendieron las ${p.inicial}`
                : `${formatearGs(p.precio)} · ${quedan ? `quedan ${quedan}` : 'no quedan más'}`}</span>
            </span>
            ${agotado ? '' : `
            <button type="button" class="btn-cant menos" data-id="${p.id}" data-delta="-1"
              aria-label="Quitar un ${nombre}" ${cant === 0 ? 'disabled' : ''}>−</button>
            <span class="cant" aria-label="${cant} en el pedido">${cant}</span>
            <button type="button" class="btn-cant" data-id="${p.id}" data-delta="1"
              aria-label="Agregar un ${nombre}" ${quedan <= 0 ? 'disabled' : ''}>+</button>`}
          </div>`
      }).join('')}
      </div>
    `).join('')
    filtrar()
    dibujarCarrito()
  }

  // Buscador: esconde los platos que no coinciden (y los títulos que quedan vacíos).
  // Sin tildes ni mayúsculas, así "pure" encuentra "Puré".
  const buscar = contenedor.querySelector('.caja-buscar')
  const normalizar = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  function filtrar() {
    const texto = normalizar(buscar.value.trim())
    zonaPlatos.querySelectorAll('.caja-grupo').forEach((grupo) => {
      let visibles = 0
      grupo.querySelectorAll('.menu-plato').forEach((fila) => {
        const coincide = normalizar(fila.querySelector('strong').textContent).includes(texto)
        fila.hidden = !coincide
        if (coincide) visibles++
      })
      grupo.hidden = !visibles
      grupo.previousElementSibling.hidden = !visibles // el título de la categoría
    })
  }
  buscar.addEventListener('input', filtrar)
  // Atajo de teclado: "/" va al buscador (si no se está escribiendo en otro campo).
  function atajo(e) {
    if (!buscar.isConnected) return document.removeEventListener('keydown', atajo)
    if (e.key === '/' && !e.target.closest('input, textarea, select')) {
      e.preventDefault()
      buscar.focus()
    }
  }
  document.addEventListener('keydown', atajo)

  function lineasDelCarrito() {
    return [...carrito].map(([id, cant]) => {
      const p = platos.find((x) => x.id === id)
      return { id, nombre: p.nombre, cant, precio: p.precio, subtotal: p.precio * cant }
    })
  }

  function dibujarCarrito() {
    const lineas = lineasDelCarrito()
    const total = lineas.reduce((suma, l) => suma + l.subtotal, 0)
    const items = lineas.reduce((suma, l) => suma + l.cant, 0)
    zonaCarrito.innerHTML = lineas.length ? `
      ${lineas.map((l) => `
        <div class="carrito-linea">
          <span>${l.cant} × ${escaparHtml(l.nombre)}</span>
          <span>${l.subtotal.toLocaleString('es-PY')}</span>
        </div>`).join('')}
      <div class="carrito-total"><span>Total</span><span>${formatearGs(total)}</span></div>`
      : '<p class="carrito-vacio">Elegí platos para armar el pedido.</p>'
    form.hidden = !lineas.length
    seccion.classList.toggle('con-carrito', lineas.length > 0)
    barra.hidden = !lineas.length
    barra.querySelector('small').textContent = `${items} ${items === 1 ? 'ítem' : 'ítems'}`
    barra.querySelector('strong').textContent = formatearGs(total)
    btnConfirmar.textContent = `Confirmar · ${formatearGs(total)}`
    if (!lineas.length) abrirPanel(false)
  }

  // Hoja del pedido (solo celular; en la compu el CSS la deja siempre visible).
  function abrirPanel(abrir) {
    panel.classList.toggle('abierta', abrir)
    velo.hidden = !abrir
    if (abrir) panel.querySelector('h3').focus({ preventScroll: true })
  }
  barra.addEventListener('click', () => abrirPanel(true))
  velo.addEventListener('click', () => abrirPanel(false))
  panel.querySelector('.caja-cerrar').addEventListener('click', () => abrirPanel(false))
  seccion.addEventListener('keydown', (e) => { if (e.key === 'Escape') abrirPanel(false) })

  // Datos del cliente: escondidos; se abren solos si es delivery.
  function mostrarExtra(mostrar) {
    extra.hidden = !mostrar
    btnMas.hidden = mostrar
    btnMas.setAttribute('aria-expanded', String(mostrar))
  }
  btnMas.addEventListener('click', () => { mostrarExtra(true); form.nombre.focus() })
  form.addEventListener('change', (e) => {
    if (e.target.name === 'canal' && e.target.value === 'delivery') mostrarExtra(true)
  })

  // Un solo listener para todos los botones − / + (delegación de eventos).
  zonaPlatos.addEventListener('click', (e) => {
    const btn = e.target.closest('.btn-cant')
    if (!btn) return
    const p = platos.find((x) => x.id === btn.dataset.id)
    // Nunca dejamos pasar del disponible ni bajar de 0.
    const nueva = Math.min(p.disponible, Math.max(0, (carrito.get(p.id) || 0) + Number(btn.dataset.delta)))
    if (nueva === 0) carrito.delete(p.id)
    else carrito.set(p.id, nueva)
    dibujar()
    // Al redibujar se pierde el foco: lo devolvemos al mismo botón (para teclado).
    zonaPlatos.querySelector(`.btn-cant[data-id="${p.id}"][data-delta="${btn.dataset.delta}"]`)?.focus()
  })

  // Traduce los errores de la base a mensajes claros para quien atiende.
  function traducirError(err) {
    const msg = err.message || ''
    if (msg.includes('Sin stock suficiente')) return 'No alcanzaba el stock de algún plato. Ya ajustamos las cantidades: revisá el pedido y confirmá de nuevo.'
    if (msg.includes('Plato inexistente o inactivo')) return 'Algún plato ya no está disponible y lo sacamos del pedido. Revisalo y confirmá de nuevo.'
    if (msg.includes('No autorizado')) return 'Tu sesión venció. Volvé a iniciar sesión.'
    return 'No se pudo confirmar el pedido. Revisá la conexión e intentá de nuevo.'
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    if (!carrito.size) return
    error.hidden = true
    btnConfirmar.disabled = true // evita doble toque = pedido duplicado

    const datos = new FormData(form)
    const lineas = lineasDelCarrito()
    const { data: pedido, error: err } = await supabase.rpc('create_order', {
      p_channel: datos.get('canal'),
      p_customer_name: datos.get('nombre').trim() || null,
      p_customer_phone: datos.get('telefono').trim() || null,
      p_payment: datos.get('pago'),
      p_notes: datos.get('nota').trim() || null,
      p_items: lineas.map((l) => ({ item_id: l.id, qty: l.cant })),
    })
    btnConfirmar.disabled = false

    if (err) {
      // El carrito NO se borra: recargamos el stock y ajustamos solo lo que no alcanza.
      if (/Sin stock|inexistente/.test(err.message || '')) await cargar()
      error.textContent = traducirError(err)
      error.hidden = false
      return
    }
    mostrarTicket(pedido, lineas)
  })

  // Ticket digital: reemplaza la pantalla hasta que se arma un pedido nuevo.
  function mostrarTicket(pedido, lineas) {
    const hora = horaCorta(pedido.created_at)
    const pago = PAGO[pedido.payment_method] || pedido.payment_method
    const canal = CANAL[pedido.channel] || pedido.channel
    const resumen = [
      `Lo de Carmi - Pedido N° ${pedido.ticket_no}`,
      ...lineas.map((l) => `${l.cant} x ${l.nombre} - ${formatearGs(l.subtotal)}`),
      `Total: ${formatearGs(pedido.total)}`,
      `Pago: ${pago}`,
      '¡Gracias!',
    ].join('\n')

    // wa.me pide el número solo con dígitos y con código de país.
    // Si lo escribieron como 0981123456, lo pasamos a 595981123456 (Paraguay).
    let tel = (pedido.customer_phone || '').replace(/\D/g, '')
    if (tel.startsWith('0')) tel = '595' + tel.slice(1)

    contenedor.innerHTML = `
      <section class="pantalla">
        <div class="ticket-ok">
          <span class="ticket-check">${ICONO.check}</span>
          <h2 tabindex="-1">Pedido N° ${pedido.ticket_no}</h2>
          <p class="ticket-estado" role="status">Confirmado${hora ? ` · ${hora}` : ''}</p>
        </div>
        <div class="ticket">
          <p class="ticket-meta">${escaparHtml(canal)} · ${escaparHtml(pago)}${pedido.customer_name ? ` · ${escaparHtml(pedido.customer_name)}` : ''}</p>
          ${lineas.map((l) => `
            <div class="carrito-linea">
              <span>${l.cant} × ${escaparHtml(l.nombre)}</span>
              <span>${l.subtotal.toLocaleString('es-PY')}</span>
            </div>`).join('')}
          <div class="carrito-total"><span>Total</span><span>${formatearGs(pedido.total)}</span></div>
          ${pedido.notes ? `<p class="ticket-meta">Nota: ${escaparHtml(pedido.notes)}</p>` : ''}
        </div>
        <div class="ticket-acciones">
          <button type="button" class="btn-grande btn-nuevo">Nuevo pedido</button>
          ${tel ? `<a class="btn-grande btn-sec" target="_blank" rel="noopener"
            href="https://wa.me/${tel}?text=${encodeURIComponent(resumen)}">Enviar por WhatsApp</a>` : ''}
        </div>
      </section>
    `
    // Antes el ticket quedaba abajo de la pantalla: subimos y llevamos el foco al título.
    window.scrollTo(0, 0)
    contenedor.querySelector('.ticket-ok h2').focus({ preventScroll: true })
    contenedor.querySelector('.btn-nuevo').addEventListener('click', () => mostrarCaja(contenedor))
  }

  await cargar()
}
