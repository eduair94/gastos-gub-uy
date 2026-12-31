/** Minúsculas, sin tildes y con un espacio entre palabras. La forma en que se comparan los titulares. */
export function foldText(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

const CONNECTORS = new Set(('que para por con sin los las del una uno unos unas este esta estos estas ese esa eso como mas pero sus fue son '
  + 'ser hay han muy entre sobre desde hasta tras ante segun cuando donde quien cual todo toda todos todas otro otra otros otras '
  + 'dijo dice hace hoy ayer ano anos dia dias nuevo nueva uruguay uruguayo uruguaya').split(' '))

/** Las palabras de un titular por las que se lo busca: sin repetir, sin conectores y de tres letras o más. */
export function terms(text: string): string[] {
  return [...new Set(foldText(text).split(' '))].filter(w => w.length >= 3 && !CONNECTORS.has(w))
}
