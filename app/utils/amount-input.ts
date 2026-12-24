/**
 * Lee un monto como lo escribe una persona.
 *
 * Los campos de monto eran `type="number"`. Ahí el navegador descarta los puntos: quien escribía
 * `1.000.000` filtraba desde 10.000, y `500.000` en una alerta quedaba en 500. Nada lo avisaba.
 *
 * Un punto o una coma seguidos de tres cifras separan miles, en los dos idiomas: nadie filtra
 * compras por milésimos de peso. Con una o dos cifras, separan decimales.
 */

const THOUSANDS = /^\d{1,3}(?:([.,])\d{3})(?:\1\d{3})*$/
const THOUSANDS_AND_DECIMALS = /^(\d{1,3}(?:\.\d{3})+),\d{1,2}$|^(\d{1,3}(?:,\d{3})+)\.\d{1,2}$/
const PLAIN = /^\d+(?:[.,]\d{0,2})?$/

/** El monto, `null` si el campo está vacío o `undefined` si el texto no es un monto. */
export function parseAmountInput(raw: string | number | null | undefined): number | null | undefined {
  const text = String(raw ?? '').replace(/[\s$]/g, '')
  if (!text) return null
  if (THOUSANDS.test(text)) return Number(text.replace(/[.,]/g, ''))
  if (THOUSANDS_AND_DECIMALS.test(text)) {
    const decimal = Math.max(text.lastIndexOf('.'), text.lastIndexOf(','))
    return Number(`${text.slice(0, decimal).replace(/[.,]/g, '')}.${text.slice(decimal + 1)}`)
  }
  if (PLAIN.test(text)) return Number(text.replace(',', '.'))
  return undefined
}

/** ¿El mínimo quedó por encima del máximo? Un rango así no puede traer nada. */
export function isRangeInverted(from: number | null | undefined, to: number | null | undefined): boolean {
  return typeof from === 'number' && typeof to === 'number' && from > to
}
