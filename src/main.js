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
  alDatos = () => {
    poner('cocina', D.orders.filter((o) => o.status === 'pendiente').length)
    poner('caja', accounts().length)
  }
  bus.addEventListener('datos', alDatos)

  // Los datos del local se refrescan solos cada pocos segundos (y al volver a la pestaña).
  clearInterval(timer)
  timer = setInterval(() => { if (!document.hidden) cargar() }, 10000)
  document.addEventListener('visibilitychange', () => { if (!document.hidden) cargar() })

  ir('panel')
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
