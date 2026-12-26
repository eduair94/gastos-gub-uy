/**
 * Busca en Google con el buscador propio del dueño (`google_search_server`, servidor 104).
 *
 * Reemplaza a DuckDuckGo, que pide un captcha desde diciembre de 2026.
 * TRAMPA: el buscador responde sin clave. El repo es público: la dirección va sólo en
 * `GOOGLE_SEARCH_URL`, nunca en el código ni en un log.
 */
import type { SearchHit } from "./resolvers/web-search";

export function googleSearchUrl(): string | null {
  return (process.env.GOOGLE_SEARCH_URL ?? "").trim().replace(/\/+$/, "") || null;
}

type Fetch = (url: string, init: RequestInit) => Promise<Pick<Response, "status" | "json" | "headers">>;

/** Google esconde algunos resultados detrás de un enlace propio: 108 de 1.402 en la medición del 26-12-2026. */
const HIDDEN_LINK = /^https:\/\/www\.google\.com\/goto\?url=/;

/** Un enlace que quedó sin resolver: la búsqueda no está completa. */
export const isHiddenLink = (url: string): boolean => HIDDEN_LINK.test(url);

async function realUrl(url: string, fetchImpl: Fetch): Promise<string> {
  if (!HIDDEN_LINK.test(url)) return url;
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
    const params = new URLSearchParams({ query, gl: "uy", hl: "es", lr: "lang_es" });
    try {
      const res = await fetchImpl(`${baseUrl}/google/?${params}`, { signal: AbortSignal.timeout(timeoutMs) });
      const body: any = await res.json();
      if (res.status === 404 && body?.error === "NO_RESULTS") return [];
      if (res.status !== 200 || !Array.isArray(body?.results) || !body.results.length) return null;
      const hits: SearchHit[] = await Promise.all(body.results
        .filter((r: any) => typeof r?.url === "string")
        .map(async (r: any) => ({
          url: await realUrl(r.url, fetchImpl), title: String(r.title ?? ""), snippet: String(r.description ?? ""),
        })));
      return hits.length ? hits : null;
    } catch {
      return null;
    }
  };
}
