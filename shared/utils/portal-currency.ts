/**
 * La moneda de un precio de Compras Estatales, por la sigla que publica la ficha.
 *
 * FUENTE: comprasestatales.gub.uy/comprasenlinea/jboss/reporteMonedas.do, leída el 24-12-2026. El feed
 * OCDS no publica todas: «U$S B», «U$S P», «GUAR» o «PAR» llegan sin moneda.
 *
 * Las que no están en la tabla no tienen cotización hoy: la Unidad de Ahorro Reajustable (UAR), la de
 * Alquileres (URA), las OHR, el DEG, el bolívar y las monedas que reemplazó el euro.
 */
const ISO_BY_SYMBOL: Record<string, string> = {
  "$": "UYU",
  "UR": "UYR",
  "UNIDAD INDEXADA": "UYI",
  "UI": "UYI",
  // Pizarra, interbancario, billete, cable, fondo y promedio.
  "U$S": "USD",
  "U$SB": "USD",
  "U$SC": "USD",
  "U$SF": "USD",
  "U$SP": "USD",
  "EUR": "EUR",
  "EURT": "EUR",
  "€": "EUR",
  "PAR": "ARS",
  "PARB": "ARS",
  "REAL": "BRL",
  "RB": "BRL",
  "GUAR": "PYG",
  "PCH": "CLP",
  "$COL": "COP",
  "MEX": "MXN",
  "£": "GBP",
  "FS": "CHF",
  "CS": "SEK",
  "CDAN": "DKK",
  "CNOR": "NOK",
  "ISLA": "ISK",
  "DC": "CAD",
  "DCAN": "CAD",
  "DAUS": "AUD",
  "DNEO": "NZD",
  "H$K": "HKD",
  "YEN": "JPY",
  "YUAN": "CNY",
  "WON": "KRW",
  "RBLO": "RUB",
  "RING": "MYR",
  "RUPI": "INR",
  "RAND": "ZAR",
};

/** El código ISO de «U$S B 10,00». `null` si la sigla no está en la tabla: nunca la leas como pesos. */
export function portalCurrency(price: string): string | null {
  const symbol = price.replace(/&nbsp;/g, " ").replace(/[-\d.,]+/g, " ").replace(/\s+/g, " ").trim().toUpperCase();
  return ISO_BY_SYMBOL[symbol] ?? ISO_BY_SYMBOL[symbol.replace(/ /g, "")] ?? null;
}
