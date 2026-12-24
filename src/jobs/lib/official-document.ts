/** El texto de los documentos que adjunta el portal de compras: PDF y `.doc` viejo de Word. */
import WordExtractor from 'word-extractor'

const extractor = new WordExtractor()

/**
 * El `.doc` viejo de Word es un OLE binario, no texto.
 *
 * TRAMPA QUE COSTÓ UNA CORRIDA: leerlo como latin1 y sacarle los bytes de control devuelve
 * 110.000 caracteres de basura —el JPEG que el documento lleva incrustado— y esa basura
 * marcaba `hasText: true` en las 40 primeras filas. Hay que abrir el formato de verdad.
 */
async function textFromLegacyDoc(buf: Buffer): Promise<string> {
  const doc = await extractor.extract(buf)
  return String(doc.getBody() ?? '')
}

async function textFromPdf(buf: Buffer): Promise<string> {
  const { extractText, getDocumentProxy } = await import('unpdf')
  const pdf = await getDocumentProxy(new Uint8Array(buf))
  const out = await extractText(pdf, { mergePages: true })
  return String(out.text ?? '')
}

/**
 * ¿Esto es prosa o son bytes que parecen letras?
 *
 * Un escaneo devuelve el sello del folio y nada más. Un OLE mal leído devuelve ruido. Las dos
 * cosas tienen largo mayor que cero, así que el largo no alcanza para decidir. Una resolución
 * de verdad es mayormente letras y espacios.
 */
export function looksLikeProse(flat: string): boolean {
  if (flat.length < 200) return false
  const letters = (flat.match(/[a-záéíóúñü ]/gi) ?? []).length
  return letters / flat.length > 0.8
}

/** El formato sale del contenido: el portal publica archivos con la extensión equivocada. */
export async function officialDocumentText(buf: Buffer): Promise<string> {
  const raw = buf.subarray(0, 5).toString('latin1') === '%PDF-' ? await textFromPdf(buf) : await textFromLegacyDoc(buf)
  return raw.replace(/\s+/g, ' ').trim()
}
