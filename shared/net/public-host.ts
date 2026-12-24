import { lookup as dnsLookup, type LookupAddress } from 'node:dns'
import { Agent, request } from 'node:https'
import { BlockList, isIP, type LookupFunction } from 'node:net'

// Salida HTTPS hacia una URL que escribió un tercero (webhook, push).
// El control de la URL no alcanza: un nombre público puede resolver a una IP interna.
// Por eso `publicOnlyAgent` controla la IP en el momento de conectar.

const BLOCKED = new BlockList()
for (const [net, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3],
] as const) BLOCKED.addSubnet(net, prefix, 'ipv4')
for (const [net, prefix] of [
  // Las cuatro primeras envuelven una IPv4: compatible, NAT64 (dos prefijos) y 6to4.
  ['::', 96], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['2002::', 16],
  ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8],
] as const) BLOCKED.addSubnet(net, prefix, 'ipv6')

/** `BlockList` aplica las reglas IPv4 a una IPv6 que envuelve una IPv4 (`::ffff:10.0.0.1`). */
export function isPublicAddress(address: string): boolean {
  const family = isIP(address)
  return family !== 0 && !BLOCKED.check(address, family === 6 ? 'ipv6' : 'ipv4')
}

/** Resuelve un nombre y falla si CUALQUIER dirección es interna. */
export const publicLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (error, addresses: LookupAddress[]) => {
    if (error) return callback(error, '', 0)
    const first = addresses[0]
    if (!first || addresses.some(a => !isPublicAddress(a.address))) {
      return callback(new Error('El destino no es una dirección pública'), '', 0)
    }
    if (options.all) return callback(null, addresses)
    callback(null, first.address, first.family)
  })
}

/** Una IP literal no pasa por `lookup`: controlá la URL con `assertPublicHttpsUrl` antes de usarlo. */
export const publicOnlyAgent = new Agent({ lookup: publicLookup })

export function assertPublicHttpsUrl(raw: string): void {
  let url: URL
  try {
    url = new URL(raw)
  }
  catch {
    throw new Error('URL inválida')
  }
  if (url.protocol !== 'https:') throw new Error('La URL debe ser https://')

  // `localhost.` con punto final es el mismo host que `localhost`.
  const host = url.hostname.toLowerCase().replace(/\.+$/, '')
  if (host.startsWith('[')) throw new Error('Direcciones IPv6 no permitidas')
  if (host === 'localhost' || /\.(local|internal|localhost)$/.test(host)) throw new Error('Host no permitido')
  if (isIP(host) && !isPublicAddress(host)) throw new Error('Rango de IP no permitido')
}

/**
 * POST a una URL de un tercero. No sigue redirecciones: un `307` hacia
 * `http://127.0.0.1` esquivaría todo el control. Un 3xx cuenta como entrega fallida.
 */
export async function postToPublicUrl(
  url: string, body: string, headers: Record<string, string>, timeoutMs: number,
): Promise<{ ok: boolean, status: number }> {
  assertPublicHttpsUrl(url)
  return new Promise((resolve, reject) => {
    const req = request(url, {
      method: 'POST',
      agent: publicOnlyAgent,
      headers: { ...headers, 'content-length': String(Buffer.byteLength(body)) },
      signal: AbortSignal.timeout(timeoutMs),
    }, (res) => {
      const status = res.statusCode ?? 0
      res.destroy() // sólo importa el estado, no el cuerpo
      resolve({ ok: status >= 200 && status < 300, status })
    })
    req.on('error', reject)
    req.end(body)
  })
}
