/**
 * IndexNow: avisar a Bing y a los buscadores que comparten su índice qué páginas son nuevas.
 * Protocolo: https://www.indexnow.org/documentation
 *
 * La clave es pública por diseño. Prueba que quien avisa controla el sitio: el buscador la compara con
 * `app/public/<clave>.txt`. Si cambiás una, cambiá la otra.
 */
export const INDEXNOW_KEY = "15d91e24c5d18620781e3afcf2a9ed95";
const ENDPOINT = "https://api.indexnow.org/indexnow";
const HOST = "conlatuya.checkleaked.cc";
/** El tope del protocolo por pedido. */
export const MAX_URLS = 10_000;
const ATTEMPTS = 3;
const WAIT_MS = 30_000;

/** El pedido para estas rutas, sin repetidas. Las que van primero son las que quedan si sobran. */
export function indexNowBody(paths: readonly string[]) {
  return {
    host: HOST,
    key: INDEXNOW_KEY,
    keyLocation: `https://${HOST}/${INDEXNOW_KEY}.txt`,
    urlList: [...new Set(paths)].slice(0, MAX_URLS).map(path => `https://${HOST}${path}`),
  };
}

/** Manda el aviso. Reintenta una falla de red, un 429 o un 5xx. Un 4xx es un error nuestro: falla enseguida. */
export async function submitIndexNow(
  paths: readonly string[],
  { post = fetch, wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)) }: {
    post?: (url: string, init: RequestInit) => Promise<Pick<Response, "status" | "ok">>;
    wait?: (ms: number) => Promise<void>;
  } = {},
): Promise<number> {
  const body = indexNowBody(paths);
  if (!body.urlList.length) return 0;
  for (let attempt = 1; ; attempt++) {
    const status = await post(ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json; charset=utf-8" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    }).then(res => (res.ok ? "ok" : res.status), (error: Error) => error.message);
    if (status === "ok") return body.urlList.length;
    const passing = typeof status === "string" || status === 429 || status >= 500;
    if (!passing || attempt === ATTEMPTS) throw new Error(`IndexNow contestó ${status} en el intento ${attempt}`);
    await wait(WAIT_MS * attempt);
  }
}
