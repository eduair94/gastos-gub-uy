/**
 * La categoría de un proveedor que el sitio puede publicar.
 *
 * `supplier_enrichment` la guarda como la adivinó un modelo a partir de la razón social. Medido el
 * 24-12-2026 contra lo que cada uno vendió, 30 de las 73 etiquetas de medio o de agencia eran
 * falsas: una concesionaria de rutas era «Portal de noticias» y una empresa de limpieza, «Diario».
 * Otras 630 sociedades figuraban como «Persona», porque la regla no leía «S A» con espacio.
 */

const MEDIA_CATEGORIES = [
  'medio-tv', 'medio-radio', 'medio-prensa', 'medio-digital', 'medio-via-publica',
  'agencia-publicidad', 'productora',
]

const plain = (name: string) => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toUpperCase()

const LEGAL_FORM = /(^|[^A-Z])(S\.? ?A\.?( ?S\.?)?|S\.? ?R\.? ?L\.?|LTDA|LIMITADA|SOCIEDAD|CONSORCIO|LLC|INC|CORP|LTD|LIMITED|GMBH)(?![A-Z])/

/** ¿La razón social trae una forma societaria? «S A» y «S.A.» son la misma. */
export function hasLegalForm(name: string): boolean {
  return LEGAL_FORM.test(plain(name))
}

/** El nombre mismo dice que es un medio o una agencia, o es una marca comprobada por sus ventas. */
const MEDIA_NAME = new RegExp('\\b(' + [
  'PUBLICI\\w*', 'TELEVIS\\w*', 'RADIO', 'RADIOTELEVISION', 'EMISORAS?', 'DIARIO', 'PRENSA', 'EDITORIAL', 'EDIPRESS',
  'CANAL', 'TV', 'MEDIA', 'MEDIOS', 'MIDIAS', 'COMUNICACION', 'COMUNICACAO', 'FILMS', 'AUDIOVISUAL', 'OUTDOOR',
  'PUBLICARTEL', 'JCDECAUX', 'REUTERS', 'EL PAIS', 'LA DIARIA', 'BTL URUGUAY', 'YOUNG & RUBICAM',
].join('|') + ')\\b')

/** Lo que vende dice otra cosa que la etiqueta guardada. */
const KNOWN: Record<string, string> = {
  'SIETEVEINTE S.R.L.': 'agencia-publicidad',
  'AGENCIA E F E S A URUGUAY': 'medio-prensa',
}

export function publishedCategory(name: string, category: string | null | undefined): string | null {
  if (!category || category === 'otro') return null
  const known = KNOWN[plain(name)]
  if (known) return known
  if (category === 'persona') return hasLegalForm(name) ? 'empresa' : category
  if (!MEDIA_CATEGORIES.includes(category) || MEDIA_NAME.test(plain(name))) return category
  return hasLegalForm(name) ? 'empresa' : null
}

/** Las categorías guardadas que pueden publicarse como `category`. */
export function storedCategoriesFor(category: string): string[] {
  if (category === 'empresa') return ['empresa', 'persona', ...MEDIA_CATEGORIES]
  return MEDIA_CATEGORIES.includes(category) ? MEDIA_CATEGORIES : [category]
}
