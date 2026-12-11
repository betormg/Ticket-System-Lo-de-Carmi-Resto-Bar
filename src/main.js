// Punto de entrada de la app. Vite carga este archivo desde index.html.
import './style.css'
import { supabase } from './supabase.js'
import { mostrarLogin } from './pantallas/login.js'
import { mostrarCaja } from './pantallas/caja.js'
import { mostrarMenu } from './pantallas/menu.js'
import { mostrarStock } from './pantallas/stock.js'
import { mostrarPedidos } from './pantallas/pedidos.js'
import { mostrarReportes } from './pantallas/reportes.js'

const app = document.getElementById('app')

// Pantallas disponibles. "principal" = va en la barra de abajo del celular;
// las otras quedan dentro de "Más" (en la compu se ven todas arriba).
const pantallas = [
  { id: 'caja', titulo: 'Caja', mostrar: mostrarCaja, principal: true },
  { id: 'pedidos', titulo: 'Pedidos', mostrar: mostrarPedidos, principal: true },
  { id: 'stock', titulo: 'Stock', mostrar: mostrarStock, principal: true },
  { id: 'menu', titulo: 'Menú', mostrar: mostrarMenu },
  { id: 'reportes', titulo: 'Reportes', mostrar: mostrarReportes },
]

// Dos navegaciones con los mismos botones: arriba en la compu, abajo en el celular
// (al alcance del pulgar). El CSS muestra una u otra según el ancho de pantalla.
function mostrarApp() {
  const boton = (p) => `<button type="button" data-ir="${p.id}">${p.titulo}</button>`
  app.innerHTML = `
    <nav class="nav-arriba" aria-label="Pantallas">
      <span class="nav-marca">Lo de Carmi</span>
      ${pantallas.map(boton).join('')}
      <button type="button" class="nav-salir" data-salir>Salir</button>
    </nav>
    <main id="contenido"></main>
    <nav class="nav-abajo" aria-label="Pantallas">
      ${pantallas.filter((p) => p.principal).map(boton).join('')}
      <button type="button" data-mas aria-expanded="false" aria-controls="hoja-mas">Más</button>
    </nav>
    <div class="velo" data-cerrar-mas hidden></div>
    <div class="hoja hoja-mas" id="hoja-mas" hidden>
      ${pantallas.filter((p) => !p.principal).map(boton).join('')}
      <button type="button" class="nav-salir" data-salir>Salir</button>
    </div>
  `
  const contenido = document.getElementById('contenido')
  const hojaMas = app.querySelector('.hoja-mas')
  const veloMas = app.querySelector('[data-cerrar-mas]')
  const btnMas = app.querySelector('[data-mas]')

  function abrirMas(abrir) {
    hojaMas.hidden = !abrir
    veloMas.hidden = !abrir
    btnMas.setAttribute('aria-expanded', String(abrir))
  }

  function ir(id) {
    const pantalla = pantallas.find((p) => p.id === id)
    abrirMas(false)
    app.querySelectorAll('[data-ir]').forEach((b) => {
      const activa = b.dataset.ir === id
      b.classList.toggle('activa', activa)
      if (activa) b.setAttribute('aria-current', 'page')
      else b.removeAttribute('aria-current')
    })
    // "Más" se marca cuando la pantalla activa está adentro de esa hoja.
    btnMas.classList.toggle('activa', !pantalla.principal)
    window.scrollTo(0, 0)
    pantalla.mostrar(contenido)
  }

  // Un solo listener para todos los botones de navegación (delegación de eventos).
  app.addEventListener('click', (e) => {
    const b = e.target.closest('[data-ir], [data-salir], [data-mas], [data-cerrar-mas]')
    if (!b) return
    if (b.hasAttribute('data-salir')) supabase.auth.signOut()
    else if (b.hasAttribute('data-mas')) abrirMas(hojaMas.hidden)
    else if (b.hasAttribute('data-cerrar-mas')) abrirMas(false)
    else ir(b.dataset.ir)
  })
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !hojaMas.hidden) abrirMas(false)
  })

  ir(pantallas[0].id)
}

function render(sesion) {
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
