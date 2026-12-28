/**
 * Busca en Google con el buscador propio del dueño (`google_search_server`, servidor 104).
 *
 * Reemplaza a DuckDuckGo, que pide un captcha desde diciembre de 2026.
 * TRAMPA: el buscador responde sin clave. El repo es público: la dirección va sólo en
 * `GOOGLE_SEARCH_URL`, nunca en el código ni en un log.
 */
import type { SearchHit } from "./resolvers/web-search";
import { isSharedPlatform } from "./ownership";
import { isDirectoryUrl } from "./website-verify";

export function googleSearchUrl(): string | null {
  return (process.env.GOOGLE_SEARCH_URL ?? "").trim().replace(/\/+$/, "") || null;
}

type Fetch = (url: string, init: RequestInit) => Promise<Pick<Response, "status" | "json" | "headers">>;

/** Google esconde resultados detrás de un enlace propio: 10 de 12 páginas en la medición del 28-12-2026. */
const HIDDEN_LINK = /^https:\/\/www\.google\.com\/goto\?url=/;

/** Un enlace que quedó sin resolver: la búsqueda no está completa. */
export const isHiddenLink = (url: string): boolean => HIDDEN_LINK.test(url);

/** El dominio que Google muestra bajo el título: «https://corin.com.uy › contacto». Coincidió en 67 de 67. */
function shownSite(displayedLink: unknown): string | null {
  const site = String(displayedLink ?? "").match(/^https?:\/\/[^\s/›]+/)?.[0];
  // «https://empresa-con-nombre-lar...» es un dominio cortado.
  return site && !/\.\.|…/.test(site) && URL.canParse(site) ? site : null;
}

/** «https://temac.com.uy › tag › gamesa» como dirección. Sirve para juzgar la página, no para abrirla. */
const shownPage = (displayedLink: string, site: string): string =>
  `${site}/${displayedLink.split("›").slice(1).map(part => `${part.trim()}/`).join("")}`;

/** En estos sitios la ruta dice quién es el dueño: el dominio solo no alcanza. */
const needsPath = (hostname: string): boolean => isSharedPlatform(hostname) || /(^|\.)wixsite\.com$/.test(hostname);

/**
 * La dirección de un resultado escondido. `null`: no puede ser el sitio de una empresa.
 *
 * TRAMPA: no le pidas a Google los enlaces de cada búsqueda. El 27-12-2026, con unos 80 pedidos por
 * minuto, le exigió una verificación al servidor. Sólo se piden los que no dicen de quién son.
 */
async function realUrl(url: string, displayedLink: unknown, fetchImpl: Fetch): Promise<string | null> {
  if (!isHiddenLink(url)) return url;
  const text = String(displayedLink ?? "");
  const shown = shownSite(text);
  if (!shown) {
    // Una red social muestra «Más de 270 seguidores» en vez de la dirección.
    return /seguidores|reacciones|followers|me gusta/i.test(text) ? null : askGoogle(url, fetchImpl);
  }
  // «camara.uy › directorio › acme» es la página de un socio, no el sitio de la empresa.
  if (isDirectoryUrl(shownPage(text, shown))) return null;
  const { hostname } = new URL(shown);
  // Sin la ruta no se sabe qué organismo es, y para una empresa una página de gub.uy nunca es su sitio.
  if (/(^|\.)gub\.uy$/.test(hostname)) return null;
  return needsPath(hostname) ? askGoogle(url, fetchImpl) : `${shown}/`;
}

async function askGoogle(url: string, fetchImpl: Fetch): Promise<string> {
  try {
    const res = await fetchImpl(url, { redirect: "manual", signal: AbortSignal.timeout(10_000) });
    const target = res.headers.get("location") ?? "";
    // Un destino en Google es una página que frena a los robots. Sólo Google Sites aloja sitios de empresas.
    return /^https?:\/\/(?!(?!sites\.)([^/]+\.)?google\.[a-z.]+(\/|$))/i.test(target) ? target : url;
  } catch {
    return url;
  }
}

/** `[]` es «Google no tiene resultados». `null` es «no hubo búsqueda»: el buscador falló. */
export function createGoogleSearch(baseUrl: string, fetchImpl: Fetch = fetch, timeoutMs = 45_000) {
  return async (query: string): Promise<SearchHit[] | null> => {
    // `keep`: el buscador entrega los resultados escondidos. Sin eso paga otra búsqueda para tener el enlace.
    const params = new URLSearchParams({ query, gl: "uy", hl: "es", lr: "lang_es", hidden_links: "keep" });
    try {
      const res = await fetchImpl(`${baseUrl}/google/?${params}`, { signal: AbortSignal.timeout(timeoutMs) });
      const body: any = await res.json();
      if (res.status === 404 && body?.error === "NO_RESULTS") return [];
      if (res.status !== 200 || !Array.isArray(body?.results) || !body.results.length) return null;
      const known = body.results.filter((r: any) => typeof r?.url === "string");
      if (!known.length) return null;
      const hits: (SearchHit | null)[] = await Promise.all(known.map(async (r: any) => {
        const url = await realUrl(r.url, r.displayedLink, fetchImpl);
        if (!url) return null;
        const site = isHiddenLink(r.url) && !isHiddenLink(url) ? shownSite(r.displayedLink) : null;
        return {
          url, title: String(r.title ?? ""), snippet: String(r.description ?? ""),
          ...(site ? { shown: shownPage(String(r.displayedLink), site) } : {}),
        };
      }));
      return hits.filter(h => h !== null);
    } catch {
      return null;
    }
  };
}
