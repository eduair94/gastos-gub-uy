/**
 * Destino después de ingresar, tomado de `?redirect=`. Sólo acepta una ruta del sitio.
 * `//otro.com` y `/\otro.com` empiezan con barra, pero el navegador los lee como otro sitio.
 */
export function safeRedirect(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback
  return /^\/(?![/\\])/.test(raw) ? raw : fallback
}
