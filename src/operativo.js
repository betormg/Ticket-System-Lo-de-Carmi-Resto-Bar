// Pantallas operativas del local: Panel, Salón (mesas + pedido), Cocina y Caja.
// Todas leen de store.js, que trae todo desde Supabase y se refresca solo.
import { gs, esc, ic, hhmm, mins, contarArriba } from './ui.js'
import {
  D, bus, TABLES, METHODS, KIND_ORDER, cargar, item, avail, hoy, openOrders, paidOn, acctTotal,
  remaining, accounts, acctItems, tstate, comprobante, enviarPedido, cambiarEstado, anularPedido,
  cobrar, guardarFactura, traducir, enviarPedidoCliente, despachar, marcarRecibido,
  guardarStock, stockAnterior, guardarItem,
} from './store.js'

/* ================= Estado de la interfaz ================= */
const leer = (k, d) => { try { return localStorage.getItem(k) ?? d } catch (e) { return d } }
const guardar = (k, v) => { try { localStorage.setItem(k, v) } catch (e) { /* sin storage */ } }
const S = {
  view: 'panel', table: null, cart: [], note: '', cat: 'plato', q: '', cobro: null, method: 'Efectivo',
  amt: '', recv: '', modal: null, toast: null, goalMenu: false, goalv: '', b: null, pos: false, busy: false,
  fac: { invoice: '', ruc: '', razon: '' },
  cli: null, dfil: 'curso', ptab: 'mesas', edit: null,
  goal: parseInt(leer('lc_goal', '1500000'), 10) || 1500000, showGoal: leer('lc_showgoal', '1') !== '0',
}
let raiz = null
let PREV = { view: null, table: null, modal: false, step: null, toast: null }
let toastTimer = null
const $ = (s) => raiz && raiz.querySelector(s)
const pcls = (k) => (k === 'cocina' ? 'en_cocina' : k)

function toast(msg) {
  S.toast = msg
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { S.toast = null; render() }, 2800)
}

/* ================= Vistas ================= */
const TITLES = {
  panel: ['Panel', ''],
  salon: ['Pedidos', 'Mesas, delivery y para llevar'],
  menu: ['Menú del día', 'Qué hay hoy y cuántas porciones'],
  pedido: ['Nuevo pedido', ''],
  cocina: ['Cocina', 'Comandas en curso'],
  caja: ['Caja', 'Cobros y tickets'],
}

function topbar() {
  let [t, sub] = TITLES[S.view]
  if (S.view === 'pedido') { t = S.cli ? (S.cli.entrega === 'delivery' ? 'Nuevo delivery' : 'Nuevo para llevar') : S.table; sub = S.cli ? 'Datos del cliente, platos y enviá a cocina' : 'Nuevo pedido · sumá platos y enviá a cocina' }
  if (S.view === 'panel') {
    const d = new Date()
    try { sub = d.toLocaleDateString('es-PY', { weekday: 'long', day: 'numeric', month: 'long' }) } catch (e) { sub = '' }
    sub = (sub.charAt(0).toUpperCase() + sub.slice(1) + ' · ' + hhmm(d)).replace(/^ · /, '')
  }
  return `<header class="top"><div><h1>${esc(t)}</h1><p class="sub">${esc(sub)}</p></div>
    <div class="who glass"><i>LC</i><div><b style="font-size:14px">Lo de Carmi</b><div class="muted" style="font-size:12px">Resto bar · Bruselas</div></div></div></header>`
}

const VIEW = {}

