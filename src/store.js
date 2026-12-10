// Datos del día + acciones contra Supabase. Todas las pantallas operativas
// (Panel, Salón, Cocina, Caja) leen de acá, así que se mantienen sincronizadas.
import { supabase } from './supabase.js'
import { hoyAsuncion } from './ui.js'

// Mesas y puestos de cobro. Para sumar una mesa alcanza con agregarla acá.
// Delivery y pedidos para retirar no son mesas: cada uno es su propia cuenta (apartado Delivery).
export const TABLES = ['Mesa 1', 'Mesa 2', 'Mesa 3', 'Mesa 4', 'Mesa 5', 'Mesa 6', 'Mesa 7', 'Mesa 8', 'Mesa 9', 'Mesa 10', 'Barra']
export const METHODS = ['Efectivo', 'Transferencia', 'Tarjeta']
const A_DB = { Efectivo: 'efectivo', Transferencia: 'transferencia', Tarjeta: 'tarjeta' }
const DE_DB = { efectivo: 'Efectivo', transferencia: 'Transferencia', tarjeta: 'Tarjeta' }
export const KIND_ORDER = { plato: 0, bebida: 1, postre: 2 }

export const bus = new EventTarget()
export const D = { menu: [], catalogo: [], stock: {}, orders: [], day: '', cargado: false, error: null }
let ultimo = ''

// Si falta aplicar la migración SQL, lo decimos claro en lugar de romper.
function describirError(err) {
  const t = `${err?.message || ''} ${err?.details || ''}`
  if (/order_payments|table_name|paid_at|guarnicion|delivery_address|dispatched_at|crear_pedido_cliente|schema cache|does not exist/i.test(t)) {
    return 'Falta aplicar la actualización de la base de datos (las migraciones de supabase/migrations/). Pegalas en el SQL Editor de Supabase y recargá.'
  }
  if (/failed to fetch|networkerror|load failed/i.test(t)) return 'No hay conexión con la base. Revisá internet.'
  if (/jwt/i.test(t)) return 'Tu sesión venció. Tocá Salir y volvé a entrar.'
  return 'No se pudieron cargar los datos: ' + (err?.message || 'error desconocido')
}

// Trae stock y pedidos del día. Devuelve true si algo cambió.
export async function cargar() {
  const hoy = hoyAsuncion()
  const [st, od, cat] = await Promise.all([
    supabase.from('daily_stock').select('item_id, qty_initial, qty_sold, menu_items(*)').eq('stock_date', hoy),
    supabase
      .from('orders')
      .select('*, order_items(item_id, qty, unit_price, guarnicion, menu_items(name, kind)), order_payments(method, amount, received, change, created_at)')
      .eq('order_date', hoy)
      .order('ticket_no'),
    supabase.from('menu_items').select('*').order('name'),
  ])
  const err = st.error || od.error || cat.error
  if (err) {
    D.error = describirError(err)
    bus.dispatchEvent(new Event('datos'))
    return false
  }
  D.error = null
  D.day = hoy
  D.menu = st.data
    .filter((s) => s.menu_items)
    .map((s) => ({ id: s.item_id, kind: s.menu_items.kind, name: s.menu_items.name, price: s.menu_items.price, active: s.menu_items.active }))
  D.catalogo = cat.data
  D.stock = Object.fromEntries(st.data.map((s) => [s.item_id, { init: s.qty_initial, sold: s.qty_sold }]))
  D.orders = od.data.map((o) => {
    const pays = (o.order_payments || []).map((p) => ({
      method: DE_DB[p.method], amount: p.amount, change: p.change || 0, ts: Date.parse(p.created_at),
    }))
    const paidAt = o.paid_at ? Date.parse(o.paid_at) : null
    // Pedidos viejos cobrados al crearse no tienen filas de cobro: las deducimos.
    if (paidAt && !pays.length && DE_DB[o.payment_method]) {
      pays.push({ method: DE_DB[o.payment_method], amount: o.total, change: 0, ts: paidAt })
    }
    // Sin mesa: delivery, para retirar o pedido viejo. Cada uno es su propia cuenta.
    const entrega = o.table_name ? null : o.channel === 'delivery' ? 'delivery' : o.channel === 'vianda' ? 'retiro' : null
    const etiqueta = entrega === 'delivery' ? 'Delivery' : entrega === 'retiro' ? 'Para llevar' : 'Pedido'
    return {
      id: o.id, no: o.ticket_no, table: o.table_name || `${etiqueta} #${o.ticket_no}`,
      entrega, web: o.source === 'web', phone: o.customer_phone || '', address: o.delivery_address || '',
      dispatchedAt: o.dispatched_at ? Date.parse(o.dispatched_at) : null,
      deliveredAt: o.delivered_at ? Date.parse(o.delivered_at) : null,
      status: o.status, paid: !!paidAt, paidAt, createdAt: Date.parse(o.created_at),
      note: o.notes || '', total: o.total, channel: o.channel, customer: o.customer_name,
      invoice: o.invoice_no || '', ruc: o.customer_ruc || '', razon: o.customer_razon || '', pays,
      items: (o.order_items || []).map((i) => ({
        id: i.item_id, name: i.menu_items?.name ?? 'Plato', kind: i.menu_items?.kind ?? 'plato',
        price: i.unit_price, qty: i.qty, guarn: i.guarnicion,
      })),
    }
  })
  D.cargado = true
  const firma = JSON.stringify([D.menu, D.catalogo, D.stock, D.orders])
  const cambio = firma !== ultimo
  ultimo = firma
  if (cambio) bus.dispatchEvent(new Event('datos'))
  return cambio
}

