import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const PAGES = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'app', 'pages')

/** Un ejemplo real por cada ruta con parámetro. Si el dato deja de existir, elegí otro. */
export const EXAMPLES = {
  '/blog/[slug]': '/blog/resumen-semanal-2026-07-27',
  '/buyers/[id]': '/buyers/98-1',
  '/canales-youtube/[slug]': '/canales-youtube/arce',
  '/contracts/[id]': '/contracts/adjudicacion-53193',
  '/curros/[slug]': '/curros/buena-estrella-asse-limpieza',
  '/gastos/[year]': '/gastos/2024',
  '/investigaciones/casos/[slug]': '/investigaciones/casos/aceleradores-radioterapia-sin-software-asse',
  '/investigaciones/diario/[slug]': '/investigaciones/diario/2026-12-24-azucar-sobre',
  '/investigaciones/informes/[fecha]': '/investigaciones/informes/2026-12-31',
  // Es una nota inventada que siempre existe: ver `exampleNote`.
  '/investigaciones/sin-respuesta/[id]': '/investigaciones/sin-respuesta/ejemplo',
  '/investigaciones/temas/[tema]': '/investigaciones/temas/agua',
  '/llamados/[compraId]': '/llamados/1353929',
  '/parlamento/[videoId]': '/parlamento/_OZ3gdhqyn4',
  '/products/[code]': '/products/7843',
  '/recopilatorios/[slug]': '/recopilatorios/carnaval-montevideo',
  '/seguimientos/[slug]': '/seguimientos/ley-de-competitividad',
  '/suppliers/[...id]': '/suppliers/R/213815180017',
}

/** `app/pages/buyers/index.vue` → `/buyers`. */
export function routeOf(file) {
  const route = `/${file.replaceAll('\\', '/').replace(/\.vue$/, '')}`
  return route.replace(/\/index$/, '') || '/'
}

/**
 * Todas las rutas del sitio, con una dirección que se puede abrir.
 * `session` marca las que piden una cuenta: sin ella, el sitio muestra el ingreso.
 */
export function listPageRoutes(dir = PAGES) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith('.vue'))
    .map((entry) => {
      const file = relative(dir, join(entry.parentPath, entry.name))
      const route = routeOf(file)
      const path = route.includes('[') ? EXAMPLES[route] : route
      if (!path) throw new Error(`${route} lleva un parámetro: agregá un ejemplo en scripts/lib/page-routes.mjs`)
      const session = /middleware:\s*'auth'/.test(readFileSync(join(dir, file), 'utf8'))
      return { file: file.replaceAll('\\', '/'), route, path, session }
    })
    .sort((a, b) => a.path.localeCompare(b.path))
}
