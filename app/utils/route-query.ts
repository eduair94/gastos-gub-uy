/**
 * Lectores de `route.query`. Un valor puede ser un texto, `null` (`?q`) o una lista (`?q=a&q=b`).
 *
 * Los listados leían `route.query.search as string`. Con el parámetro repetido llegaba una lista,
 * `.trim()` no existía y la página respondía 500.
 */

/** El texto de un parámetro. Si viene repetido vale el primero. */
export function queryText(value: unknown, fallback = ''): string {
  const first = Array.isArray(value) ? value[0] : value
  return typeof first === 'string' ? first : fallback
}

/**
 * El número de página de un `?page=`. Todo lo que no es un entero positivo es la página 1.
 * Cada listado lo leía con `Number()`: `?page=-3` mostraba «Página -3» y `?page=abc`, «Página —».
 */
export function pageFromQuery(queryPage: unknown): number {
  const page = Number(queryText(queryPage))
  return Number.isSafeInteger(page) && page > 0 ? page : 1
}

/** El año de una URL, o vacío si no son cuatro dígitos: la API contesta 400 a un año inválido. */
export function yearFromQuery(value: unknown): string {
  return /^\d{4}$/.exec(queryText(value))?.[0] ?? ''
}
