import { Marked, type Tokens } from 'marked'

/**
 * El texto del modelo como HTML seguro. El HTML crudo y las imágenes se descartan: una respuesta
 * manipulada podría mandar datos a otro servidor con una imagen. Un enlace queda sólo si es http(s).
 */
const escapeAttr = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/**
 * El texto entre marcas. CUIDADO: `marked` da por escapado lo que sigue a un `<kbd>` o un `<code>`, y ahí
 * `<img/src=x onerror=…>` salía crudo. Acá se escapa siempre. Una entidad ya escrita queda como está.
 */
const escapeText = (value: string) => value
  .replace(/&(?!(?:#\d{1,7}|#x[a-f\d]{1,6}|\w+);)/gi, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')

type Inline = { parser: { parseInline: (tokens: Tokens.Generic[]) => string } }

/** La respuesta sin las marcas, para el lector de pantalla. */
export const plainText = (text: string): string => text
  .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/^[ \t]*\|[ \t|:-]+(?:\n|$)/gm, '')
  .replace(/^[ \t]*\|(.*)\|[ \t]*$/gm, (_, row: string) => row.split('|').map(cell => cell.trim()).join(', '))
  .replace(/^[ \t]*(?:#{1,6}|[-*]|>)[ \t]+/gm, '')
  .replace(/\*\*|__|~~|`/g, '')
  .replace(/\*(\S[^*\n]*)\*/g, '$1')
  .replace(/<[^>]*>/g, '')
  .replace(/\n{2,}/g, '\n')
  .trim()

export function createMarkdown(site: string): (text: string) => string {
  const marked = new Marked({
    gfm: true,
    breaks: true,
    async: false,
    renderer: {
      html: ({ text }) => /^<br\s*\/?>$/i.test(text.trim()) ? '<br>' : '',
      text(this: Inline, token: Tokens.Text | Tokens.Escape) {
        return 'tokens' in token && token.tokens ? this.parser.parseInline(token.tokens) : escapeText(token.text)
      },
      image: () => '',
      link(this: Inline, { href, tokens }: Tokens.Link) {
        const text = this.parser.parseInline(tokens)
        // Un enlace a este sitio se abre en la misma pestaña: `data-path` lo toma el router.
        // El navegador lee `//` y `/\` como otro sitio, y saltea un tabulador en el medio.
        const path = href.startsWith(`${site}/`) ? href.slice(site.length) : href
        if (/^\/(?![/\\])[^\s\\]*$/.test(path)) return `<a href="${escapeAttr(path)}" data-path="${escapeAttr(path)}">${text}</a>`
        if (!/^https?:\/\//i.test(href)) return text
        return `<a href="${escapeAttr(href)}" target="_blank" rel="noopener noreferrer nofollow">${text}</a>`
      },
      heading(this: Inline, { tokens, depth }: Tokens.Heading) {
        const level = Math.max(3, Math.min(4, depth))
        return `<h${level}>${this.parser.parseInline(tokens)}</h${level}>`
      },
    },
  })
  // La tabla se mueve sola en un teléfono. El texto del modelo está escapado: este reemplazo sólo toca
  // las etiquetas que escribió `marked`.
  return text => (marked.parse(text) as string)
    .replaceAll('<table>', '<div class="chat-table" tabindex="0" role="group"><table>')
    .replaceAll('</table>', '</table></div>')
}
