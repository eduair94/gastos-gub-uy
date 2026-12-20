/**
 * El sitio vive en UN host: `conlatuya.checkleaked.cc`. Cualquier otro nombre que apunte a la
 * misma caja se manda ahí con una redirección permanente, mismo camino y misma consulta.
 *
 * POR QUÉ. `conlatuya.checkleaked.com` servía una copia entera del sitio (con canónica al .cc).
 * No era un respaldo buscado (decisión del dueño, 19-12-2026) y le costaba caro a la caja: el
 * 19-12 se llevó 1.336 de los 1.558 renders cortados con 429/503, con 0 clics de búsqueda y 13 %
 * de interacción. Una redirección no renderiza nada.
 *
 * Sólo mira el encabezado `Host`. NUNCA `X-Forwarded-Host`: lo escribe el cliente, y si una
 * redirección armada con ese encabezado quedara en la caché de Cloudflare bajo una URL del .cc,
 * el sitio canónico se redirigiría a sí mismo para todos.
 */
export const CANONICAL_ORIGIN = 'https://conlatuya.checkleaked.cc'

/** Nombres que se mandan al canónico. Localhost, el .cc y las vistas previas no están: no se tocan. */
export const ALIAS_HOSTS: ReadonlySet<string> = new Set(['conlatuya.checkleaked.com', 'www.conlatuya.checkleaked.com'])

/** Nombre del host sin puerto, en minúsculas y sin el punto final. */
export function hostName(host: string | undefined | null): string {
  if (!host) return ''
  return host.trim().toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '')
}

/**
 * La URL canónica para un pedido a un alias, o `null` si el host no es un alias.
 * `path` es el camino crudo del pedido, consulta incluida (`/contracts?x=1`).
 */
export function aliasRedirectUrl(host: string | undefined | null, path: string | undefined | null): string | null {
  if (!ALIAS_HOSTS.has(hostName(host))) return null
  const p = path && path.startsWith('/') ? path : `/${path || ''}`
  return `${CANONICAL_ORIGIN}${p}`
}

/** 301 para GET/HEAD. Los demás métodos van con 308, que es igual de permanente y no los vuelve GET. */
export function aliasRedirectStatus(method: string | undefined): 301 | 308 {
  const m = (method || 'GET').toUpperCase()
  return m === 'GET' || m === 'HEAD' ? 301 : 308
}
