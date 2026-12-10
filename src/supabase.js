// Cliente único de Supabase. Las variables VITE_* se leen de .env;
// Vite solo expone al navegador las que empiezan con VITE_.
import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

// Vite "hornea" las variables en el build: si en Vercel faltan al momento de
// construir, la app queda rota. Este error lo hace evidente en la consola.
if (!url || !key) {
  const app = document.getElementById('app')
  if (app) {
    app.innerHTML =
      '<div style="max-width:460px;margin:15vh auto;padding:24px;font-family:sans-serif;line-height:1.5">' +
      '<h2>Falta configurar la base de datos</h2>' +
      '<p>Esta versión se construyó sin <b>VITE_SUPABASE_URL</b> y <b>VITE_SUPABASE_PUBLISHABLE_KEY</b>. ' +
      'En Vercel &gt; Settings &gt; Environment Variables, marcá también <b>Preview</b> en ambas y volvé a desplegar.</p></div>'
  }
  throw new Error(
    'Faltan VITE_SUPABASE_URL o VITE_SUPABASE_PUBLISHABLE_KEY. ' +
      'Cargalas en .env (local) o en Vercel > Settings > Environment Variables y volvé a desplegar.'
  )
}

export const supabase = createClient(url, key)
