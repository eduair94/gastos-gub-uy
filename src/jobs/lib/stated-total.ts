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
 *
 * ADVERTENCIA. Un total equivocado reemplaza un monto bueno y queda fijo en `verifiedOverride`. Ante la
 * duda la función devuelve `null`: un rótulo de precio por hora, por mes o por unidad, o de garantía, no
 * es un total. Un importe mayor escrito sin separador de miles también anula la respuesta.
 */
export interface StatedTotal { currency: "UYU" | "USD" | "EUR"; amount: number }

/** «461.611,00» y «298:991.429,98»: el portal usa el punto o los dos puntos como separador. */
const AMOUNT = String.raw`\d{1,3}(?:[.:]\d{3})+(?:,\d{1,3})?(?![.:,]?\d|\s[.:,]\d)`;
const ANY_AMOUNT = new RegExp(String.raw`(?<![\d.:,])${AMOUNT}`, "g");
const SIGN = String.raw`(?:U\$S|US\$|USD|EUR|€|\$U?)`;
const LABELLED = new RegExp(String.raw`((?:total|monto|importe)[^$€]{0,120}?)(${SIGN})\s*(${AMOUNT})(?=([^$€]{0,40}))`, "gi");
/** El rótulo de un precio o de una garantía, y no del total de la compra. */
const PARTIAL_LABEL = /\bhora|\bmes\b|mensual|\bdiari[oa]|unitari|tonelada|garant[ií]a|\bcada un|\bc\/u\b/i;
/** Lo que sigue al importe y lo vuelve un precio: «$ 45.600,00 por unidad». */
const RATE_SUFFIX = /^[\s.,-]*(?:\([^)]*\)\s*)?(?:por|la|cada|c\/|\/)\s*(?:hora|mes|d[ií]a|unidad|tonelada|un\b|u\b)|^[\s.,-]*mensual/i;
/** «$ 140000000», «139900000 pesos» y «$ 1,234,567.00». Un RUT o un teléfono no tienen moneda. */
const UNSEPARATED = new RegExp(String.raw`${SIGN}\s*(\d{4,})(?![\d.:])|(?<![\d.:,])(\d{4,})(?:,\d{1,2})?\s*(?:pesos|d[oó]lares|euros)`, "gi");
const ENGLISH = /(?<![\d.:,])\d{1,3}(?:,\d{3}){2,}(?:\.\d+)?(?![\d,])/g;

const toNumber = (text: string): number => Number(text.replace(/[.:]/g, "").replace(",", "."));

function largestAmount(text: string): number {
  return Math.max(
    0,
    ...(text.match(ANY_AMOUNT) ?? []).map(toNumber),
    ...[...text.matchAll(UNSEPARATED)].map(([, signed, named]) => Number(signed ?? named)),
    ...(text.match(ENGLISH) ?? []).map((amount) => Number(amount.replace(/,/g, ""))),
  );
}

function currencyOf(sign: string): StatedTotal["currency"] {
  if (/EUR|€/i.test(sign)) return "EUR";
  return /^\$U?$/i.test(sign) ? "UYU" : "USD";
}

export function statedTotal(text: string): StatedTotal | null {
  const largest = largestAmount(text);
  for (const [, label, sign, amount, after] of text.matchAll(LABELLED)) {
    if (toNumber(amount!) !== largest || PARTIAL_LABEL.test(label!) || RATE_SUFFIX.test(after!)) continue;
    return { currency: currencyOf(sign!), amount: largest };
  }
  return null;
}

/**
 * Desde cuántas veces el importe de la resolución corrige el total.
 *
 * MEDIDO el 24-12-2026 sobre 347 resoluciones de compras de más de 100 M: 270 coinciden con el feed
 * (entre 0,4 y 2 veces), 48 no declaran el total y 29 lo contradicen por 53 veces o más. El umbral de 100
 * deja sin corregir cuatro de esas 29. Un umbral de 50 las toma, pero también toma un precio mensual por
 * 60 meses mal rotulado: reemplaza un total bueno.
 */
export const STATED_RATIO_MIN = 100;