VIEW.panel = () => {
  const pagados = D.orders.filter((o) => o.paid && o.status !== 'anulado')
  const sold = pagados.reduce((a, o) => a + o.total, 0)
  const avg = pagados.length ? sold / pagados.length : 0
  const porCobrar = accounts().reduce((a, t) => a + remaining(t), 0)
  const pct = S.goal > 0 ? Math.min(100, Math.round((sold / S.goal) * 100)) : 0
  const cnt = (s) => D.orders.filter((o) => o.status === s).length
  const maxC = Math.max(1, cnt('pendiente'), cnt('en_cocina'), cnt('listo'))
  const byM = {}
  METHODS.forEach((m) => { byM[m] = 0 })
  pagados.forEach((o) => o.pays.forEach((p) => { byM[p.method] = (byM[p.method] || 0) + p.amount }))
  const maxM = Math.max(1, ...Object.values(byM))
  const dish = {}
  D.orders.filter((o) => o.status !== 'anulado').forEach((o) => o.items.filter((i) => i.kind === 'plato').forEach((i) => { dish[i.name] = (dish[i.name] || 0) + i.qty }))
  const top5 = Object.entries(dish).sort((a, b) => b[1] - a[1]).slice(0, 5)
  const last = [...pagados].sort((a, b) => b.paidAt - a.paidAt).slice(0, 5)
  const acc = accounts()
  const goalBlock = S.showGoal ? `<div style="margin-top:22px"><div class="row between" style="font-size:13px;margin-bottom:8px"><span class="muted">Meta del turno ${gs(S.goal)}</span><b>${pct}%</b></div>
      <div class="bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="Avance de la meta"><span style="width:${pct}%"></span></div></div>` : ''
  const pop = S.goalMenu ? `<div class="pop" role="dialog" aria-label="Meta del turno">
      <div><label class="lbl" for="goalv">Meta del turno (Gs.)</label><input id="goalv" class="field" inputmode="numeric" data-bind="goalv" value="${esc(S.goalv)}"></div>
      <div class="row wrap"><button class="btn primary small" data-act="goalsave">Guardar</button><button class="btn ghost small" data-act="goaltoggle">${S.showGoal ? 'Ocultar meta' : 'Mostrar meta'}</button></div></div>` : ''
  return `<div class="fade">
  <div class="grid-dash">
    <section class="hot pad" style="position:relative">
      <div class="row between wrap"><div><p class="eyebrow">Ventas del turno</p><div class="big" data-count="${sold}" style="margin-top:8px">${gs(sold)}</div></div>
      <div class="row"><button class="iconbtn" style="background:rgba(255,255,255,.2);border-color:rgba(255,255,255,.35);color:#fff" data-act="goalmenu" aria-label="Opciones de la meta" aria-expanded="${S.goalMenu}">${ic('dots', 20)}</button></div></div>
      ${pop}${goalBlock}
      <div class="tiles">
        <div class="tile"><span class="muted" style="font-size:13px">Pedidos cobrados</span><b>${pagados.length}</b></div>
        <div class="tile"><span class="muted" style="font-size:13px">Ticket promedio</span><b>${gs(avg)}</b></div>
        <div class="tile"><span class="muted" style="font-size:13px">Por cobrar</span><b>${gs(porCobrar)}</b></div>
      </div>
    </section>
    <section class="glass pad col">
      <div class="row between"><h2 class="disp" style="font-size:26px">Cocina ahora</h2><button class="btn ghost small" data-act="nav" data-v="cocina">Abrir ${ic('arrow', 16)}</button></div>
      ${[['pendiente', 'Pendientes'], ['en_cocina', 'En cocina'], ['listo', 'Listos para servir']].map(([k, l]) => `
      <div class="stat-row"><span>${l}</span><div class="bar dark"><span style="width:${(cnt(k) / maxC) * 100}%"></span></div><b style="text-align:right">${cnt(k)}</b></div>`).join('')}
      <p class="muted" style="font-size:13px;margin-top:4px">Cada comanda pasa de Pendiente a En cocina, Listo y Entregado.</p>
    </section>
  </div>
  <div class="grid-4">
    <section class="glass pad col lift"><h3 class="disp" style="font-size:24px">Cobros por método</h3>
      ${METHODS.map((m) => `<div class="stat-row" style="grid-template-columns:105px 1fr 100px"><span>${m}</span><div class="bar dark"><span style="width:${(byM[m] / maxM) * 100}%"></span></div><b style="text-align:right;font-size:13px">${gs(byM[m])}</b></div>`).join('')}
    </section>
    <section class="glass pad col lift"><h3 class="disp" style="font-size:24px">Platos más pedidos</h3>
      <div class="list">${top5.map(([n, q], i) => `<div class="li"><span>${i + 1}. ${esc(n)}</span><b>${q}</b></div>`).join('') || '<div class="empty">Sin pedidos todavía</div>'}</div>
    </section>
    <section class="glass pad col lift"><h3 class="disp" style="font-size:24px">Últimos cobros</h3>
      <div class="list">${last.map((o) => `<button class="li" data-act="verticket" data-id="${o.id}" style="text-align:left"><span>#${o.no} · ${esc(o.table)} · ${hhmm(o.paidAt)}</span><b>${gs(o.total)}</b></button>`).join('') || '<div class="empty">Todavía no hay cobros</div>'}</div>
    </section>
    <section class="glass pad col lift"><h3 class="disp" style="font-size:24px">Cuentas abiertas</h3>
      <div class="list">${acc.map((t) => { const s = tstate(t); return `<button class="li" data-act="cobrar" data-t="${esc(t)}" style="text-align:left"><span>${esc(t)} <span class="pill p-${pcls(s.k)}" style="margin-left:6px">${s.l}</span></span><b>${gs(remaining(t))}</b></button>` }).join('') || '<div class="empty">No hay cuentas abiertas</div>'}</div>
    </section>
  </div>
  ${dockNuevo()}</div>`
}

// Bloque fijo abajo del Panel: el botón que usa todo el personal.
function dockNuevo() {
  return `<section class="dock hot" aria-label="Nuevo pedido">
    <div class="dock-tit">${ic('plus', 26)}<div><b>Nuevo pedido</b><span>Elegí de dónde es</span></div></div>
    <div class="dock-btns">
      <button class="dock-btn" data-act="nuevo" data-e="mesa">${ic('grid', 26)}<b>En mesa</b><span>Salón o barra</span></button>
      <button class="dock-btn" data-act="nuevo" data-e="delivery">${ic('bike', 26)}<b>Delivery</b><span>Con dirección</span></button>
      <button class="dock-btn" data-act="nuevo" data-e="retiro">${ic('bag', 26)}<b>Para llevar</b><span>Retira en el local</span></button>
    </div></section>`
}

// Contadores de arriba en Pedidos
function contadores() {
  const vivos = D.orders.filter((o) => o.status !== 'anulado')
  const curso = (e) => D.orders.filter((o) => o.entrega === e && !terminado(o)).length
  const mesasAb = TABLES.filter((t) => openOrders(t).length).length
  const tile = (n, l, extra = '') => `<div class="cnt ${extra}"><b data-count="${n}" data-plain>${n}</b><span>${l}</span></div>`
  return `<section class="cnts">
    ${tile(vivos.length, 'Pedidos hoy', 'cnt-main')}
    ${tile(mesasAb, 'Mesas ocupadas')}
    ${tile(curso('delivery'), 'Delivery en curso')}
    ${tile(curso('retiro'), 'Para llevar en curso')}
    ${tile(D.orders.filter((o) => o.status === 'pendiente' || o.status === 'en_cocina').length, 'En cocina')}
  </section>`
}
const PTABS = [['mesas', 'Mesas', 'grid'], ['delivery', 'Delivery', 'bike'], ['retiro', 'Para llevar', 'bag']]
VIEW.salon = () => {
  const nCurso = (e) => D.orders.filter((o) => o.entrega === e && !terminado(o)).length
  const tabs = `<div class="ptabs" role="tablist">${PTABS.map(([k, l, i]) => {
    const n = k === 'mesas' ? TABLES.filter((t) => openOrders(t).length).length : nCurso(k)
    return `<button class="ptab ${S.ptab === k ? 'on' : ''}" role="tab" aria-selected="${S.ptab === k}" data-act="ptab" data-t="${k}">${ic(i, 18)} ${l}${n ? `<em>${n}</em>` : ''}</button>`
  }).join('')}</div>`
  return `<div class="fade col" style="gap:18px">${contadores()}${tabs}${S.ptab === 'mesas' ? vistaMesas() : vistaClientes(S.ptab)}</div>`
}
const vistaMesas = () => `<div><div class="legend">${[['libre', 'Libre'], ['en_cocina', 'En cocina'], ['listo', 'Listo para servir'], ['cobrar', 'Para cobrar']].map(([c, l]) => `<span class="pill p-${c}">${l}</span>`).join('')}</div>
  <div class="tables">${TABLES.map((t) => {
    const s = tstate(t)
    const os = openOrders(t)
    const first = os.length ? Math.min(...os.map((o) => o.createdAt)) : 0
    const items = os.reduce((a, o) => a + o.items.reduce((b, i) => b + i.qty, 0), 0)
    return `<button class="glass table-card lift s-${s.k}" data-act="mesa" data-t="${esc(t)}" aria-label="${esc(t)}, ${s.l}">
      <div class="row between"><h3>${esc(t)}</h3><span class="pill p-${pcls(s.k)}">${s.l}</span></div>
      <div>${os.length ? `<b style="font-size:20px">${gs(acctTotal(t))}</b><div class="muted" style="font-size:13px;margin-top:4px">${items} ítems · hace ${mins(first)} min</div>` : '<span class="muted" style="font-size:14px">Tocá para tomar pedido</span>'}</div></button>`
  }).join('')}</div></div>`

/* ---- Pedido ---- */
const CAT_LABEL = { plato: 'Platos', bebida: 'Bebidas', postre: 'Postres' }
const cartQty = (id) => S.cart.filter((l) => l.id === id).reduce((a, l) => a + l.qty, 0)
const left = (id) => avail(id) - cartQty(id)
const cartTotal = () => S.cart.reduce((a, i) => a + i.price * i.qty, 0)
const cartCount = () => S.cart.reduce((a, i) => a + i.qty, 0)

function menuGrid() {
  const q = S.q.trim().toLowerCase()
  const todos = hoy(S.cat)
  const list = todos.filter((m) => !q || m.name.toLowerCase().includes(q))
  if (!todos.length) return `<div class="empty" style="grid-column:1/-1">No hay ${CAT_LABEL[S.cat].toLowerCase()} cargados para hoy.<br>Cargalos en <b>Stock</b>.</div>`
  if (!list.length) return '<div class="empty" style="grid-column:1/-1">No hay nada con ese nombre</div>'
  return list.map((m) => {
    const l = left(m.id)
    const c = cartQty(m.id)
    return `<button class="dish ${l <= 0 ? 'off' : ''}" data-act="${m.kind === 'plato' ? 'build' : 'addsimple'}" data-id="${m.id}" aria-label="${m.kind === 'plato' ? 'Armar' : 'Agregar'} ${esc(m.name)}, ${gs(m.price)}">${c ? `<span class="q">${c}</span>` : ''}
      <div><div class="n">${esc(m.name)}</div><div class="c">${l <= 0 ? 'Agotado' : 'Quedan ' + l}${m.kind === 'plato' && builderSteps().length ? ' · elegís guarnición' : ''}</div></div><div class="pr">${gs(m.price)}</div></button>`
  }).join('')
}

function clienteForm() {
  const c = S.cli
  return `<div class="cliform">
    <div class="methods" role="radiogroup" aria-label="Tipo de entrega">${[['delivery', 'Delivery'], ['retiro', 'Para llevar']].map(([k, l]) => `<button class="method ${c.entrega === k ? 'on' : ''}" role="radio" aria-checked="${c.entrega === k}" data-act="entrega" data-e="${k}">${l}</button>`).join('')}</div>
    <div><label class="lbl" for="cli-nombre">Nombre del cliente${c.entrega === 'retiro' ? ' (opcional)' : ''}</label><input id="cli-nombre" class="field" data-bind="cli.nombre" value="${esc(c.nombre)}" autocomplete="off"></div>
    <div><label class="lbl" for="cli-tel">Teléfono${c.entrega === 'retiro' ? ' (opcional)' : ''}</label><input id="cli-tel" class="field" inputmode="tel" data-bind="cli.tel" value="${esc(c.tel)}" placeholder="0981 123 456"></div>
    ${c.entrega === 'delivery' ? `<div><label class="lbl" for="cli-dir">Dirección</label><input id="cli-dir" class="field" data-bind="cli.dir" value="${esc(c.dir)}" placeholder="Calle, número y referencia"></div>` : ''}
  </div>`
}

function ticketPanel() {
  const prev = S.cli ? [] : acctItems(S.table)
  const lines = [...S.cart].sort((a, b) => (KIND_ORDER[a.kind] ?? 9) - (KIND_ORDER[b.kind] ?? 9))
  return `<div class="row between"><div><p class="eyebrow">Pedido para</p><h2 class="disp" style="font-size:30px">${S.cli ? (S.cli.entrega === 'delivery' ? 'Delivery' : 'Para llevar') : esc(S.table)}</h2></div><button class="btn light small" data-act="nav" data-v="salon">${ic('back', 16)} Pedidos</button></div>
  ${S.cli ? clienteForm() : ''}
  ${prev.length ? `<div style="background:rgba(255,255,255,.14);border-radius:18px;padding:12px 14px"><p class="eyebrow" style="margin-bottom:6px">Ya pedido en esta cuenta</p>${prev.map((i) => `<div class="prev"><span>${i.qty} × ${esc(i.name)}${i.guarn ? ' · ' + esc(i.guarn) : ''}</span><span>${gs(i.qty * i.price)}</span></div>`).join('')}</div>` : ''}
  <div>${lines.length ? lines.map((i) => `<div class="tline"><div><div style="font-weight:700">${esc(i.name)}${i.kind !== 'plato' ? `<span class="tag">${i.kind}</span>` : ''}</div><div class="muted" style="font-size:13px">${i.guarn ? 'con ' + esc(i.guarn) + ' · ' : ''}${gs(i.price)} c/u</div></div>
    <div class="qty"><button data-act="dec" data-k="${esc(i.key)}" aria-label="Quitar uno de ${esc(i.name)}">${ic('minus', 16)}</button><span>${i.qty}</span><button data-act="inc" data-k="${esc(i.key)}" ${left(i.id) <= 0 ? 'disabled' : ''} aria-label="Agregar uno de ${esc(i.name)}">${ic('plus', 16)}</button></div></div>`).join('') : '<div class="empty" style="color:rgba(255,255,255,.88)">Tocá un plato, bebida o postre para agregarlo</div>'}</div>
  <div><label class="lbl" for="note">Nota para cocina</label><textarea id="note" class="field" rows="2" data-bind="note" placeholder="Ej: sin sal, bien cocido">${esc(S.note)}</textarea></div>
  <div class="sum total"><span class="muted">Este envío</span><b>${gs(cartTotal())}</b></div>
  <button class="btn light" data-act="send" ${S.cart.length && !S.busy ? '' : 'disabled'} style="width:100%;padding:16px">${ic('flame', 18)} ${S.busy ? 'Enviando…' : 'Enviar a cocina'}</button>`
}

VIEW.pedido = () => `<div class="pedido-vista fade">
  <section class="glass pad"><div class="row between wrap"><div class="chips" role="tablist">${Object.keys(CAT_LABEL).map((c) => `<button class="chip ${S.cat === c ? 'on' : ''}" data-act="cat" data-c="${c}">${CAT_LABEL[c]}</button>`).join('')}</div>
  <label class="search">${ic('search', 18)}<input id="q" data-bind="q" placeholder="Buscar" value="${esc(S.q)}" aria-label="Buscar en el menú"></label></div>
  <div id="menuGrid" class="menu-grid">${menuGrid()}</div></section>
  <aside id="ticketPanel" class="hot pad ticket">${ticketPanel()}</aside>
  <button id="cartBar" class="cartbar" data-act="goticket" style="${cartCount() ? '' : 'display:none'}"><span>${cartCount()} ítems</span><span>${gs(cartTotal())}</span></button></div>`

function refreshPedido() {
  const g = $('#menuGrid'); if (g) g.innerHTML = menuGrid()
  const t = $('#ticketPanel'); if (t) t.innerHTML = ticketPanel()
  const b = $('#cartBar'); if (b) { b.innerHTML = `<span>${cartCount()} ítems</span><span>${gs(cartTotal())}</span>`; b.style.display = cartCount() ? '' : 'none' }
}

/* ---- Armar plato: guarnición, bebida, postre ---- */
function builderSteps() {
  const s = []
  if (hoy('guarnicion').length) s.push({ k: 'guarn', label: 'Guarnición', kind: 'guarnicion', none: 'Sin guarnición' })
  if (hoy('bebida').length) s.push({ k: 'bebida', label: 'Bebida', kind: 'bebida', none: 'Sin bebida' })
  if (hoy('postre').length) s.push({ k: 'postre', label: 'Postre', kind: 'postre', none: 'Sin postre' })
  return s
}
function builderTotal() {
  const b = S.b
  let t = item(b.id).price
  ;['guarn', 'bebida', 'postre'].forEach((k) => { const v = b[k]; if (v && v !== 'none') t += item(v).price })
  return t
}
function builderHTML() {
  const b = S.b
  const p = item(b.id)
  const steps = builderSteps()
  const st = steps[b.step]
  const sel = (k) => (b[k] && b[k] !== 'none' ? item(b[k]).name : b[k] === 'none' ? 'Sin' : '')
  const stepper = steps.map((s, i) => `<div class="step ${i === b.step ? 'on' : ''} ${i < b.step ? 'done' : ''}"><i>${i < b.step ? '✓' : i + 1}</i>${s.label}${i < b.step && sel(s.k) ? ` · ${esc(sel(s.k))}` : ''}</div>`).join('')
  const choices = hoy(st.kind).map((m) => {
    const dis = st.kind !== 'guarnicion' && left(m.id) <= 0
    const sub = st.kind === 'guarnicion' ? (m.price > 0 ? '+' + gs(m.price) : 'Incluida') : gs(m.price) + (dis ? ' · Agotado' : '')
    return `<button class="choice ${b[st.k] === m.id ? 'on' : ''}" data-act="bchoose" data-k="${st.k}" data-v="${m.id}" ${dis ? 'disabled' : ''}>${esc(m.name)}<small>${sub}</small></button>`
  }).join('') + `<button class="choice ${b[st.k] === 'none' ? 'on' : ''}" data-act="bchoose" data-k="${st.k}" data-v="none">${st.none}<small>${st.kind === 'guarnicion' ? 'Solo el plato' : 'No agregar'}</small></button>`
  const last = b.step === steps.length - 1
  return `<div class="overlay"><div class="builder" role="dialog" aria-label="Armar ${esc(p.name)}">
    <div class="row between"><div><p class="eyebrow">Armar plato</p><h2 class="disp" style="font-size:30px">${esc(p.name)}</h2></div><button class="iconbtn" data-act="bcancel" aria-label="Cancelar">${ic('x', 20)}</button></div>
    <div class="steps">${stepper}</div>
    <div><p class="eyebrow" style="margin-bottom:10px">Elegí ${st.label.toLowerCase()}</p><div class="choices">${choices}</div></div>
    <div class="row between wrap"><div><span class="muted" style="font-size:13px">Este plato</span><div class="disp" style="font-size:30px">${gs(builderTotal())}</div></div>
    <div class="row"><button class="btn ghost" data-act="bback">${b.step === 0 ? 'Cancelar' : 'Atrás'}</button>
    <button class="btn primary" data-act="bnext" ${b[st.k] === undefined ? 'disabled' : ''}>${last ? 'Agregar al pedido' : 'Siguiente'} ${ic(last ? 'check' : 'arrow', 16)}</button></div></div></div></div>`
}

/* ---- Cocina ---- */
// En "Listos", el último paso depende del tipo: mesa (entregado), delivery (salió) o retiro (retiró).
function ultimoPaso(o, st, next, btn) {
  if (st === 'listo' && o.entrega === 'delivery') return `<button class="btn primary small" data-act="despachar" data-id="${o.id}">${ic('bike', 16)} Salió con el delivery</button>`
  if (st === 'listo' && o.entrega === 'retiro') return `<button class="btn primary small" data-act="recibido" data-id="${o.id}">${ic('check', 16)} Entregado al cliente</button>`
  return `<button class="btn primary small" data-act="advance" data-id="${o.id}" data-to="${next}">${btn} ${ic('arrow', 16)}</button>`
}
VIEW.cocina = () => {
  const col = (st, label, next, btn) => {
    const os = D.orders.filter((o) => o.status === st).sort((a, b) => a.createdAt - b.createdAt)
    return `<section class="glass kcol"><div class="row between"><h2>${label}</h2><span class="pill p-${st}">${os.length}</span></div>
    ${os.map((o) => {
      const m = mins(o.createdAt)
      const its = [...o.items].sort((a, b) => (KIND_ORDER[a.kind] ?? 9) - (KIND_ORDER[b.kind] ?? 9))
      const quien = o.entrega ? `${o.entrega === 'delivery' ? 'Delivery' : 'Para llevar'}${o.customer ? ' · ' + o.customer : ''}` : o.table
      return `<article class="kcard"><div class="row between"><b style="font-size:17px">#${o.no} · ${esc(quien)}</b><span class="pill ${m >= 15 ? 'p-late' : 'p-libre'}">${ic('clock', 12)} ${m} min</span></div>
      <div>${its.map((i) => `<div class="it"><b>${i.qty}×</b><span>${esc(i.name)}${i.guarn ? ` <small>· ${esc(i.guarn)}</small>` : ''}${i.kind !== 'plato' ? `<span class="tag">${i.kind}</span>` : ''}</span></div>`).join('')}</div>
      ${o.note ? `<div class="knote">Nota: ${esc(o.note)}</div>` : ''}
      ${o.entrega === 'delivery' && o.address ? `<div class="muted" style="font-size:13px">${ic('pin', 13)} ${esc(o.address)}</div>` : ''}
      <div class="row wrap">${ultimoPaso(o, st, next, btn)}${st === 'pendiente' ? `<button class="btn ghost small" data-act="anular" data-id="${o.id}">${ic('x', 16)} Anular</button>` : ''}</div></article>`
    }).join('') || '<div class="empty">Sin comandas</div>'}</section>`
  }
  return `<div class="kanban fade">${col('pendiente', 'Pendientes', 'en_cocina', 'Pasar a cocina')}${col('en_cocina', 'En cocina', 'listo', 'Marcar listo')}${col('listo', 'Listos', 'entregado', 'Entregado en mesa')}</div>`
}

/* ---- Delivery ---- */
// Estado visible de un pedido de delivery o para retirar.
function dstate(o) {
  if (o.status === 'anulado') return { k: 'anulado', l: 'Anulado' }
  if (o.deliveredAt) return { k: 'libre', l: 'Entregado' }
  if (o.dispatchedAt) return { k: 'cobrar', l: 'En camino' }
  if (o.status === 'listo') return { k: 'listo', l: o.entrega === 'retiro' ? 'Listo para retirar' : 'Listo para salir' }
  if (o.status === 'en_cocina') return { k: 'en_cocina', l: 'En cocina' }
  return { k: 'pendiente', l: 'Nuevo' }
}
const terminado = (o) => o.status === 'anulado' || (!!o.deliveredAt && o.paid)
// Teléfono de Paraguay a formato internacional para WhatsApp: 0981… → 595981…
function waNum(tel) {
  let d = String(tel || '').replace(/\D/g, '')
  if (d.startsWith('0')) d = '595' + d.slice(1)
  else if (d.length === 9 && d.startsWith('9')) d = '595' + d
  return d
}
function waAviso(o) {
  const st = dstate(o)
  const txt = st.l === 'En camino' ? `¡Hola ${o.customer || ''}! Tu pedido #${o.no} de Lo de Carmi ya salió y va en camino.`
    : st.k === 'listo' && o.entrega === 'retiro' ? `¡Hola ${o.customer || ''}! Tu pedido #${o.no} de Lo de Carmi ya está listo para retirar.`
      : `¡Hola ${o.customer || ''}! Recibimos tu pedido #${o.no} en Lo de Carmi. Total: ${gs(o.total)}.`
  return `https://wa.me/${waNum(o.phone)}?text=${encodeURIComponent(txt)}`
}
function dcard(o) {
  const st = dstate(o)
  const its = [...o.items].sort((a, b) => (KIND_ORDER[a.kind] ?? 9) - (KIND_ORDER[b.kind] ?? 9))
  let paso = ''
  if (o.status === 'pendiente') paso = `<button class="btn primary small" data-act="advance" data-id="${o.id}" data-to="en_cocina">${ic('flame', 16)} Pasar a cocina</button>`
  else if (o.status === 'en_cocina') paso = `<button class="btn primary small" data-act="advance" data-id="${o.id}" data-to="listo">${ic('check', 16)} Marcar listo</button>`
  else if (o.status !== 'anulado' && !o.deliveredAt) {
    if (o.entrega === 'delivery' && !o.dispatchedAt) paso = `<button class="btn primary small" data-act="despachar" data-id="${o.id}">${ic('bike', 16)} Salió</button>`
    else paso = `<button class="btn primary small" data-act="recibido" data-id="${o.id}">${ic('check', 16)} Entregado</button>`
  }
  return `<article class="kcard dcard ${o.web && o.status === 'pendiente' ? 'nuevo' : ''}">
    <div class="row between"><b style="font-size:17px">#${o.no} · ${o.entrega === 'retiro' ? 'Para llevar' : 'Delivery'}${o.web ? '<span class="tag tag-web">Web</span>' : ''}</b><span class="pill p-${st.k}">${st.l}</span></div>
    <div class="dcli"><span><b>${esc(o.customer || (o.entrega === 'retiro' ? 'Cliente en el local' : 'Sin nombre'))}</b>${o.phone ? ` · <a href="tel:${esc(o.phone)}">${esc(o.phone)}</a>` : ''}</span>
      ${o.address ? `<a class="dir" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(o.address + ', Asunción, Paraguay')}" target="_blank" rel="noopener">${ic('pin', 14)} ${esc(o.address)}</a>` : ''}
      <span class="muted" style="font-size:12px">${hhmm(o.createdAt)} · hace ${mins(o.createdAt)} min</span></div>
    <div>${its.map((i) => `<div class="it"><b>${i.qty}×</b><span>${esc(i.name)}${i.guarn ? ` <small>· ${esc(i.guarn)}</small>` : ''}</span></div>`).join('')}</div>
    ${o.note ? `<div class="knote">Nota: ${esc(o.note)}</div>` : ''}
    <div class="row between"><b style="font-size:18px">${gs(o.total)}</b>${o.status === 'anulado' ? '' : o.paid ? '<span class="pill p-libre">Cobrado</span>' : `<button class="btn ghost small" data-act="cobrar" data-t="${esc(o.table)}">${ic('card', 16)} Cobrar</button>`}</div>
    ${o.status === 'anulado' ? '' : `<div class="row wrap">${paso}${o.phone ? `<a class="btn ghost small" href="${waAviso(o)}" target="_blank" rel="noopener">${ic('chat', 16)} WhatsApp</a>` : ''}${o.status === 'pendiente' && !o.paid ? `<button class="btn ghost small" data-act="anular" data-id="${o.id}">${ic('x', 16)} Anular</button>` : ''}</div>`}
  </article>`
}
function vistaClientes(e) {
  const todos = D.orders.filter((o) => o.entrega === e).sort((a, b) => b.createdAt - a.createdAt)
  const enCurso = todos.filter((o) => !terminado(o))
  const list = S.dfil === 'curso' ? enCurso : todos.filter(terminado)
  const nombre = e === 'delivery' ? 'delivery' : 'para llevar'
  return `<div class="col" style="gap:18px">
    <section class="glass pad row between wrap">
      <div class="chips" role="tablist">
        <button class="chip ${S.dfil === 'curso' ? 'on' : ''}" data-act="dfil" data-f="curso">En curso (${enCurso.length})</button>
        <button class="chip ${S.dfil === 'fin' ? 'on' : ''}" data-act="dfil" data-f="fin">Terminados (${todos.length - enCurso.length})</button>
      </div>
      <div class="row wrap"><span class="muted" style="font-size:13px">Desde la web hoy: <b>${todos.filter((o) => o.web && o.status !== 'anulado').length}</b></span>
      <button class="btn primary" data-act="nuevo" data-e="${e}">${ic('plus', 18)} Nuevo ${nombre}</button></div>
    </section>
    <div class="dgrid">${list.map(dcard).join('') || `<div class="glass pad empty" style="grid-column:1/-1">${S.dfil === 'curso' ? `No hay pedidos de ${nombre} en curso.<br>Los que entran por la web aparecen acá solos.` : 'Todavía no hay pedidos terminados hoy.'}</div>`}</div>
  </div>`
}

/* ---- Menú del día: catálogo + porciones de hoy en una sola pantalla ---- */
const KINDS = [
  ['plato', 'Platos del día', 'Porciones disponibles de cada plato. Vacío = no hay hoy.'],
  ['guarnicion', 'Guarniciones de hoy', 'Tildá las que hay. Se ofrecen con todos los platos.'],
  ['bebida', 'Bebidas', 'Unidades disponibles hoy.'],
  ['postre', 'Postres', 'Porciones disponibles hoy.'],
]
function menuRow(m) {
  const s = D.stock[m.id]
  const acciones = `<button type="button" class="x" data-act="editar" data-id="${m.id}" aria-label="Editar ${esc(m.name)}">${ic('pencil', 16)}</button><button type="button" class="x" data-act="deact" data-id="${m.id}" aria-label="Sacar ${esc(m.name)} del catálogo">${ic('x', 16)}</button>`
  const web = m.show_on_web ? '' : ' · no sale en la web'
  if (m.kind === 'guarnicion') {
    return `<label class="mrow"><span class="info"><b>${esc(m.name)}</b><span>${m.price > 0 ? '+' + gs(m.price) + ' de recargo' : 'Incluida'}${web}</span></span>
      <span class="row"><input type="checkbox" data-stock="guarn" data-id="${m.id}" ${s && s.init > 0 ? 'checked' : ''} aria-label="Hay ${esc(m.name)} hoy">${acciones}</span></label>`
  }
  return `<div class="mrow"><span class="info"><b>${esc(m.name)}</b><span>${gs(m.price)}${s && s.sold ? ' · vendidas ' + s.sold : ''}${web}</span></span>
    <span class="row"><input class="field" type="number" inputmode="numeric" min="${s ? s.sold : 0}" step="1" data-stock="qty" data-id="${m.id}" value="${s && s.init ? s.init : ''}" placeholder="0" aria-label="Porciones de ${esc(m.name)} hoy">${acciones}</span></div>`
}
VIEW.menu = () => {
  const activos = D.catalogo.filter((m) => m.active)
  const off = D.catalogo.filter((m) => !m.active)
  const sect = ([kind, title, hint]) => `<section class="glass pad col"><div><h2 class="disp" style="font-size:28px">${title}</h2><p class="muted" style="font-size:13px;margin-top:4px">${hint}</p></div>
    <div class="list">${activos.filter((m) => m.kind === kind).map(menuRow).join('') || '<div class="empty">Todavía no cargaste ninguno</div>'}</div></section>`
  return `<div class="fade col" style="gap:20px">
  <section class="glass pad row between wrap"><div><b style="font-size:16px">Se guarda solo mientras escribís. <span id="menu-estado" class="muted" style="font-weight:600;font-size:13px"></span></b><p class="muted" style="font-size:14px;margin-top:4px">Lo que cargues acá es lo que se puede pedir hoy en el local y en la web. Mañana arranca vacío y podés repetir el de ayer con un toque.</p></div>
    <button class="btn primary" data-act="copyprev" ${S.busy ? 'disabled' : ''}>${ic('copy', 16)} Cargar el menú de ayer</button></section>
  <div class="mgrid">${KINDS.map(sect).join('')}</div>
  <section class="glass pad col"><h2 class="disp" style="font-size:28px">Agregar al catálogo</h2>
    <div class="addform">
      <div><label class="lbl" for="nk">Tipo</label><select id="nk" class="field"><option value="plato">Plato</option><option value="guarnicion">Guarnición</option><option value="bebida">Bebida</option><option value="postre">Postre</option></select></div>
      <div><label class="lbl" for="nn">Nombre</label><input id="nn" class="field" placeholder="Ej: Sopa de fideos"></div>
      <div><label class="lbl" for="np">Precio o recargo (Gs.)</label><input id="np" class="field" inputmode="numeric" placeholder="0"></div>
      <button class="btn primary" data-act="additem">${ic('plus', 16)} Agregar</button></div>
    <p class="muted" style="font-size:13px">Para una guarnición el precio es el recargo (0 = viene incluida). Con el lápiz cargás descripción y foto para la web.</p>
  </section>
  ${off.length ? `<section class="glass pad col"><h2 class="disp" style="font-size:24px">Sacados del catálogo</h2><div class="chips">${off.map((m) => `<button class="chip" data-act="react" data-id="${m.id}">${ic('plus', 14)} ${esc(m.name)}</button>`).join('')}</div></section>` : ''}
  </div>`
}
function editHTML() {
  const e = S.edit
  return `<div class="overlay"><div class="builder" role="dialog" aria-label="Editar ${esc(e.name)}">
    <div class="row between"><div><p class="eyebrow">Editar</p><h2 class="disp" style="font-size:30px">${esc(e.name || 'Ítem')}</h2></div><button class="iconbtn" data-act="editcancel" aria-label="Cerrar">${ic('x', 20)}</button></div>
    <div class="editgrid">
      <div><label class="lbl" for="e-name">Nombre</label><input id="e-name" class="field" data-bind="edit.name" value="${esc(e.name)}"></div>
      <div><label class="lbl" for="e-price">${e.kind === 'guarnicion' ? 'Recargo (Gs.)' : 'Precio (Gs.)'}</label><input id="e-price" class="field" inputmode="numeric" data-bind="edit.price" value="${esc(e.price)}"></div>
      <div style="grid-column:1/-1"><label class="lbl" for="e-desc">Descripción (se ve en la web)</label><textarea id="e-desc" class="field" rows="2" data-bind="edit.description">${esc(e.description)}</textarea></div>
      <div style="grid-column:1/-1"><label class="lbl" for="e-img">Link de la foto (opcional)</label><input id="e-img" class="field" data-bind="edit.image_url" value="${esc(e.image_url)}" placeholder="https://..."></div>
      <label class="mrow" style="grid-column:1/-1"><span class="info"><b>Mostrar en la web</b><span>Si lo apagás, solo se puede pedir en el local</span></span><input type="checkbox" data-bind="edit.show_on_web" ${e.show_on_web ? 'checked' : ''}></label>
    </div>
    <div class="row" style="justify-content:flex-end"><button class="btn ghost" data-act="editcancel">Cancelar</button><button class="btn primary" data-act="editsave" ${S.busy ? 'disabled' : ''}>${ic('check', 16)} Guardar</button></div>
  </div></div>`
}

/* ---- Caja ---- */
VIEW.caja = () => {
  const acc = accounts()
  if (!S.cobro || !acc.includes(S.cobro)) S.cobro = acc[0] || null
  const list = `<section class="glass pad col"><h2 class="disp" style="font-size:26px">Cuentas abiertas</h2>
    ${acc.map((t) => { const s = tstate(t); return `<button class="acct ${S.cobro === t ? 'on' : ''}" data-act="cobrar" data-t="${esc(t)}"><div><b style="font-size:17px">${esc(t)}</b><div style="margin-top:6px"><span class="pill p-${pcls(s.k)}">${s.l}</span></div></div><b style="font-size:17px">${gs(remaining(t))}</b></button>` }).join('') || '<div class="empty">No hay cuentas por cobrar.<br>Los pedidos aparecen acá apenas se envían a cocina.</div>'}</section>`
  if (!S.cobro) return `<div class="caja fade">${list}<section class="glass pad"><div class="empty">Elegí una cuenta para cobrar</div></section></div>`
  const t = S.cobro
  const tot = acctTotal(t)
  const rest = remaining(t)
  const paid = tot - rest
  const items = acctItems(t)
  const os = openOrders(t)
  const pays = os.flatMap((o) => o.pays)
  const sinEntregar = os.filter((o) => o.status !== 'entregado').length
  const amtVal = S.amt !== '' ? S.amt : String(rest)
  const amtN = Math.min(parseInt(amtVal || '0', 10) || 0, rest)
  const recvN = parseInt(S.recv || '0', 10) || 0
  const vuelto = S.method === 'Efectivo' && recvN > amtN ? recvN - amtN : 0
  const s0 = tstate(t)
  const pagoPanel = S.pos ? `
    <div class="pos" role="status"><p class="eyebrow">Cobrar en el POS</p>
      <div class="big">${gs(amtN)}</div>
      <p class="pulse" style="font-weight:700">Dictá el monto en la terminal Bancard (tarjeta o QR) y esperá la respuesta del cliente.</p>
      <div class="row" style="justify-content:center;flex-wrap:wrap"><button class="btn light" data-act="posok" ${S.busy ? 'disabled' : ''}>${ic('check', 18)} Aprobado</button><button class="btn ghost" style="color:#fff" data-act="posno">${ic('x', 18)} Rechazado / Cancelar</button></div>
    </div>` : `
    <div><label class="lbl" for="amt">Monto a registrar (Gs.)</label><input id="amt" class="field" inputmode="numeric" data-bind="amt" value="${esc(amtVal)}"></div>
    ${S.method === 'Efectivo' ? `<div><label class="lbl" for="recv">Efectivo recibido (Gs.)</label><input id="recv" class="field" inputmode="numeric" data-bind="recv" value="${esc(S.recv)}" placeholder="Ej: 100000"><div style="margin-top:8px;font-weight:700" id="vuelto">${vuelto ? 'Vuelto: ' + gs(vuelto) : ''}</div></div>` : ''}
    <button class="btn light" data-act="pay" style="width:100%;padding:16px" ${rest > 0 && !S.busy ? '' : 'disabled'}>${ic(S.method === 'Tarjeta' ? 'card' : 'check', 18)} ${S.method === 'Tarjeta' ? 'Enviar al POS' : S.busy ? 'Registrando…' : 'Registrar pago'}</button>
    <p class="muted" style="font-size:13px">Si el monto cubre lo que falta, se cierra la cuenta y se genera el ticket. Podés dividir el pago en varios métodos.</p>`
  return `<div class="caja fade">${list}
  <div class="cols2">
  <section class="glass pad col"><div class="row between"><h2 class="disp" style="font-size:30px">${esc(t)}</h2><span class="pill p-${pcls(s0.k)}">${s0.l}</span></div>
    ${sinEntregar ? `<div class="knote">Hay ${sinEntregar} comanda(s) sin entregar en esta cuenta.</div>` : ''}
    <div class="list">${items.map((i) => `<div class="li"><span>${i.qty} × ${esc(i.name)}${i.guarn ? ` <span class="muted">· ${esc(i.guarn)}</span>` : ''}</span><b>${gs(i.qty * i.price)}</b></div>`).join('')}</div>
    <div class="sum"><span class="muted">Total de la cuenta</span><b>${gs(tot)}</b></div>
    ${paid ? `<div class="sum"><span class="muted">Ya pagado</span><b>${gs(paid)}</b></div>` : ''}
  </section>
  <section class="hot pad col"><p class="eyebrow">Falta cobrar</p><div class="big" data-count="${rest}" style="font-size:clamp(34px,4.4vw,52px)">${gs(rest)}</div>
    ${pays.length ? `<div style="background:rgba(255,255,255,.14);border-radius:16px;padding:10px 14px">${pays.map((p) => `<div class="prev"><span>${esc(p.method)}</span><span>${gs(p.amount)}</span></div>`).join('')}</div>` : ''}
    <div><label class="lbl">Método de pago</label><div class="methods" role="radiogroup">${METHODS.map((m) => `<button class="method ${S.method === m ? 'on' : ''}" role="radio" aria-checked="${S.method === m}" data-act="method" data-m="${m}">${m === 'Tarjeta' ? 'Tarjeta / QR' : m}</button>`).join('')}</div></div>
    ${pagoPanel}
  </section></div></div>`
}

/* ---- Comprobante (ticket interno, NO es factura) ---- */
function receiptText(r) {
  const L = ['Lo de Carmi · Resto bar', 'Comprobante interno N° ' + r.no + ' · ' + r.table, hhmm(r.ts), '------------------------']
  r.items.forEach((i) => L.push(i.qty + ' x ' + i.name + (i.guarn ? ' (' + i.guarn + ')' : '') + '  ' + gs(i.qty * i.price)))
  L.push('------------------------', 'TOTAL ' + gs(r.total))
  r.pays.forEach((p) => L.push(p.method + ': ' + gs(p.amount) + (p.change ? ' (vuelto ' + gs(p.change) + ')' : '')))
  L.push('No válido como factura', '¡Gracias por su visita!')
  return L.join('\n')
}
function modal() {
  if (S.b) return builderHTML()
  if (S.edit) return editHTML()
  if (!S.modal) return ''
  const r = S.modal
  return `<div class="overlay" data-act="closemodal"><div class="receipt" role="dialog" aria-label="Ticket ${esc(r.no)}">
    <h2>Lo de Carmi</h2><p class="c">Resto bar · Bruselas, Asunción</p><hr>
    <div class="r"><span>Ticket N° ${esc(r.no)}</span><span>${hhmm(r.ts)}</span></div><div class="r"><span>${esc(r.table)}</span><span></span></div><hr>
    ${r.items.map((i) => `<div class="r"><span>${i.qty} × ${esc(i.name)}${i.guarn ? `<small>${esc(i.guarn)}</small>` : ''}</span><span>${gs(i.qty * i.price)}</span></div>`).join('')}<hr>
    <div class="r t"><span>Total</span><span>${gs(r.total)}</span></div>
    ${r.pays.map((p) => `<div class="r"><span>${esc(p.method)}</span><span>${gs(p.amount)}</span></div>${p.change ? `<div class="r"><span>Vuelto</span><span>${gs(p.change)}</span></div>` : ''}`).join('')}
    ${r.invoice ? `<div class="r"><span>Factura N°</span><span>${esc(r.invoice)}</span></div>` : ''}<hr>
    <p class="c">¡Gracias por su visita!</p><p class="aviso">Comprobante interno · No válido como factura</p>
    <div class="campos no-print"><input data-bind="fac.invoice" placeholder="N° de factura (talonario)" value="${esc(S.fac.invoice)}" aria-label="Número de factura"><input data-bind="fac.ruc" placeholder="RUC del cliente (opcional)" value="${esc(S.fac.ruc)}" aria-label="RUC del cliente"><input data-bind="fac.razon" placeholder="Razón social (opcional)" value="${esc(S.fac.razon)}" aria-label="Razón social"><button class="btn ghost small" data-act="savefac">Guardar datos de factura</button></div>
    <div class="row no-print" style="margin-top:14px"><button class="btn ghost" style="flex:1" data-act="printticket">${ic('print', 16)} Imprimir</button><button class="btn ghost" style="flex:1" data-act="copyticket">${ic('copy', 16)} Copiar</button><button class="btn primary" style="flex:1" data-act="closemodal">Cerrar</button></div></div></div>`
}

/* ================= Render ================= */
function render() {
  if (!raiz || !document.contains(raiz)) return
  const y = window.scrollY
  if (D.error) { raiz.innerHTML = `${topbar()}<div class="errorbox" role="alert">${esc(D.error)}</div>`; return }
  if (!D.cargado) { raiz.innerHTML = `${topbar()}<div class="empty">Cargando…</div>`; return }
  const first = PREV.view === null
  const animView = first || PREV.view !== S.view || PREV.table !== S.table
  const modalOpen = !!(S.b || S.modal || S.edit)
  const animModal = modalOpen && !PREV.modal
  const step = S.b ? S.b.step : null
  const animStep = S.b && PREV.step !== step
  const animToast = S.toast && S.toast !== PREV.toast
  let m = modal()
  if (animModal) m = m.replace('class="overlay"', 'class="overlay enter-modal"')
  if (animStep) m = m.replace('class="builder"', 'class="builder step-in"')
  // El menú lateral marca la sección real, también si se llegó por un botón interno (ej. Nuevo pedido)
  const navId = S.view === 'pedido' ? 'salon' : S.view
  document.querySelectorAll('.nav button[data-id]').forEach((b) => { const on = b.dataset.id === navId; b.classList.toggle('on', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current') })
  raiz.innerHTML = `${topbar()}<section id="view" class="${animView ? 'enter' : ''}">${VIEW[S.view]()}</section>${m}${S.toast ? `<div class="toast${animToast ? ' t-in' : ''}" role="status">${esc(S.toast)}</div>` : ''}`
  PREV = { view: S.view, table: S.table, modal: modalOpen, step, toast: S.toast }
  window.scrollTo(0, y)
  if (animView && (S.view === 'panel' || S.view === 'caja' || S.view === 'salon')) contarArriba(raiz)
}

/* ================= Acciones ================= */
const addLine = (key, it, extra) => {
  const c = S.cart.find((l) => l.key === key)
  if (c) c.qty++
  else S.cart.push({ key, id: it.id, name: it.name, kind: it.kind, price: it.price, qty: 1, ...extra })
}
async function hacerPago(t, metodo, monto, recibido) {
  S.busy = true
  render()
  try {
    const r = await cobrar(t, metodo, monto, recibido)
    S.amt = ''; S.recv = ''; S.pos = false
    if (r.closed) { S.modal = comprobante(r.ids); S.fac = { invoice: '', ruc: '', razon: '' }; S.cobro = null; toast('Cuenta cerrada · ' + t) }
    else toast('Pago registrado · faltan ' + gs(r.remaining))
  } catch (e) { toast(traducir(e)) }
  S.busy = false
  render()
}
const ACT = {
  nav(d) { if (d.v !== 'pedido') S.cli = null; S.view = d.v; S.goalMenu = false; S.q = ''; S.pos = false; render(); window.scrollTo(0, 0) },
  nuevo(d) {
    if (d.e === 'mesa') { S.view = 'salon'; S.ptab = 'mesas'; toast('Elegí la mesa'); render(); window.scrollTo(0, 0); return }
    S.cli = { nombre: '', tel: '', dir: '', entrega: d.e }; S.table = 'Nuevo'; S.cart = []; S.note = ''; S.q = ''; S.cat = 'plato'; S.view = 'pedido'; render(); window.scrollTo(0, 0)
  },
  ptab(d) { S.ptab = d.t; S.dfil = 'curso'; render() },
  async copyprev() {
    if (S.busy) return
    S.busy = true; render()
    try {
      const prev = await stockAnterior()
      const activos = new Set(D.catalogo.filter((m) => m.active).map((m) => m.id))
      const lista = prev.filter((r) => activos.has(r.item_id) && !(D.stock[r.item_id]?.init > 0) && r.qty_initial > 0).map((r) => ({ id: r.item_id, qty: r.qty_initial }))
      if (!prev.length) toast('No hay un menú anterior cargado')
      else if (!lista.length) toast('Ya está todo cargado')
      else { await guardarStock(lista); toast(`Listo: ${lista.length} ítems del ${prev[0].stock_date.split('-').reverse().slice(0, 2).join('/')}`) }
    } catch (e) { toast(traducir(e)) }
    S.busy = false; render()
  },
  async additem() {
    const kind = $('#nk').value; const name = $('#nn').value.trim(); const price = parseInt(($('#np').value || '0').replace(/\D/g, ''), 10) || 0
    if (name.length < 2) { toast('Escribí el nombre'); render(); return }
    if (kind !== 'guarnicion' && price <= 0) { toast('Poné el precio'); render(); return }
    try { await guardarItem(null, { kind, name, price, show_on_web: true }); toast(name + ' agregado al catálogo') } catch (e) { toast(traducir(e)) }
    render()
  },
  async deact(d) { const m = D.catalogo.find((x) => x.id === d.id); try { await guardarItem(d.id, { active: false }); toast((m ? m.name : 'Ítem') + ' sacado del catálogo') } catch (e) { toast(traducir(e)) } render() },
  async react(d) { try { await guardarItem(d.id, { active: true }) } catch (e) { toast(traducir(e)) } render() },
  editar(d) {
    const m = D.catalogo.find((x) => x.id === d.id)
    if (!m) return
    S.edit = { id: m.id, kind: m.kind, name: m.name, price: String(m.price), description: m.description || '', image_url: m.image_url || '', show_on_web: m.show_on_web !== false }
    render()
  },
  editcancel() { S.edit = null; render() },
  async editsave() {
    const e = S.edit
    if (!e || S.busy) return
    const price = parseInt(String(e.price).replace(/\D/g, ''), 10) || 0
    if (e.name.trim().length < 2) { toast('Escribí el nombre'); render(); return }
    S.busy = true; render()
    try {
      await guardarItem(e.id, { name: e.name.trim(), price, description: e.description.trim() || null, image_url: e.image_url.trim() || null, show_on_web: e.show_on_web })
      S.edit = null; toast('Cambios guardados')
    } catch (err) { toast(traducir(err)) }
    S.busy = false; render()
  },
  entrega(d) { S.cli.entrega = d.e; refreshPedido() },
  dfil(d) { S.dfil = d.f; render() },
  async despachar(d) {
    try { await despachar(d.id); const o = D.orders.find((x) => x.id === d.id); toast('#' + (o ? o.no : '') + ' salió con el delivery') } catch (e) { toast(traducir(e)) }
    render()
  },
  async recibido(d) {
    try { await marcarRecibido(d.id); const o = D.orders.find((x) => x.id === d.id); toast('#' + (o ? o.no : '') + ' entregado') } catch (e) { toast(traducir(e)) }
    render()
  },
  mesa(d) { S.cli = null; S.table = d.t; S.cart = []; S.note = ''; S.q = ''; S.cat = 'plato'; S.view = 'pedido'; render(); window.scrollTo(0, 0) },
  cat(d) { S.cat = d.c; render() },
  addsimple(d) {
    const m = item(d.id)
    if (left(m.id) <= 0) { toast('Sin ' + m.name + ' disponible'); render(); return }
    addLine(m.id, m, { guarn: null }); refreshPedido()
  },
  build(d) {
    const m = item(d.id)
    if (left(m.id) <= 0) { toast('No quedan porciones de ' + m.name); render(); return }
    if (!builderSteps().length) { addLine(m.id + '|', m, { guarn: null }); refreshPedido(); return }
    S.b = { id: m.id, step: 0, guarn: undefined, bebida: undefined, postre: undefined }
    render()
  },
  bchoose(d) { S.b[d.k] = d.v; render() },
  bcancel() { S.b = null; render() },
  bback() { if (S.b.step === 0) S.b = null; else S.b.step--; render() },
  bnext() {
    const steps = builderSteps()
    if (S.b.step < steps.length - 1) { S.b.step++; render(); return }
    const b = S.b
    const p = item(b.id)
    const g = b.guarn && b.guarn !== 'none' ? item(b.guarn) : null
    addLine(p.id + '|' + (g ? g.id : ''), { id: p.id, name: p.name, kind: 'plato', price: p.price + (g ? g.price : 0) }, { guarn: g ? g.name : null, guarnId: g ? g.id : null })
    if (b.bebida && b.bebida !== 'none') { const x = item(b.bebida); addLine(x.id, x, { guarn: null }) }
    if (b.postre && b.postre !== 'none') { const x = item(b.postre); addLine(x.id, x, { guarn: null }) }
    S.b = null; toast(p.name + ' agregado al pedido'); render()
  },
  inc(d) { const c = S.cart.find((i) => i.key === d.k); if (c && left(c.id) > 0) c.qty++; refreshPedido() },
  dec(d) { const c = S.cart.find((i) => i.key === d.k); if (c) { c.qty--; if (c.qty <= 0) S.cart = S.cart.filter((i) => i !== c) } refreshPedido() },
  goticket() { const t = $('#ticketPanel'); if (t && t.scrollIntoView) t.scrollIntoView({ behavior: 'smooth', block: 'start' }) },
  async send() {
    if (!S.cart.length || S.busy) return
    const need = {}
    S.cart.forEach((l) => { need[l.id] = (need[l.id] || 0) + l.qty })
    for (const id in need) { if (need[id] > avail(id)) { toast('No alcanza el stock de ' + item(id).name); render(); return } }
    if (S.cli) {
      const c = S.cli
      const dig = c.tel.replace(/\D/g, '').length
      if (c.entrega === 'delivery') {
        if (c.nombre.trim().length < 2) { toast('Escribí el nombre del cliente'); render(); return }
        if (dig < 6) { toast('Escribí el teléfono del cliente'); render(); return }
        if (!c.dir.trim()) { toast('Para delivery hace falta la dirección'); render(); return }
      } else if (dig > 0 && dig < 6) { toast('Revisá el teléfono o dejalo vacío'); render(); return }
    }
    S.busy = true; refreshPedido()
    try {
      if (S.cli) {
        const o = await enviarPedidoCliente(S.cli, S.cart, S.note.trim())
        toast('Pedido #' + o.ticket_no + ' enviado a cocina · ' + (S.cli.entrega === 'delivery' ? 'Delivery' : 'Para llevar'))
        S.ptab = S.cli.entrega; S.dfil = 'curso'; S.cli = null; S.view = 'salon'
      } else {
        const o = await enviarPedido(S.table, S.cart, S.note.trim())
        toast('Pedido #' + o.ticket_no + ' enviado a cocina · ' + S.table)
        S.view = 'salon'; S.ptab = 'mesas'
      }
      S.cart = []; S.note = ''
    } catch (e) { toast(traducir(e)); await cargar() }
    S.busy = false; render(); window.scrollTo(0, 0)
  },
  async advance(d) {
    try {
      await cambiarEstado(d.id, d.to)
      const o = D.orders.find((x) => x.id === d.id)
      if (o && d.to === 'listo') toast('#' + o.no + ' listo para servir en ' + o.table)
    } catch (e) { toast(traducir(e)) }
    render()
  },
  async anular(d) {
    const o = D.orders.find((x) => x.id === d.id)
    try { await anularPedido(d.id); toast('Comanda #' + (o ? o.no : '') + ' anulada · stock devuelto') } catch (e) { toast(traducir(e)) }
    render()
  },
  cobrar(d) { S.cobro = d.t; S.view = 'caja'; S.amt = ''; S.recv = ''; S.pos = false; render(); window.scrollTo(0, 0) },
  method(d) { S.method = d.m; S.pos = false; render() },
  pay() {
    const t = S.cobro
    if (!t || S.busy) return
    const rest = remaining(t)
    if (rest <= 0) return
    const raw = S.amt !== '' ? parseInt(S.amt, 10) : rest
    const amt = Math.min(Math.max(raw || 0, 0), rest)
    if (amt <= 0) { toast('Ingresá un monto mayor a cero'); render(); return }
    if (S.method === 'Tarjeta') { S.amt = String(amt); S.pos = true; render(); return }
    const recv = parseInt(S.recv || '0', 10) || 0
    hacerPago(t, S.method, amt, S.method === 'Efectivo' && recv > 0 ? recv : null)
  },
  posok() {
    const t = S.cobro
    if (!t || S.busy) return
    hacerPago(t, 'Tarjeta', Math.min(parseInt(S.amt || '0', 10) || 0, remaining(t)), null)
  },
  posno() { S.pos = false; toast('Cobro con POS cancelado'); render() },
  verticket(d) { const r = comprobante([d.id]); if (r) { S.modal = r; S.fac = { invoice: r.invoice, ruc: r.ruc, razon: r.razon }; render() } },
  closemodal(d, e) {
    if (e.target.closest('.receipt') && !e.target.closest('button[data-act="closemodal"]')) return
    S.modal = null; render()
  },
  printticket() { window.print() },
  copyticket() {
    const r = S.modal
    if (!r) return
    try { navigator.clipboard.writeText(receiptText(r)).then(() => { toast('Ticket copiado'); render() }, () => { toast('No se pudo copiar'); render() }) } catch (e) { toast('No se pudo copiar'); render() }
  },
  async savefac() {
    const r = S.modal
    if (!r) return
    try {
      await guardarFactura(r.ids, S.fac)
      S.modal = comprobante(r.ids) || r
      toast('Datos de factura guardados')
    } catch (e) { toast(traducir(e)) }
    render()
  },
  goalmenu() { S.goalMenu = !S.goalMenu; S.goalv = String(S.goal); render() },
  goalsave() {
    const n = parseInt(S.goalv, 10)
    if (!(n > 0)) { toast('Ingresá una meta mayor a cero'); render(); return }
    S.goal = n; S.showGoal = true; guardar('lc_goal', String(n)); guardar('lc_showgoal', '1'); S.goalMenu = false; toast('Meta actualizada'); render()
  },
  goaltoggle() { S.showGoal = !S.showGoal; guardar('lc_showgoal', S.showGoal ? '1' : '0'); S.goalMenu = false; render() },
}

function onClick(e) {
  const t = e.target.closest('[data-act]')
  if (!t || !raiz.contains(t)) return
  const fn = ACT[t.dataset.act]
  if (!fn) return
  if (t.dataset.act !== 'closemodal') e.stopPropagation()
  fn(t.dataset, e)
}
// Porciones del Menú del día: se guardan solas (con una pausa corta mientras escribís).
const pendientes = new Map()
let stockTimer = null
function onStock(t) {
  const id = t.dataset.id
  let qty
  if (t.dataset.stock === 'guarn') qty = t.checked ? 1 : 0
  else {
    t.value = t.value.replace(/\D/g, '')
    qty = parseInt(t.value || '0', 10) || 0
    const vendidas = D.stock[id]?.sold || 0
    if (qty < vendidas) qty = vendidas
  }
  pendientes.set(id, qty)
  clearTimeout(stockTimer)
  stockTimer = setTimeout(async () => {
    const lista = [...pendientes].map(([i, q]) => ({ id: i, qty: q }))
    pendientes.clear()
    const estado = (txt) => { const el = $('#menu-estado'); if (el) el.textContent = txt }
    estado('Guardando…')
    try { await guardarStock(lista); estado('Guardado ✓') } catch (err) { estado(''); toast(traducir(err)); render(); return }
    // Si sigue escribiendo no redibujamos (perdería el cursor); al salir del campo se actualiza.
    const a = document.activeElement
    if (!(a && a.dataset && a.dataset.stock === 'qty')) render()
  }, t.dataset.stock === 'guarn' ? 0 : 700)
}
function onInput(e) {
  const t = e.target
  if (t.dataset && t.dataset.stock) { onStock(t); return }
  const b = t.dataset && t.dataset.bind
  if (!b) return
  if (b.startsWith('fac.')) { S.fac[b.slice(4)] = t.value; return }
  if (b.startsWith('cli.')) { if (S.cli) S.cli[b.slice(4)] = t.value; return }
  if (b.startsWith('edit.')) { if (S.edit) S.edit[b.slice(5)] = t.type === 'checkbox' ? t.checked : t.value; return }
  if (b === 'amt' || b === 'recv' || b === 'goalv') { t.value = t.value.replace(/\D/g, '') }
  S[b] = t.value
  if (b === 'q') { const g = $('#menuGrid'); if (g) g.innerHTML = menuGrid() }
  if (b === 'amt' || b === 'recv') {
    const t0 = S.cobro
    if (!t0) return
    const rest = remaining(t0)
    const amtN = Math.min(parseInt(S.amt !== '' ? S.amt : String(rest), 10) || 0, rest)
    const recvN = parseInt(S.recv || '0', 10) || 0
    const v = $('#vuelto')
    if (v) v.textContent = S.method === 'Efectivo' && recvN > amtN ? 'Vuelto: ' + gs(recvN - amtN) : ''
  }
}

// Cuando llegan datos nuevos (cada pocos segundos) redibujamos, salvo que
// alguien esté escribiendo, armando un plato o mirando un ticket.
bus.addEventListener('datos', () => {
  if (!raiz || !document.contains(raiz)) return
  const a = document.activeElement
  if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && raiz.contains(a)) return
  if (S.b || S.modal || S.edit || S.pos || S.busy) return
  render()
})

// main.js la usa para abrir Pedidos en la pestaña correcta (por ejemplo, al tocar el aviso de un pedido web).
export function abrirPestana(t) { S.ptab = t; S.dfil = 'curso' }

// Punto de entrada: main.js lo llama al tocar Panel, Salón, Cocina o Caja.
export function mostrarOperativo(contenedor, vista) {
  S.view = vista
  S.goalMenu = false; S.pos = false
  contenedor.innerHTML = '<div id="op-root"></div>'
  raiz = contenedor.firstElementChild
  PREV = { view: null, table: null, modal: false, step: null, toast: null }
  raiz.addEventListener('click', onClick)
  raiz.addEventListener('input', onInput)
  raiz.addEventListener('focusout', (e) => { if (e.target.dataset && e.target.dataset.stock === 'qty' && !pendientes.size) setTimeout(() => { const a = document.activeElement; if (!(a && a.dataset && a.dataset.stock)) render() }, 50) })
  render()
  if (!D.cargado) cargar().then(() => render())
  else cargar() // refresco inmediato al entrar
}
