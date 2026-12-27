/**
 * Busca en Google con el buscador propio del dueño (`google_search_server`, servidor 104).
 *
 * Reemplaza a DuckDuckGo, que pide un captcha desde diciembre de 2026.
 * TRAMPA: el buscador responde sin clave. El repo es público: la dirección va sólo en
 * `GOOGLE_SEARCH_URL`, nunca en el código ni en un log.
 */
import type { SearchHit } from "./resolvers/web-search";
import { isSharedPlatform } from "./ownership";
import { isAggregatorHost } from "./website-verify";

export function googleSearchUrl(): string | null {
  return (process.env.GOOGLE_SEARCH_URL ?? "").trim().replace(/\/+$/, "") || null;
}

type Fetch = (url: string, init: RequestInit) => Promise<Pick<Response, "status" | "json" | "headers">>;

/** Google esconde algunos resultados detrás de un enlace propio: 108 de 1.402 en la medición del 26-12-2026. */
const HIDDEN_LINK = /^https:\/\/www\.google\.com\/goto\?url=/;

/** Un enlace que quedó sin resolver: la búsqueda no está completa. */
export const isHiddenLink = (url: string): boolean => HIDDEN_LINK.test(url);

/** En una ráfaga Google resuelve los primeros dos y frena el resto. De a uno resolvió 70 de 70 (27-12-2026). */
const GOTO_GAP_MS = 700;

/** El dominio que Google muestra bajo el título: «https://corin.com.uy › contacto». Coincidió en 67 de 67. */
function shownSite(displayedLink: unknown): string | null {
  const site = String(displayedLink ?? "").match(/^https?:\/\/[^\s/›]+/)?.[0];
  return site && URL.canParse(site) ? site : null;
}

/** En estos sitios la ruta dice quién es el dueño. El dominio solo pondría a gub.uy como sitio de un proveedor. */
const needsPath = (site: string): boolean => {
  const { hostname } = new URL(site);
  return isSharedPlatform(hostname) || /(^|\.)(gub\.uy|wixsite\.com)$/.test(hostname);
};

async function askGoogle(url: string, fetchImpl: Fetch): Promise<string | null> {
  try {
    const res = await fetchImpl(url, { redirect: "manual", signal: AbortSignal.timeout(10_000) });
    const target = res.headers.get("location") ?? "";
    // Un destino en Google es una página que frena a los robots. Sólo Google Sites aloja sitios de empresas.
    return /^https?:\/\/(?!(?!sites\.)([^/]+\.)?google\.[a-z.]+(\/|$))/i.test(target) ? target : null;
  } catch {
    return null;
  }
}

/** `[]` es «Google no tiene resultados». `null` es «no hubo búsqueda»: el buscador falló. */
export function createGoogleSearch(baseUrl: string, fetchImpl: Fetch = fetch, timeoutMs = 45_000, gotoGapMs = GOTO_GAP_MS) {
  // Una sola fila para todos los trabajadores: Google cuenta los pedidos por servidor.
  let line: Promise<unknown> = Promise.resolve();
  const inLine = (url: string): Promise<string | null> => {
    const turn = line.then(() => askGoogle(url, fetchImpl));
    line = turn.then(() => new Promise(done => setTimeout(done, gotoGapMs)));
    return turn;
  };
  const realUrl = async (url: string, displayedLink: unknown): Promise<string> => {
    if (!isHiddenLink(url)) return url;
    const shown = shownSite(displayedLink);
    // Una red social o un directorio no es el sitio de nadie: alcanza con el dominio.
    if (shown && isAggregatorHost(new URL(shown).hostname)) return `${shown}/`;
    return await inLine(url) ?? (shown && !needsPath(shown) ? `${shown}/` : url);
  };
  return async (query: string): Promise<SearchHit[] | null> => {
    const params = new URLSearchParams({ query, gl: "uy", hl: "es", lr: "lang_es" });
    try {
      const res = await fetchImpl(`${baseUrl}/google/?${params}`, { signal: AbortSignal.timeout(timeoutMs) });
      const body: any = await res.json();
      if (res.status === 404 && body?.error === "NO_RESULTS") return [];
      if (res.status !== 200 || !Array.isArray(body?.results) || !body.results.length) return null;
      const hits: SearchHit[] = await Promise.all(body.results
        .filter((r: any) => typeof r?.url === "string")
        .map(async (r: any) => ({
          url: await realUrl(r.url, r.displayedLink), title: String(r.title ?? ""), snippet: String(r.description ?? ""),
        })));
      return hits.length ? hits : null;
    } catch {
      return null;
    }
  };
}
