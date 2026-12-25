/** De a dos: la caja también atiende al sitio en vivo mientras se prueba el build nuevo. */
const PARALLEL = 2
const PAGE_TIMEOUT_MS = 20_000

/**
 * Abre cada ruta en `base`. `broken` son las que dan 500 y no se recuperan. `silent` son las que no
 * contestaron: no prueban nada, y quien llama tiene que mirar si el servidor sigue vivo.
 *
 * Un import que falta compila bien y rompe la página al abrirla. El 24-12-2026 /analytics/senales
 * estuvo caída tres horas por eso. Sólo cuenta el 500: un 503 o una demora son de la base o de la
 * carga, no del build.
 */
export async function brokenPages(base, routes, request = fetch) {
  const statusOf = async (path) => {
    try {
      const res = await request(base + path, { redirect: 'manual', signal: AbortSignal.timeout(PAGE_TIMEOUT_MS) })
      await res.arrayBuffer()
      return res.status
    }
    catch { return 0 }
  }
  const queue = routes.filter(r => !r.session).map(r => r.path)
  const broken = []
  const silent = []
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    for (let path = queue.shift(); path; path = queue.shift()) {
      const first = await statusOf(path)
      const last = first === 500 || !first ? await statusOf(path) : first
      if (last === 500 || (first === 500 && !last)) broken.push(path)
      else if (!last) silent.push(path)
    }
  }))
  return { broken: broken.sort(), silent: silent.sort() }
}
