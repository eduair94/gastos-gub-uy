/**
 * El texto de una página ya renderizada, en Markdown liviano, para que lo lea un modelo.
 *
 * Lee sólo el HTML que arma este sitio. No es un conversor general: descarta lo que no se lee (dibujos,
 * botones, estilos) y conserva títulos, listas, filas de tabla y los enlaces a las fuentes.
 */
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: ' ' }

export function decodeEntities(text: string): string {
  return text.replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|(\w{2,8}));/gi, (all, hex, decimal, name) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? all
    const code = Number.parseInt(hex ?? decimal, hex ? 16 : 10)
    return code > 0 && code <= 0x10FFFF ? String.fromCodePoint(code) : ''
  })
}

const UNREAD = 'script|style|svg|noscript|template|button|select|iframe|video|canvas|form'

/** El contenido principal: lo que va dentro de `<div id="contenido">`, sin el menú ni el pie. */
export function mainContent(html: string): string {
  const start = html.indexOf('id="contenido"')
  const end = html.lastIndexOf('</main>')
  return start >= 0 && end > start ? html.slice(html.indexOf('>', start) + 1, end) : ''
}

export function htmlToText(html: string, site = ''): string {
  let text = html.replace(/<!--[\s\S]*?-->/g, '')
  // Dos pasadas: un `<svg>` puede estar dentro de un `<button>`.
  for (let i = 0; i < 2; i++) text = text.replace(new RegExp(`<(${UNREAD})\\b[^>]*>[\\s\\S]*?</\\1>`, 'gi'), ' ')

  text = text
    .replace(/<a\b[^>]*?\bhref="([^"#]+)[^"]*"[^>]*>([\s\S]*?)<\/a>/gi, (_, href: string, label: string) => {
      const name = label.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
      const url = href.startsWith('/') ? site + href : href
      return name && /^https?:/.test(url) ? ` [${name}](${url}) ` : ` ${name} `
    })
    .replace(/<h([1-6])\b[^>]*>/gi, (_, level: string) => `\n\n${'#'.repeat(Number(level))} `)
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<\/t[dh]>\s*<t[dh]\b[^>]*>/gi, ' | ')
    .replace(/<br\b[^>]*>/gi, '\n')
    .replace(/<\/?(?:h[1-6]|p|tr|table|ul|ol|dl|blockquote|section|article|header|figure)\b[^>]*>/gi, '\n\n')
    .replace(/<\/?(?:div|dt|dd|figcaption|summary)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')

  return decodeEntities(text)
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/ +([,.;:)])/g, '$1')
    .trim()
}

/** Corta por párrafo en partes de hasta `size` caracteres. */
export function splitText(text: string, size: number): string[] {
  const parts: string[] = []
  let rest = text
  while (rest.length > size) {
    const at = rest.lastIndexOf('\n\n', size)
    const cut = at > size / 2 ? at : size
    parts.push(rest.slice(0, cut).trim())
    rest = rest.slice(cut).trim()
  }
  parts.push(rest)
  return parts
}
