const CLOSERS = String.raw`[,;:!)\]}>"']|%(?:22|27|29|2C|3A|3B|3E|5D|7D|21)|%C2%BB|%E2%80%(?:99|9D|A6)`
const SPACE_OR_DOT = String.raw`\.|%(?:2E|20|0A|0D)`

const TAIL = new RegExp(`(?:${CLOSERS}|${SPACE_OR_DOT})+$`, 'i')
/** Siete proveedores tienen un id de origen que termina en espacio o en punto: ahí esos dos no se tocan. */
const SUPPLIER_TAIL = new RegExp(`(?:${CLOSERS})+$`, 'i')

/**
 * La dirección sin la puntuación que un chat o un documento le pegó al final, o `null` si está bien.
 *
 * «Mirá (https://…/buyers/60-1).» se convierte en un enlace a `/buyers/60-1).`, y daba 404.
 * Sólo para páginas: la API y los archivos responden por el nombre exacto.
 */
export function pastedPathRedirect(url: string): string | null {
  // `//otro.sitio,` saldría como una dirección de otro dominio.
  if (!/^\/(?![/\\])/.test(url) || /^\/(?:api|_[a-z]+|rss)(?:\/|$)/i.test(url)) return null
  const cut = url.search(/[?#]/)
  const path = cut < 0 ? url : url.slice(0, cut)
  const clean = path.replace(/^\/(?:en\/)?suppliers\//i.test(path) ? SUPPLIER_TAIL : TAIL, '')
  // `X/USA88-0189189 (TIN)` es un id entero: su paréntesis se abrió adentro.
  if (clean === path || /(?:\(|%28)(?![^]*(?:\)|%29))/i.test(clean)) return null
  return (clean || '/') + (cut < 0 ? '' : url.slice(cut))
}
