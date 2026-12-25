/** De a dos: la caja también atiende al sitio en vivo mientras se prueba el build nuevo. */
const PARALLEL = 2
const PAGE_TIMEOUT_MS = 20_000

/**
 * Abre cada ruta en `base` y devuelve las que dan 500 dos veces seguidas.
 *
 * Un import que falta compila bien y rompe la página al abrirla. El 24-12-2026 /analytics/senales
 * estuvo caída tres horas por eso. Sólo cuenta el 500: un 503 o una demora son de la base o de la
 * carga, no del build.
 */
export async function brokenPages(base, routes, request = fetch) {
  const fails = async (path) => {
    try {
      const res = await request(base + path, { redirect: 'manual', signal: AbortSignal.timeout(PAGE_TIMEOUT_MS) })
      await res.arrayBuffer()
      return res.status === 500
    }
    catch { return false }
  }
  const queue = routes.filter(r => !r.session).map(r => r.path)
  const broken = []
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    for (let path = queue.shift(); path; path = queue.shift()) {
      if (await fails(path) && await fails(path)) broken.push(path)
    }
  }))
  return broken.sort()
}
