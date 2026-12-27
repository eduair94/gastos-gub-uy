// src/jobs/enrich/resolvers/web-search.ts
import type { ContactResolver, ResolverInput, ResolverResult, ContactCandidate } from "../types";
import { isHiddenLink } from "../google-search";
import { extractEmailsFromHtml } from "./website";

export interface SearchHit {
  url: string;
  title: string;
  snippet: string;
  /** La dirección con su ruta, si `url` la perdió: Google mostró «temac.com.uy › tag › siemens-gamesa». */
  shown?: string;
}
export interface WebSearchDeps {
  /** `null`: no hubo búsqueda. */
  search: (query: string) => Promise<SearchHit[] | null>;
  fetchHtml: (url: string) => Promise<string | null>;
  /**
   * Optional: verify which hit is really the supplier's own site (see
   * website-verify.ts). When provided, the returned `website` is whatever it
   * confirms over ALL hits (or null) — never the naive "first hit that loaded".
   * Absent → the legacy behaviour is kept for backward compatibility.
   */
  verifyWebsite?: (input: { name: string; rut: string }, hits: SearchHit[]) => Promise<string | null>;
}

const CAP = 0.5;
const MAX_PAGES = 3;

/** Estas páginas nombran al proveedor, pero sus correos son de funcionarios o salen de este mismo sitio. */
const NOT_EVIDENCE = /(^|\.)(gub\.uy|impo\.com\.uy|checkleaked\.cc|google\.com)$/;

/**
 * Con verificador, los correos salen sólo del sitio propio de la empresa. Los de una página ajena
 * quedan afuera desde el 26-12-2026: en un listado no hay forma segura de saber de quién es cada uno.
 */
export function createWebSearchResolver(deps: WebSearchDeps): ContactResolver {
  return {
    name: "webSearch",
    async resolve(input: ResolverInput): Promise<ResolverResult> {
      const query = `${input.name} ${input.rut} uruguay contacto email`;
      const hits = await deps.search(query).catch(() => null);
      if (!hits) return { emails: [], searchBlocked: true };
      const readable = hits.filter(h => !NOT_EVIDENCE.test(hostOf(h.url)));
      if (!deps.verifyWebsite) {
        const { emails, firstLoaded } = await readEmails(readable.slice(0, MAX_PAGES), deps.fetchHtml);
        return { emails, website: firstLoaded };
      }

      // Si el juez falla, la búsqueda queda sin terminar: no es «no tiene sitio».
      let judgeFailed = false;
      const verified = await deps.verifyWebsite({ name: input.name, rut: input.rut }, hits)
        .catch(() => { judgeFailed = true; return null; });
      if (!verified) {
        // El sitio propio puede ser justo el enlace que Google escondió y no se resolvió.
        const incomplete = judgeFailed || hits.some(h => isHiddenLink(h.url));
        return { emails: [], website: null, ...(incomplete ? { searchBlocked: true } : {}) };
      }
      const own = readable.filter(h => hostOf(h.url) === hostOf(verified)).slice(0, MAX_PAGES);
      // `websiteSource` lets the orchestrator rank a verified site above a stale, unverified seed.
      return { emails: (await readEmails(own, deps.fetchHtml)).emails, website: verified, websiteSource: "webSearch" };
    },
  };
}

/** Lee los correos del resumen y de la página de cada resultado. */
async function readEmails(hits: SearchHit[], fetchHtml: WebSearchDeps["fetchHtml"]): Promise<{ emails: ContactCandidate[]; firstLoaded: string | null }> {
  const best = new Map<string, ContactCandidate>();
  let firstLoaded: string | null = null;
  for (const hit of hits) {
    const html = await fetchHtml(hit.url).catch(() => null);
    if (html) firstLoaded ??= hit.url;
    for (const c of [hit.snippet, html ?? ""].flatMap(text => extractEmailsFromHtml(text, hostOf(hit.url), hit.url))) {
      const candidate: ContactCandidate = {
        email: c.email, source: "webSearch", confidence: Math.min(c.confidence, CAP), sourceUrl: c.sourceUrl ?? null,
      };
      if (candidate.confidence > (best.get(c.email)?.confidence ?? -1)) best.set(c.email, candidate);
    }
  }
  return { emails: [...best.values()], firstLoaded };
}

function hostOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./i, "").toLowerCase(); } catch { return ""; }
}
