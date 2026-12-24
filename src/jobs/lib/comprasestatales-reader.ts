/**
 * Lector de archivos de comprasestatales.gub.uy para los jobs que recorren muchas compras.
 *
 * IDENTIFICACIÓN. Desde el 13-10-2026 el sitio contesta 403 a un user agent que enlaza a GitHub. Medido
 * el 24-12-2026 desde producción: `gastos-gub/1.0` con el enlace al sitio recibe 200. Mantené la
 * identificación propia: dice quién pide y dónde encontrarnos.
 *
 * RECHAZO. Un 403 o un 429 sostenido es una decisión del sitio. El lector corta tras
 * MAX_REFUSALS_IN_A_ROW rechazos seguidos y el job sale con error. Antes contaba el rechazo como «no hay
 * archivo»: dos jobs pidieron en vano durante diez semanas y terminaron siempre en verde.
 */
export const SITE_USER_AGENT = "gastos-gub/1.0 (+https://conlatuya.checkleaked.cc)";
export const MAX_REFUSALS_IN_A_ROW = 10;

/** Devuelve el contenido, o null si el archivo no está o el pedido falla. Lanza si el sitio rechaza en serie. */
export type SiteReader = (url: string) => Promise<Buffer | null>;

export function createSiteReader(options: { timeoutMs: number; fetchImpl?: typeof fetch }): SiteReader {
  const doFetch = options.fetchImpl ?? fetch;
  let refusalsInARow = 0;

  return async (url) => {
    let status: number;
    let body: Buffer | null = null;
    try {
      const res = await doFetch(url, {
        headers: { "User-Agent": SITE_USER_AGENT },
        signal: AbortSignal.timeout(options.timeoutMs),
      });
      status = res.status;
      if (res.ok) body = Buffer.from(await res.arrayBuffer());
    } catch {
      return null;
    }

    refusalsInARow = status === 403 || status === 429 ? refusalsInARow + 1 : 0;
    if (refusalsInARow >= MAX_REFUSALS_IN_A_ROW) {
      throw new Error(`comprasestatales.gub.uy rechazó ${refusalsInARow} pedidos seguidos (HTTP ${status})`);
    }
    return body;
  };
}
