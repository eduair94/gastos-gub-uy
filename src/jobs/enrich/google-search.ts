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

type Fetch = (url: string, init: { signal: AbortSignal }) => Promise<{ status: number; json: () => Promise<any> }>;

/** `[]` es «Google no tiene resultados». `null` es «no hubo búsqueda»: el buscador falló. */
export function createGoogleSearch(baseUrl: string, fetchImpl: Fetch = fetch, timeoutMs = 45_000) {
  return async (query: string): Promise<SearchHit[] | null> => {
    const params = new URLSearchParams({ query, gl: "uy", hl: "es", lr: "lang_es" });
    try {
      const res = await fetchImpl(`${baseUrl}/google/?${params}`, { signal: AbortSignal.timeout(timeoutMs) });
      const body = await res.json();
      if (res.status === 404 && body?.error === "NO_RESULTS") return [];
      if (res.status !== 200 || !Array.isArray(body?.results) || !body.results.length) return null;
      return body.results
        .filter((r: any) => typeof r?.url === "string")
        .map((r: any) => ({ url: r.url, title: String(r.title ?? ""), snippet: String(r.description ?? "") }));
    } catch {
      return null;
    }
  };
}
