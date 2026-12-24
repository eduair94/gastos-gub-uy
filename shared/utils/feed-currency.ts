/**
 * La moneda de un precio del feed cuando el feed no la publica.
 *
 * Compras Estatales tiene tres dólares: «U$S», «U$S B» (billete) y «U$S P» (promedio). El feed OCDS
 * sólo codifica el primero. Los otros dos llegan con `currency: null`, y el cálculo del total los
 * sumaba como pesos: el dragado de ANP a SDC do Brasil (i456970) figuraba por $ 40,5 millones y la
 * ficha oficial publica U$S 40,5 millones.
 *
 * MEDIDO el 24-12-2026 contra la ficha oficial de las 784 compras sin moneda de mayor monto desde 2013:
 * en 777 el hueco son dólares (99,1 %). Las otras siete tienen guaraníes, pesos argentinos, coronas
 * suecas, pesetas, dólares neozelandeses o una unidad de cuenta. El USD es entonces una suposición: el
 * cargador la marca con `currencyInferred` y src/jobs/verify-currencies.ts la confirma contra la ficha.
 * Antes de 2013 esas otras monedas son más comunes, así que ahí la moneda sigue siendo desconocida.
 */
export const MISSING_CURRENCY_IS_USD_SINCE = new Date("2013-01-01T00:00:00Z");

interface PricedItem {
  unit?: { value?: { amount?: number | null; currency?: string | null } | null } | null;
}

interface AwardLike {
  items?: PricedItem[] | null;
}

const lacksCurrency = (item: PricedItem): boolean => {
  const value = item.unit?.value;
  return !!value && typeof value.amount === "number" && value.amount !== 0 && !value.currency;
};

/** La regla vale para la fecha de publicación del release. */
export function missingCurrencyIsUsd(date: Date | string | null | undefined): boolean {
  const at = date ? new Date(date).getTime() : NaN;
  return at >= MISSING_CURRENCY_IS_USD_SINCE.getTime();
}

/**
 * Escribe USD en cada precio sin moneda de las adjudicaciones. Devuelve los renglones que completó,
 * como `adjudicación.renglón`, para que una reparación los pueda registrar. Todo escritor de `releases` la llama ANTES de calcular `amount`.
 */
export function fillMissingCurrency(awards: AwardLike[] | null | undefined, date: Date | string | null | undefined): string[] {
  if (!Array.isArray(awards) || !missingCurrencyIsUsd(date)) return [];
  const filled: string[] = [];
  for (const [a, award] of awards.entries()) {
    for (const [i, item] of (award?.items ?? []).entries()) {
      if (!lacksCurrency(item)) continue;
      item.unit!.value!.currency = "USD";
      filled.push(`${a}.${i}`);
    }
  }
  return filled;
}
