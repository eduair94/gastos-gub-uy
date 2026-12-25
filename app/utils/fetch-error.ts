/**
 * El código HTTP de un fallo de `useFetch`. Devuelve 0 cuando el fallo no trae código.
 *
 * Un fallo de red o un tiempo agotado no traen código. Por eso el 0 cuenta como «no sé», nunca
 * como «no existe».
 */
export function fetchErrorStatus(error: unknown): number {
  const e = error as { statusCode?: number, response?: { status?: number } } | null | undefined
  return e?.statusCode ?? e?.response?.status ?? 0
}

/** El motivo que escribió el servidor en un `createError`. Vacío si el fallo no trae uno. */
export function serverReason(error: unknown): string {
  const e = error as { data?: { statusMessage?: string } } | null | undefined
  return e?.data?.statusMessage ?? ''
}

/**
 * Si un error de `useFetch` dejó a la página sin un dato que existe.
 *
 * No cuentan los 4xx que son una respuesta: pedido inválido, sin sesión, sin permiso o inexistente.
 * Cada página ya los muestra a su manera. El 429 sí cuenta: el dato existe y no llegó.
 */
export function isLoadFailure(error: unknown): boolean {
  return Boolean(error) && ![400, 401, 403, 404, 410].includes(fetchErrorStatus(error))
}

/**
 * Qué código tiene que contestar una página de detalle después de pedir su dato a la API.
 *
 * UN 5xx NO ES UN 404. Contestá 404 sólo en tres casos: la API dijo 404, la API dijo 400 porque
 * el identificador de la URL no tiene forma válida, o la API contestó bien y no trajo nada.
 * Cualquier otro fallo es transitorio y sale con su propio código, o con 503
 * cuando no trae código.
 *
 * POR QUÉ IMPORTA. Un 404 le dice al rastreador que la página ya no existe, y la saca del
 * índice. Un 503 le dice que vuelva más tarde. El 17-12-2026 diez notas del sitemap contestaron
 * 404 en una ráfaga de segundos y un minuto después contestaban 200.
 *
 * Devuelve `null` cuando la página tiene su dato y sigue.
 */
export function detailFetchStatus(error: unknown, hasData: boolean): number | null {
  const status = fetchErrorStatus(error)
  if (status === 404 || status === 400 || (!error && !hasData)) return 404
  if (!error) return null
  return status >= 400 ? status : 503
}

const RETRY_MESSAGE = 'No pudimos cargar esta página. Probá de nuevo en unos segundos.'

/**
 * Corta el render cuando la API falló por una causa transitoria. Un 404 de la API no corta nada.
 *
 * Usala en las páginas que muestran su propio panel de «no encontrado»: después de esta
 * llamada, todo error que queda es un 404 de verdad.
 */
export function throwIfTransientFetchError(error: unknown): void {
  const statusCode = detailFetchStatus(error, true)
  if (statusCode === null || statusCode === 404) return
  throw createError({ statusCode, statusMessage: RETRY_MESSAGE, fatal: true })
}

/**
 * Corta el render de una página de detalle cuando su dato falta. Usa `detailFetchStatus`.
 *
 * `notFoundMessage` es el texto del 404. Los otros códigos llevan un texto fijo de «probá de
 * nuevo», porque el lector no puede hacer otra cosa.
 */
export function throwDetailFetchError(error: unknown, hasData: boolean, notFoundMessage: string): void {
  throwIfTransientFetchError(error)
  if (detailFetchStatus(error, hasData) === 404) {
    throw createError({ statusCode: 404, statusMessage: notFoundMessage, fatal: true })
  }
}
