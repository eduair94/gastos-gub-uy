import { Socket } from 'node:net'

/** Marca la lectura que hace una herramienta de `/api/mcp`: gasta el cupo de su ruta y no el del render. */
export const MCP_READ_HEADER = 'x-mcp-read'

/**
 * `true` cuando el pedido nació dentro del mismo proceso: un `$fetch` del render SSR.
 *
 * NO MIRES LOS ENCABEZADOS PARA SABERLO. `event.$fetch` copia al subpedido los encabezados del
 * visitante, `cf-connecting-ip` incluido. Por eso un subpedido del render parece un pedido del
 * visitante.
 *
 * Nitro arma el subpedido con `node-mock-http`. Ese pedido trae la propiedad `__unenv__` y un
 * `socket` de prueba. Un pedido de afuera llega por una conexión real, con un `net.Socket`, y no
 * trae `__unenv__`. Un cliente de afuera no puede cambiar ninguna de las dos cosas.
 *
 * Exigí las dos señales. Si falta una, la función devuelve `false` y el pedido cuenta como de
 * afuera. Así, otro runtime u otra versión de Nitro no apagan el limitador sin aviso.
 */
export function isInProcessRequest(req: { socket?: unknown } | undefined): boolean {
  if (!req || !Object.prototype.hasOwnProperty.call(req, '__unenv__')) return false
  return !(req.socket instanceof Socket)
}