// ---- Consultas derivadas ----
export const item = (id) => D.menu.find((x) => x.id === id)
export const avail = (id) => { const s = D.stock[id]; return s ? s.init - s.sold : 0 }
export const hoy = (kind) =>
  D.menu.filter((m) => m.active && m.kind === kind && D.stock[m.id] && (kind !== 'guarnicion' || D.stock[m.id].init > 0))
export const openOrders = (t) => D.orders.filter((o) => o.table === t && !o.paid && o.status !== 'anulado')
export const paidOn = (o) => o.pays.reduce((a, p) => a + p.amount, 0)
export const acctTotal = (t) => openOrders(t).reduce((a, o) => a + o.total, 0)
export const acctPaid = (t) => openOrders(t).reduce((a, o) => a + paidOn(o), 0)
export const remaining = (t) => acctTotal(t) - acctPaid(t)
export function accounts() {
  const abiertas = new Set(D.orders.filter((o) => !o.paid && o.status !== 'anulado').map((o) => o.table))
  const orden = (t) => { const i = TABLES.indexOf(t); return i < 0 ? 999 : i }
  return [...abiertas].sort((a, b) => orden(a) - orden(b) || a.localeCompare(b))
}
export function acctItems(t) {
  const map = {}
  openOrders(t).forEach((o) => o.items.forEach((i) => {
    const k = i.id + '|' + (i.guarn || '')
    map[k] = map[k] || { id: i.id, name: i.name, kind: i.kind, guarn: i.guarn, price: i.price, qty: 0 }
    map[k].qty += i.qty
  }))
  return Object.values(map).sort((a, b) => (KIND_ORDER[a.kind] ?? 9) - (KIND_ORDER[b.kind] ?? 9))
}
export function tstate(t) {
  const os = openOrders(t)
  if (!os.length) return { k: 'libre', l: 'Libre' }
  if (os.every((o) => o.status === 'entregado')) return { k: 'cobrar', l: 'Para cobrar' }
  if (os.some((o) => o.status === 'listo')) return { k: 'listo', l: 'Listo para servir' }
  return { k: 'cocina', l: 'En cocina' }
}
// Arma el comprobante de uno o varios pedidos (para mostrar e imprimir).
export function comprobante(ids) {
  const os = D.orders.filter((o) => ids.includes(o.id)).sort((a, b) => a.no - b.no)
  if (!os.length) return null
  const map = {}
  os.forEach((o) => o.items.forEach((i) => {
    const k = i.id + '|' + (i.guarn || '')
    map[k] = map[k] || { ...i, qty: 0 }
    map[k].qty += i.qty
  }))
  const pays = os.flatMap((o) => o.pays)
  const resumen = {}
  pays.forEach((p) => {
    resumen[p.method] = resumen[p.method] || { method: p.method, amount: 0, change: 0 }
    resumen[p.method].amount += p.amount
    resumen[p.method].change += p.change
  })
  return {
    ids: os.map((o) => o.id), no: os.map((o) => o.no).join(' · '), table: os[0].table,
    items: Object.values(map).sort((a, b) => (KIND_ORDER[a.kind] ?? 9) - (KIND_ORDER[b.kind] ?? 9)),
    total: os.reduce((a, o) => a + o.total, 0), pays: Object.values(resumen),
    ts: Math.max(...os.map((o) => o.paidAt || o.createdAt)),
    invoice: os[0].invoice, ruc: os[0].ruc, razon: os[0].razon,
  }
}

