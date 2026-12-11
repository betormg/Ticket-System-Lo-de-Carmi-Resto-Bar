// Pantalla de Stock del día: cargar las porciones de cada plato activo y tildar las guarniciones de hoy.
// Todo se guarda junto con set_daily_stock (una sola llamada).
// Una guarnición "de hoy" es una fila de daily_stock de hoy con cantidad 1; destildada queda en 0.
// Como la fila lleva fecha, al día siguiente arrancan todas destildadas.
import { supabase } from '../supabase.js'
import { formatearGs, escaparHtml } from '../utils.js'

// Fecha de hoy en Asunción como "AAAA-MM-DD". El locale 'sv-SE' da justo ese
// formato, y timeZone evita que a la noche "hoy" cambie según la hora del celular.
export function hoyAsuncion() {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Asuncion' })
}

// "2026-12-08" -> "lunes 8/12"
function diaCorto(fecha) {
  const d = new Date(`${fecha}T12:00:00Z`)
  return d.toLocaleDateString('es-PY', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'numeric' })
}

export async function mostrarStock(contenedor) {
  contenedor.innerHTML = `
    <section class="pantalla">
      <header class="cab">
        <h2>Stock de hoy</h2>
        <p class="cab-sub">Cargá las porciones a la mañana. Vacío = ese plato no se vende hoy.</p>
      </header>
      <button type="button" class="btn-grande btn-sec stock-copiar" disabled>Copiar del último día</button>
      <form class="stock-form" novalidate>
        <div class="stock-lista">Cargando…</div>
        <div class="stock-barra">
          <p class="login-error" role="alert" hidden></p>
          <p class="aviso-ok" role="status" hidden></p>
          <button type="submit" class="btn-grande" disabled>Guardar stock</button>
        </div>
      </form>
    </section>
  `

  const form = contenedor.querySelector('.stock-form')
  const lista = contenedor.querySelector('.stock-lista')
  const error = contenedor.querySelector('.login-error')
  const ok = contenedor.querySelector('.aviso-ok')
  const btn = form.querySelector('[type=submit]')
  const btnCopiar = contenedor.querySelector('.stock-copiar')

  function mostrarMensaje(el, texto) {
    error.hidden = true
    ok.hidden = true
    el.textContent = texto
    el.hidden = !texto
  }

  // Texto debajo del nombre: cuánto queda, sin tener que restar de cabeza.
  function detalle(input) {
    const vendidas = Number(input.dataset.vendidas || 0)
    const valor = input.value.trim()
    if (valor === '') return 'sin cargar · no se vende hoy'
    const inicial = Number(valor)
    const quedan = inicial - vendidas
    if (inicial > 0 && quedan <= 0) return `Agotado · 0 de ${inicial}`
    return `quedan ${Math.max(quedan, 0)} de ${inicial}`
  }

  function actualizarFila(input) {
    const fila = input.closest('.menu-plato')
    fila.querySelector('.stock-detalle').textContent = detalle(input)
    const agotado = input.value.trim() !== '' && Number(input.value) > 0 && Number(input.value) <= Number(input.dataset.vendidas || 0)
    fila.classList.toggle('agotado', agotado)
    fila.querySelector('[data-paso="-1"]').disabled = input.value.trim() === '' || Number(input.value) <= Number(input.min)
  }

  async function cargar() {
    const hoy = hoyAsuncion()
    // Pedimos platos activos y el stock de hoy en paralelo.
    const [platosRes, stockRes] = await Promise.all([
      supabase.from('menu_items').select('*').eq('active', true).order('category').order('name'),
      supabase.from('daily_stock').select('item_id, qty_initial, qty_sold').eq('stock_date', hoy),
    ])
    if (platosRes.error || stockRes.error) {
      lista.textContent = 'No se pudo cargar el stock. Revisá la conexión.'
      return
    }
    // Las guarniciones no llevan porciones: van aparte, como botones para tildar.
    // Mismo orden que la Caja: platos, después postres y bebidas.
    const ORDEN = { plato: 0, postre: 1, bebida: 2 }
    const platos = platosRes.data.filter((p) => p.kind !== 'guarnicion')
      .sort((a, b) => (ORDEN[a.kind] ?? 1) - (ORDEN[b.kind] ?? 1))
    const guarniciones = platosRes.data.filter((p) => p.kind === 'guarnicion')
    if (!platos.length && !guarniciones.length) {
      lista.textContent = 'No hay platos activos. Cargalos primero en Menú.'
      return
    }
    // Mapa item_id -> fila de stock, para precargar los valores en O(1).
    const stock = new Map(stockRes.data.map((s) => [s.item_id, s]))

    const grupos = new Map()
    for (const p of platos) {
      if (!grupos.has(p.category)) grupos.set(p.category, [])
      grupos.get(p.category).push(p)
    }

    lista.innerHTML = [...grupos].map(([cat, items]) => `
      <h3 class="menu-cat">${escaparHtml(cat)} · porciones</h3>
      ${items.map((p) => {
        const s = stock.get(p.id)
        const nombre = escaparHtml(p.name)
        return `
          <div class="menu-plato stock-fila">
            <span class="menu-plato-info">
              <strong id="st-${p.id}">${nombre}</strong>
              <span class="stock-detalle"></span>
            </span>
            <span class="stock-cant">
              <button type="button" class="btn-cant menos" data-paso="-1" aria-label="Una porción menos de ${nombre}">−</button>
              <input type="number" inputmode="numeric" min="${s ? s.qty_sold : 0}" step="1"
                data-id="${p.id}" data-vendidas="${s ? s.qty_sold : 0}" value="${s ? s.qty_initial : ''}"
                placeholder="—" aria-labelledby="st-${p.id}" />
              <button type="button" class="btn-cant" data-paso="1" aria-label="Una porción más de ${nombre}">+</button>
            </span>
          </div>`
      }).join('')}
    `).join('') + `
      <h3 class="menu-cat">Guarniciones de hoy</h3>
      <p class="menu-ayuda">Tocá las que hay hoy: la web las ofrece con todos los platos. Mañana arrancan sin marcar.</p>
      <div class="chips">
      ${guarniciones.map((g) => {
        const s = stock.get(g.id)
        return `
          <label class="chip"><input type="checkbox" data-guarnicion="${g.id}" data-cargada="${s ? 'si' : ''}" ${s?.qty_initial > 0 ? 'checked' : ''} />
          <span>${escaparHtml(g.name)}${g.price > 0 ? ` +${formatearGs(g.price)}` : ''}${g.show_on_web === false ? ' (no se ve en la web)' : ''}</span></label>`
      }).join('') || '<p class="menu-ayuda">No hay guarniciones activas. Cargalas en Menú con Tipo: Guarnición.</p>'}
      </div>
    `
    lista.querySelectorAll('input[data-id]').forEach(actualizarFila)
    btn.disabled = false
    btnCopiar.disabled = false
  }

  // − / + y escribir a mano actualizan el "quedan X de Y" al instante.
  lista.addEventListener('click', (e) => {
    const b = e.target.closest('[data-paso]')
    if (!b) return
    const input = b.parentElement.querySelector('input')
    const actual = input.value.trim() === '' ? Number(input.min) - (b.dataset.paso === '1' ? 0 : 1) : Number(input.value)
    const nuevo = Math.max(Number(input.min), actual + Number(b.dataset.paso))
    input.value = String(nuevo)
    actualizarFila(input)
  })
  lista.addEventListener('input', (e) => { if (e.target.matches('input[data-id]')) actualizarFila(e.target) })

  // Copia las porciones del último día con stock (no siempre es ayer: el fin de semana cierra).
  // Solo completa los campos; hay que revisar y tocar Guardar.
  btnCopiar.addEventListener('click', async () => {
    btnCopiar.disabled = true
    const { data, error: err } = await supabase
      .from('daily_stock')
      .select('stock_date, item_id, qty_initial')
      .lt('stock_date', hoyAsuncion())
      .order('stock_date', { ascending: false })
      .limit(300)
    btnCopiar.disabled = false
    if (err) return mostrarMensaje(error, 'No se pudo leer el stock anterior. Revisá la conexión.')
    if (!data.length) return mostrarMensaje(error, 'No hay días anteriores cargados para copiar.')
    const ultimo = data[0].stock_date
    const previo = new Map(data.filter((s) => s.stock_date === ultimo).map((s) => [s.item_id, s.qty_initial]))
    let copiados = 0
    for (const input of lista.querySelectorAll('input[data-id]')) {
      // Solo completa los vacíos: lo que ya se cargó hoy no se pisa.
      if (!previo.has(input.dataset.id) || input.value.trim() !== '') continue
      input.value = String(Math.max(previo.get(input.dataset.id), Number(input.min)))
      actualizarFila(input)
      copiados++
    }
    // Guarniciones: solo si hoy todavía no se marcó ninguna.
    const casillas = [...lista.querySelectorAll('input[data-guarnicion]')]
    if (!casillas.some((c) => c.checked)) {
      for (const c of casillas) c.checked = previo.get(c.dataset.guarnicion) > 0
    }
    mostrarMensaje(ok, copiados
      ? `Se completaron ${copiados} plato${copiados === 1 ? '' : 's'} con lo del ${diaCorto(ultimo)}. Revisá y tocá Guardar.`
      : `No había nada para completar: los platos del ${diaCorto(ultimo)} ya están cargados hoy.`)
  })

  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    const items = []
    for (const input of form.querySelectorAll('input[data-id]')) {
      // Vacío = no se cargó ese plato hoy (queda sin stock y no se puede vender).
      if (input.value.trim() === '') continue
      const qty = Number(input.value)
      if (!Number.isInteger(qty) || qty < 0) {
        return mostrarMensaje(error, 'Las porciones tienen que ser números enteros, 0 o más.')
      }
      if (qty < Number(input.dataset.vendidas)) {
        return mostrarMensaje(error, `No podés cargar menos de lo que ya se vendió (${input.dataset.vendidas}).`)
      }
      items.push({ item_id: input.dataset.id, qty })
    }
    for (const casilla of form.querySelectorAll('input[data-guarnicion]')) {
      // Una destildada solo se manda si ya tenía fila hoy (para ponerla en 0).
      if (!casilla.checked && !casilla.dataset.cargada) continue
      items.push({ item_id: casilla.dataset.guarnicion, qty: casilla.checked ? 1 : 0 })
    }
    if (!items.length) return mostrarMensaje(error, 'Cargá las porciones de algún plato o marcá una guarnición.')

    mostrarMensaje(error, '')
    btn.disabled = true
    const { error: err } = await supabase.rpc('set_daily_stock', {
      p_items: items,
      p_date: hoyAsuncion(),
    })
    btn.disabled = false

    if (err) {
      return mostrarMensaje(error, /fetch|network/i.test(err.message || '')
        ? 'No se pudo guardar: no hay conexión. Intentá de nuevo.'
        : 'No se pudo guardar el stock. Revisá que ningún plato quede con menos de lo ya vendido.')
    }
    await cargar()
    const hora = new Date().toLocaleTimeString('es-PY', { timeZone: 'America/Asuncion', hour: '2-digit', minute: '2-digit', hour12: false })
    mostrarMensaje(ok, `Stock guardado a las ${hora}.`)
  })

  await cargar()
}
