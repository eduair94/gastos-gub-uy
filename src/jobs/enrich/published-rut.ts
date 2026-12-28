/** «RUT 216226410012», «R.U.T.: 21.622.641.0012». Sin la palabra RUT, doce dígitos pueden ser cualquier cosa. */
const PUBLISHED_RUT = /\br\.?\s?u\.?\s?t\b\.?[^0-9]{0,25}((?:\d[\s.-]?){11}\d)(?!\d)/gi;

/** El texto sin código. Corta por partes: una expresión sobre la página entera tarda segundos si una etiqueta no cierra. */
function visibleText(html: string): string {
  return html.split(/<\/(?:script|style)\s*>/i)
    .map((part) => { const at = part.search(/<(?:script|style)\b/i); return at < 0 ? part : part.slice(0, at); })
    .join(" ").replace(/<[^<>]*>|&nbsp;/g, " ").replace(/\s+/g, " ");
}

/**
 * ¿El sitio dice que es de otra empresa? Publica un solo RUT y no es el del proveedor.
 *
 * Medido el 28-12-2026 en 1.162 portadas aceptadas: 13 publican un RUT y 11 coinciden. De las otras dos, una era un
 * sitio ajeno y la otra mostraba tres RUT de ejemplo. Por eso varios RUT distintos no prueban nada. Un proveedor
 * del exterior no tiene RUT de doce dígitos: su sitio puede publicar el de su filial uruguaya.
 */
export function publishesAnotherRut(pages: string[], rut: string): boolean {
  const own = rut.replace(/\D/g, "");
  if (own.length !== 12) return false;
  const published = new Set(pages.map(visibleText)
    .flatMap(text => [...text.matchAll(PUBLISHED_RUT)].map(m => m[1]!.replace(/\D/g, ""))));
  return published.size === 1 && !published.has(own);
}
