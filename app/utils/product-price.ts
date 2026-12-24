/** Una fila de `item_price_baselines`: precios de un artículo en una moneda y una unidad, 36 meses. */
export interface PriceUnit {
  currency: string
  unitName?: string | null | undefined
  n: number
  p25: number
  p50: number
  p75: number
}

/** Con menos compras que éstas, un percentil no dice nada. */
export const MIN_PRICE_SAMPLES = 5

/**
 * Dispersión máxima entre p75 y p25 para publicar la mediana sola, sin su rango al lado.
 *
 * Un código de catálogo puede juntar artículos distintos («construcción de piscina» va de 0,3 a
 * 28 millones). Ahí la mediana no es el precio de nada. Medido el 24-12-2026: 9.034 de los 14.066
 * artículos con referencia quedan dentro del límite, antes de descontar obras y servicios.
 */
export const MAX_PRICE_SPREAD = 3

/** Las referencias con muestra suficiente, en el orden en que llegan (de más a menos compras). */
export function usablePriceUnits<T extends PriceUnit>(units: readonly T[] | null | undefined): T[] {
  return (units ?? []).filter(u => u.n >= MIN_PRICE_SAMPLES)
}

/** Lo que hace falta saber del artículo para decidir si su mediana es un precio. */
export interface PricedProduct<T extends PriceUnit = PriceUnit> {
  priceUnits?: readonly T[] | null | undefined
  isService?: boolean | null | undefined
  rubroPath?: string | null | undefined
}

/** Familia 6 del catálogo SICE: construcciones, mejoras y reparaciones extraordinarias. */
const WORKS_FAMILY = '6'

/**
 * True cuando la «unidad» es el trabajo entero, y no algo que se compre suelto.
 *
 * Una obra o un servicio cotizado por «unidad» cuesta según su alcance. «Guardia de seguridad:
 * $ 736.544 la unidad» no es el precio de nada. Por mes, por hora o por metro sí se comparan.
 */
function unitIsWholeJob(product: PricedProduct, unitName: string): boolean {
  const jobs = !!product.isService || product.rubroPath?.split('.')[0] === WORKS_FAMILY
  return jobs && unitName.trim().toLowerCase() === 'unidad'
}

/**
 * La referencia que resume al artículo en una frase, o `null` si no hay una honesta.
 * Mira sólo la que tiene más compras: elegir otra porque dispersa menos sería elegir el resultado.
 */
export function headlinePrice<T extends PriceUnit>(product: PricedProduct<T> | null | undefined): T | null {
  const main = usablePriceUnits(product?.priceUnits)[0]
  if (!product || !main || !(main.p25 > 0) || !main.unitName) return null
  if (unitIsWholeJob(product, main.unitName)) return null
  return main.p75 / main.p25 <= MAX_PRICE_SPREAD ? main : null
}