// ---- Acciones ----
const MENSAJES = [
  ['Sin stock suficiente', 'No alcanza el stock de alguno de los ítems. Actualizá y revisá las cantidades.'],
  ['Plato inexistente o inactivo', 'Alguno de los ítems ya no está disponible.'],
  ['Guarnición no disponible hoy', 'Esa guarnición ya no está disponible hoy.'],
  ['El monto supera lo que falta cobrar', 'El monto supera lo que falta cobrar.'],
  ['No autorizado', 'Tu sesión venció. Tocá Salir y volvé a entrar.'],
  ['Falta el nombre', 'Escribí el nombre del cliente.'],
  ['Teléfono inválido', 'Revisá el teléfono del cliente.'],
  ['Falta la dirección', 'Para delivery hace falta la dirección.'],
]
export function traducir(err) {
  const msg = err?.message || ''
  const hit = MENSAJES.find(([k]) => msg.includes(k))
  if (hit) return hit[1]
  if (err?.code === 'PGRST202' || /could not find the function/i.test(msg)) return describirError({ message: 'does not exist' })
  if (/failed to fetch|networkerror|load failed/i.test(msg)) return 'No hay conexión. Revisá internet e intentá de nuevo.'
  return 'No se pudo completar la operación: ' + msg
}

export async function enviarPedido(mesa, carrito, nota) {
  const items = carrito.map((l) => ({ item_id: l.id, qty: l.qty, guarnicion_id: l.guarnId || null }))
  const { data, error } = await supabase.rpc('create_order_mesa', { p_table: mesa, p_notes: nota || null, p_items: items })
  if (error) throw error
  await cargar()
  return data
}
// ---- Menú del día ----
// Porciones de hoy. Nunca menos de lo ya vendido (la base lo impide igual).
export async function guardarStock(lista) {
  const items = lista.map(({ id, qty }) => ({ item_id: id, qty: Math.max(qty, D.stock[id]?.sold || 0) }))
  if (!items.length) return
  const { error } = await supabase.rpc('set_daily_stock', { p_items: items, p_date: hoyAsuncion() })
  if (error) throw error
  await cargar()
}
// Último día anterior a hoy con porciones cargadas.
export async function stockAnterior() {
  const { data, error } = await supabase.from('daily_stock')
    .select('stock_date, item_id, qty_initial').lt('stock_date', hoyAsuncion())
    .order('stock_date', { ascending: false }).limit(300)
  if (error) throw error
  if (!data.length) return []
  const dia = data[0].stock_date
  return data.filter((r) => r.stock_date === dia)
}
const CATEGORIA = { plato: 'Platos', guarnicion: 'Guarniciones', bebida: 'Bebidas', postre: 'Postres' }
export async function guardarItem(id, campos) {
  const datos = { ...campos }
  if (datos.kind) datos.category = CATEGORIA[datos.kind]
  const { error } = id
    ? await supabase.from('menu_items').update(datos).eq('id', id)
    : await supabase.from('menu_items').insert({ ...datos, active: true })
  if (error) throw error
  await cargar()
}

// Delivery o para llevar (también lo usa la web, sin sesión).
export async function enviarPedidoCliente(cliente, carrito, nota) {
  const items = carrito.map((l) => ({ item_id: l.id, qty: l.qty, guarnicion_id: l.guarnId || null }))
  const { data, error } = await supabase.rpc('crear_pedido_cliente', {
    p_nombre: cliente.nombre.trim(), p_telefono: cliente.tel.trim(), p_entrega: cliente.entrega,
    p_direccion: cliente.entrega === 'delivery' ? cliente.dir : null, p_notas: nota || null, p_items: items,
  })
  if (error) throw error
  await cargar()
  return data
}
// Salió con el repartidor: también sale de la cocina.
export async function despachar(id) {
  const { error } = await supabase.from('orders').update({ dispatched_at: new Date().toISOString(), status: 'entregado' }).eq('id', id)
  if (error) throw error
  await cargar()
}
// El cliente lo recibió (delivery) o lo retiró (retiro).
export async function marcarRecibido(id) {
  const { error } = await supabase.from('orders').update({ delivered_at: new Date().toISOString(), status: 'entregado' }).eq('id', id)
  if (error) throw error
  await cargar()
}
export async function cambiarEstado(id, estado) {
  const { error } = await supabase.from('orders').update({ status: estado }).eq('id', id)
  if (error) throw error
  await cargar()
}
export async function anularPedido(id) {
  const { error } = await supabase.rpc('cancel_order', { p_order_id: id })
  if (error) throw error
  await cargar()
}
export async function cobrar(mesa, metodo, monto, recibido) {
  const ids = openOrders(mesa).map((o) => o.id)
  const { data, error } = await supabase.rpc('pay_orders', {
    p_order_ids: ids, p_method: A_DB[metodo], p_amount: monto, p_received: recibido || null,
  })
  if (error) throw error
  await cargar()
  return { ...data, ids }
}
export async function guardarFactura(ids, { invoice, ruc, razon }) {
  const { error } = await supabase.from('orders')
    .update({ invoice_no: invoice || null, customer_ruc: ruc || null, customer_razon: razon || null })
    .in('id', ids)
  if (error) throw error
  await cargar()
}
