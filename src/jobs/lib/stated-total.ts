/**
 * El total de la compra que dice la resolución firmada.
 *
 * POR QUÉ HACE FALTA. La ficha del portal multiplica cantidad por precio, igual que el feed. Cuando el
 * organismo carga el monto en la cantidad, la ficha repite el error. UTE publica 850.000 unidades a
 * $ 461.611, o sea $ 392.369 millones, por un alambrado de $ 820.652 (compra 1154329). La resolución
 * adjunta dice el monto real.
 *
 * LA REGLA. El total es el mayor importe del documento y tiene un rótulo de total delante. Si el mayor
 * importe no tiene rótulo, el documento no declara el total: ANCAP publica sólo precios por tonelada.
 */
export interface StatedTotal { currency: "UYU" | "USD" | "EUR"; amount: number }

/** «461.611,00» y «298:991.429,98»: el portal usa el punto o los dos puntos como separador. */
const AMOUNT = String.raw`\d{1,3}(?:[.:]\d{3})+(?:,\d{1,3})?(?![.:,]?\d|\s[.:,]\d)`;
const ANY_AMOUNT = new RegExp(String.raw`(?<![\d.:,])${AMOUNT}`, "g");
const LABELLED = new RegExp(String.raw`(?:total|monto|importe)[^$€]{0,120}?(U\$S|US\$|USD|EUR|€|\$U?)\s*(${AMOUNT})`, "gi");

const toNumber = (text: string): number => Number(text.replace(/[.:]/g, "").replace(",", "."));

function currencyOf(sign: string): StatedTotal["currency"] {
  if (/EUR|€/i.test(sign)) return "EUR";
  return /^\$U?$/i.test(sign) ? "UYU" : "USD";
}

export function statedTotal(text: string): StatedTotal | null {
  const largest = Math.max(0, ...(text.match(ANY_AMOUNT) ?? []).map(toNumber));
  for (const [, sign, amount] of text.matchAll(LABELLED)) {
    if (toNumber(amount!) === largest) return { currency: currencyOf(sign!), amount: largest };
  }
  return null;
}

/**
 * Desde cuántas veces el importe de la resolución corrige el total.
 *
 * MEDIDO el 24-12-2026 sobre 347 resoluciones de compras de más de 100 M: 270 coinciden con el feed
 * (entre 0,4 y 2 veces), 48 no declaran el total y 29 lo contradicen por 53 veces o más. Entre 2 y 53 no
 * hay ninguna. El margen cubre un total parcial: un renglón de cinco no explica un factor de cincuenta.
 */
export const STATED_RATIO_MIN = 50;
