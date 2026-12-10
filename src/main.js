// Punto de entrada de la app. Vite carga este archivo desde index.html.
import './style.css'
import { supabase } from './supabase.js'
import { mostrarLogin } from './pantallas/login.js'
import { mostrarMenu } from './pantallas/menu.js'
import { mostrarStock } from './pantallas/stock.js'
import { mostrarPedidos } from './pantallas/pedidos.js'
import { mostrarReportes } from './pantallas/reportes.js'
import { mostrarOperativo } from './operativo.js'
import { bus, cargar, D, accounts } from './store.js'
import { ic } from './ui.js'

const app = document.getElementById('app')

// Pantallas de la barra lateral. Para sumar una nueva alcanza con una línea acá.
const pantallas = [
  { id: 'panel', titulo: 'Panel', icono: 'dash', mostrar: (c) => mostrarOperativo(c, 'panel') },
  { id: 'salon', titulo: 'Salón', icono: 'grid', mostrar: (c) => mostrarOperativo(c, 'salon') },
  { id: 'cocina', titulo: 'Cocina', icono: 'chef', mostrar: (c) => mostrarOperativo(c, 'cocina') },
  { id: 'delivery', titulo: 'Delivery', icono: 'bike', mostrar: (c) => mostrarOperativo(c, 'delivery') },
  { id: 'caja', titulo: 'Caja', icono: 'card', mostrar: (c) => mostrarOperativo(c, 'caja') },
  { id: 'stock', titulo: 'Stock', icono: 'box', mostrar: mostrarStock },
  { id: 'menu', titulo: 'Menú', icono: 'book', mostrar: mostrarMenu },
  { id: 'pedidos', titulo: 'Pedidos', icono: 'list', mostrar: mostrarPedidos },
  { id: 'reportes', titulo: 'Reportes', icono: 'chart', mostrar: mostrarReportes },
]

let timer = null
let alDatos = null

const modo = () => document.documentElement.getAttribute('data-mode') || 'light'

function mostrarApp() {
  app.innerHTML = `
    <div class="shell enter-shell">
      <aside class="side">
        <div class="logo" title="Lo de Carmi">LC</div>
        <nav class="nav" aria-label="Secciones">
          ${pantallas.map((p) => `<button type="button" data-id="${p.id}" aria-label="${p.titulo}">${ic(p.icono, 22)}<span>${p.titulo}</span><em class="badge" data-badge="${p.id}" hidden></em></button>`).join('')}
        </nav>
        <div class="acciones">
          <button type="button" data-tema aria-label="Cambiar modo claro u oscuro" title="Modo claro / oscuro">${ic(modo() === 'dark' ? 'sun' : 'moon', 20)}</button>
          <button type="button" data-salir aria-label="Salir" title="Salir">${ic('logout', 20)}</button>
        </div>
      </aside>
      <main id="contenido"></main>
    </div>
  `
  const contenido = document.getElementById('contenido')

  function ir(id) {
    const pantalla = pantallas.find((p) => p.id === id)
    app.querySelectorAll('.nav button[data-id]').forEach((b) => b.classList.toggle('on', b.dataset.id === id))
    pantalla.mostrar(contenido)
    window.scrollTo(0, 0)
  }

  app.querySelector('.side').addEventListener('click', (e) => {
    const boton = e.target.closest('button')
    if (!boton) return
    if (boton.hasAttribute('data-salir')) { supabase.auth.signOut(); return }
    if (boton.hasAttribute('data-tema')) {
      const nuevo = modo() === 'dark' ? 'light' : 'dark'
      document.documentElement.setAttribute('data-mode', nuevo)
      try { localStorage.setItem('lc_mode', nuevo) } catch (err) { /* sin storage */ }
      boton.innerHTML = ic(nuevo === 'dark' ? 'sun' : 'moon', 20)
      return
    }
    if (boton.dataset.id) ir(boton.dataset.id)
  })

  // Globitos con la cantidad de comandas pendientes y de cuentas por cobrar.
  const poner = (id, n) => {
    const el = app.querySelector(`[data-badge="${id}"]`)
    if (!el) return
    el.textContent = n
    el.hidden = !n
  }
  // Pedidos web: al llegar uno nuevo suena un aviso y se muestra un cartel.
  let vistos = null
  alDatos = () => {
    poner('cocina', D.orders.filter((o) => o.status === 'pendiente').length)
    poner('delivery', D.orders.filter((o) => o.entrega && o.status === 'pendiente').length)
    poner('caja', accounts().length)
    if (!D.cargado || D.error) return
    const web = D.orders.filter((o) => o.web && o.status !== 'anulado')
    if (vistos) {
      const nuevos = web.filter((o) => !vistos.has(o.id))
      if (nuevos.length) avisarPedidoWeb(nuevos)
    }
    vistos = new Set(web.map((o) => o.id))
  }
  bus.addEventListener('datos', alDatos)

  // Los datos del local se refrescan solos cada pocos segundos (y al volver a la pestaña).
  clearInterval(timer)
  timer = setInterval(() => { if (!document.hidden) cargar() }, 10000)
  document.addEventListener('visibilitychange', () => { if (!document.hidden) cargar() })

  ir('panel')
}

function sonar() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)()
    ;[0, 0.18, 0.36].forEach((t, i) => {
      const o = ctx.createOscillator(); const g = ctx.createGain()
      o.frequency.value = [880, 1175, 1568][i]
      g.gain.setValueAtTime(0.0001, ctx.currentTime + t)
      g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + t + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.16)
      o.connect(g).connect(ctx.destination); o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.18)
    })
    setTimeout(() => ctx.close(), 800)
  } catch (e) { /* sin audio */ }
}
function avisarPedidoWeb(nuevos) {
  sonar()
  const el = document.createElement('button')
  el.type = 'button'
  el.className = 'toast toast-web t-in'
  el.textContent = nuevos.length === 1
    ? `Nuevo pedido web #${nuevos[0].no} · ${nuevos[0].customer || ''} · tocá para verlo`
    : `${nuevos.length} pedidos web nuevos · tocá para verlos`
  el.addEventListener('click', () => { el.remove(); app.querySelector('.nav button[data-id="delivery"]')?.click() })
  document.body.appendChild(el)
  setTimeout(() => el.remove(), 12000)
}

function limpiar() {
  clearInterval(timer)
  if (alDatos) bus.removeEventListener('datos', alDatos)
  alDatos = null
}

function render(sesion) {
  limpiar()
  if (sesion) mostrarApp()
  else mostrarLogin(app)
}

// supabase-js guarda la sesión en localStorage y la renueva solo, así que al
// recargar getSession() la devuelve y no hay que loguearse de nuevo.
const { data } = await supabase.auth.getSession()
render(data.session)

// Después, cada login/logout dispara este evento. Ignoramos TOKEN_REFRESHED
// para no redibujar la pantalla cada vez que se renueva el token.
supabase.auth.onAuthStateChange((evento, sesion) => {
  if (evento === 'SIGNED_IN' || evento === 'SIGNED_OUT') render(sesion)
})
