import { pageFromQuery } from '../utils/route-query'

/**
 * «Atrás» y «Adelante» del navegador entre las páginas de una lista.
 *
 * Cada vista escribe su URL con `replace`, que es lo correcto para un filtro que se tipea. Para el
 * cambio de página dejaba el historial vacío: con «Atrás» en la página 5 se salía de la lista.
 * El paginador agrega la entrada con `visit()` y devuelve la página cuando la URL cambia sola.
 */
export function usePagerHistory(options: {
  /** La página que muestra la lista. */
  page: () => number
  /** La clave de la query con el número de página. `null` si la vista no la escribe en la URL. */
  queryKey: () => string | null
  /** Avisa a la vista que la página cambió. */
  change: (page: number) => void
}) {
  const route = useRoute()
  const router = useRouter()

  // Al salir a otra vista la query cambia antes de desmontar. Sin este control, la lista escribiría
  // su página en la URL de destino.
  const ownPath = route.path

  watch(() => {
    const key = options.queryKey()
    return key ? route.query[key] : undefined
  }, (raw) => {
    if (!options.queryKey() || route.path !== ownPath) return
    const target = pageFromQuery(raw)
    if (target !== options.page()) options.change(target)
  })

  /**
   * Va a una página y deja una entrada en el historial.
   * El orden importa: la vista contesta a `change` con un `replace`, que cancelaría un `push` pendiente.
   */
  async function visit(page: number, href: string | undefined): Promise<void> {
    if (href) await router.push(href)
    options.change(page)
  }

  return { visit }
}
