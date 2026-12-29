/**
 * Las reglas del control automático de `/comparativa`. Sin red y sin base: las usan el job
 * `src/jobs/check-tender-services.ts`, el endpoint `/api/comparativa/estado` y su test.
 */

/** Un servicio de la tabla sale como caído recién con dos controles seguidos sin respuesta. */
export const DOWN_AFTER = 2;

/** El dominio de una dirección, sin `www.`. Vacío si no es una dirección. */
export function hostOf(url: string): string {
  try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; }
}

/** ¿Es el mismo sitio que alguno de la lista? «alertas.uy» y «licitaciones.alertas.uy» son el mismo. */
export function isKnownHost(host: string, known: Iterable<string>): boolean {
  for (const k of known) if (host === k || host.endsWith(`.${k}`) || k.endsWith(`.${host}`)) return true;
  return false;
}

/** Dominios que nunca son un servicio de alertas: el Estado, este sitio, redes, tiendas de apps y buscadores. */
const NEVER = /(^|\.)(gub\.uy|edu\.uy|checkleaked\.cc|google\.[a-z.]+|facebook\.com|instagram\.com|linkedin\.com|x\.com|twitter\.com|tiktok\.com|youtube\.com|apple\.com|github\.com|medium\.com)$/;
export const canBeService = (host: string): boolean => host.includes(".") && !NEVER.test(host);

const CURRENCY = "USD|US\\$|U\\$S|UYU|\\$U|EUR|€|\\$";
const NUMBER = "\\d+(?:[.,]\\d+)*";
const CURRENCY_FIRST = new RegExp(`(?<![\\p{L}$])(${CURRENCY})\\s*(${NUMBER})`, "giu");
const NUMBER_FIRST = new RegExp(`(?<![\\d.,])(${NUMBER})\\s*(USD|US\\$|U\\$S|UYU|EUR|€)`, "giu");

/** «2.500», «2,500» y «2500» son 2500. «25,50» y «25.50» son 25,5: tres cifras al final son miles. */
function amountOf(written: string): number {
  const cut = Math.max(written.lastIndexOf("."), written.lastIndexOf(","));
  if (cut < 0 || written.length - cut === 4) return Number(written.replace(/[.,]/g, ""));
  return Number(`${written.slice(0, cut).replace(/[.,]/g, "")}.${written.slice(cut + 1)}`);
}

const currencyOf = (written: string): string =>
  /^(USD|US\$|U\$S)$/i.test(written) ? "USD" : /^(EUR|€)$/i.test(written) ? "EUR" : "$";

/** Los precios de un texto como moneda y número. */
function pricesIn(text: string): Set<string> {
  return new Set([
    ...[...text.matchAll(CURRENCY_FIRST)].map(m => `${currencyOf(m[1]!)} ${amountOf(m[2]!)}`),
    ...[...text.matchAll(NUMBER_FIRST)].map(m => `${currencyOf(m[2]!)} ${amountOf(m[1]!)}`),
  ]);
}

/** ¿El texto publica este precio? Compara moneda y número: «US$ 25,00» es «USD 25», y «USD 250» no. */
export function showsPrice(text: string, price: string): boolean {
  const published = pricesIn(text);
  const wanted = [...pricesIn(price)];
  return wanted.length > 0 && wanted.some(p => published.has(p));
}

export const missingPrices = (text: string, prices: string[]): string[] => prices.filter(p => !showsPrice(text, p));

/** Los precios por mes que publica una página, tal cual están escritos. Hasta seis. */
export function monthlyPrices(text: string): string[] {
  const found = text.replace(/\s+/g, " ")
    .matchAll(/((?:USD|US\$|U\$S|UYU|€|\$U?) ?\d[\d.,]*\d|(?:USD|US\$|U\$S|UYU|€|\$U?) ?\d|\b\d[\d.,]* USD)(?=[^\d]{0,24}\b(?:mes|mensual(?:es)?|month)\b)/gi);
  return [...new Set([...found].map(m => m[1]!))].slice(0, 6);
}

const flat = (text: string): string => text.toLowerCase().replace(/\s+/g, " ").trim();

/** ¿La frase está escrita tal cual en la página? Mira letras, no mayúsculas ni saltos de línea. */
export const quotes = (text: string, quote: string): boolean => flat(quote).length > 0 && flat(text).includes(flat(quote));

/** Un texto más corto que esto no es la página: es un sitio que se arma en el navegador o un bloqueo. */
export const MIN_PAGE_TEXT = 400;

export interface FoundVerdict {
  isAlertService: boolean;
  coversUruguay: boolean;
  name: string;
  quote: string;
  price: string;
}

/**
 * Lo que se publica de un servicio detectado, o el motivo para no publicarlo.
 *
 * El modelo propone y el texto de la página decide: el nombre, la frase y el precio tienen que estar
 * escritos ahí. Una página puede traer instrucciones para el modelo, y así no llegan al sitio.
 */
export function acceptFound(verdict: FoundVerdict, text: string, host: string):
  { ok: true; name: string; quote: string; price: string | null } | { ok: false; reason: string } {
  if (!verdict.isAlertService) return { ok: false, reason: "no es un servicio de alertas de licitaciones" };
  if (!verdict.coversUruguay || !(/uruguay/i.test(text) || /\.uy$/.test(host))) return { ok: false, reason: "no cubre Uruguay" };
  const name = verdict.name.trim();
  const quote = verdict.quote.replace(/\s+/g, " ").trim();
  const letters = name.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (letters.length < 2 || name.length > 60 || !(quotes(text, name) || host.includes(letters))) {
    return { ok: false, reason: "el nombre no está en la página" };
  }
  if (quote.length < 25 || quote.length > 240 || !quotes(text, quote)) return { ok: false, reason: "la frase no está en la página" };
  if (!/licitaci|llamado|pliego|compras? (estatal|p[úu]blica)|proveedor|contrat|estado/i.test(quote)) return { ok: false, reason: "la frase no habla de licitaciones" };
  const price = verdict.price.replace(/\s+/g, " ").trim();
  return { ok: true, name, quote, price: price.length <= 40 && /\d/.test(price) && quotes(text, price) ? price : null };
}
