/**
 * Lector de archivos de comprasestatales.gub.uy para los jobs que recorren muchas compras.
 *
 * IDENTIFICACIÓN. Vale para todo job que pide a un sitio del Estado. Desde el 13-10-2026 el sitio contesta 403 a un user agent que enlaza a GitHub. Medido
 * el 24-12-2026 desde producción: `gastos-gub/1.0` con el enlace al sitio recibe 200. Mantené la
 * identificación propia: dice quién pide y dónde encontrarnos.
 *
 * RECHAZO. Un 403 o un 429 sostenido es una decisión del sitio. El lector corta tras
 * MAX_REFUSALS_IN_A_ROW rechazos seguidos y el job sale con error. Antes contaba el rechazo como «no hay
 * archivo»: dos jobs pidieron en vano durante diez semanas y terminaron siempre en verde.
 */
export const SITE_USER_AGENT = "gastos-gub/1.0 (+https://conlatuya.checkleaked.cc)";
export const MAX_REFUSALS_IN_A_ROW = 10;

export interface SiteFile {
  /** El contenido, o null si el sitio no lo entregó. */
  body: Buffer | null;
  /** El sitio contestó 404: el archivo no existe. Un corte o un rechazo no dicen eso. */
  notFound: boolean;
}

/** Lanza si el sitio rechaza en serie. */
export type SiteReader = (url: string) => Promise<SiteFile>;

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
      return { body: null, notFound: false };
    }

    refusalsInARow = status === 403 || status === 429 ? refusalsInARow + 1 : 0;
    if (refusalsInARow >= MAX_REFUSALS_IN_A_ROW) {
      throw new Error(`El sitio de ${url} rechazó ${refusalsInARow} pedidos seguidos (HTTP ${status})`);
    }
    return { body, notFound: status === 404 };
  };
}

/** Una página que el job necesita entera. Reintenta una vez: un corte de conexión no es un rechazo. */
export async function readPage(read: SiteReader, url: string): Promise<string> {
  const file = (await read(url)).body ?? (await read(url)).body;
  if (!file) throw new Error(`no se pudo leer ${url}`);
  return file.toString("utf8");
}
