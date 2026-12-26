// src/jobs/enrich/resolvers/web-search.ts
import type { ContactResolver, ResolverInput, ResolverResult, ContactCandidate } from "../types";
import { domainOf, isJunkEmail, isRoleAccount, normalizeEmail } from "../hygiene";
import { isHiddenLink } from "../google-search";
import { contentTokens } from "../match-score";
import { extractEmailsFromHtml } from "./website";

export interface SearchHit { url: string; title: string; snippet: string }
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
  /** `false` para una palabra que llevan muchas empresas (ver ownership.ts). Sin ella, toda palabra identifica. */
  identifies?: (word: string) => boolean;
}

const CAP = 0.5;
const SUPPLEMENTAL_CAP = 0.25;

/** Estas páginas nombran al proveedor, pero sus correos son de funcionarios o salen de este mismo sitio. */
const NOT_EVIDENCE = /(^|\.)(gub\.uy|impo\.com\.uy|checkleaked\.cc|google\.com)$/;

export function createWebSearchResolver(deps: WebSearchDeps): ContactResolver {
  return {
    name: "webSearch",
    async resolve(input: ResolverInput): Promise<ResolverResult> {
      const query = `${input.name} ${input.rut} uruguay contacto email`;
      const hits = await deps.search(query).catch(() => null);
      if (!hits) return { emails: [], searchBlocked: true };
      const seenByHost = new Map<string, Map<string, ContactCandidate>>();
      /** Por sitio: los correos que son de esta empresa aunque el sitio sea de un tercero. */
      const ownByHost = new Map<string, Set<string>>();
      // Legacy fallback website: first hit whose page loaded. Only used when no
      // verifier is injected (see WebSearchDeps.verifyWebsite).
      let firstLoaded: string | null = null;
      for (const hit of hits.filter(h => !NOT_EVIDENCE.test(hostOf(h.url))).slice(0, 3)) {
        const host = hostOf(hit.url);
        const seen = seenByHost.get(host) ?? new Map<string, ContactCandidate>();
        seenByHost.set(host, seen);
        // emails may already be in the snippet
        for (const c of extractEmailsFromHtml(hit.snippet, host, hit.url)) add(seen, c);
        const html = await deps.fetchHtml(hit.url).catch(() => null);
        if (html) {
          if (!firstLoaded) firstLoaded = hit.url;
          for (const c of extractEmailsFromHtml(html, host, hit.url)) add(seen, c);
        }
        if (isUruguayEvidenceHit(input, hit)) {
          const own = ownByHost.get(host) ?? new Set<string>();
          ownByHost.set(host, own);
          const titled = titleNamesCompany(input.name, hit.title, deps.identifies);
          const beside = emailsBesideRut(input.rut, [`${hit.title} ${hit.snippet}`, html ?? ""]);
          for (const email of [...extractEmailsFromHtml(hit.snippet, host, hit.url), ...extractEmailsFromHtml(html ?? "", host, hit.url)].map(c => c.email)) {
            if (titled || beside.has(email.toLowerCase())) own.add(email);
          }
        }
      }
      // Verified discovery (preferred) confirms the domain belongs to the supplier
      // over ALL hits; without a verifier, fall back to the first hit that loaded.
      // A verified site carries `websiteSource: "webSearch"` so the orchestrator can
      // rank it above a stale, unverified seed; the unverified fallback carries none.
      // Si el juez falla, la búsqueda queda sin terminar: no es «no tiene sitio».
      let judgeFailed = false;
      const verified = deps.verifyWebsite
        ? await deps.verifyWebsite({ name: input.name, rut: input.rut }, hits).catch(() => { judgeFailed = true; return null; })
        : null;
      const selected = new Map<string, ContactCandidate>();
      const officialHost = verified ? hostOf(verified) : null;
      if (!deps.verifyWebsite) {
        for (const candidate of mergeSeen(seenByHost.values()).values()) {
          add(selected, asWebSearch(candidate, CAP));
        }
      } else {
        // Corporate-site emails remain the strongest web-search evidence.
        for (const candidate of seenByHost.get(officialHost ?? "")?.values() ?? []) {
          add(selected, asWebSearch(candidate, CAP));
        }
        // A third-party listing may expose a real person-level contact (the
        // Entre Lagos / Mariano Yabran case). Preserve it as low-confidence,
        // source-linked evidence, while rejecting role accounts, junk, and an
        // email belonging to the directory host itself.
        for (const [host, group] of seenByHost) {
          if (host === officialHost) continue;
          for (const candidate of group.values()) {
            if (!ownByHost.get(host)?.has(candidate.email) || !isSupplementalContact(candidate, host)) continue;
            add(selected, asWebSearch(candidate, SUPPLEMENTAL_CAP));
          }
        }
      }
      const emails = [...selected.values()];
      if (verified) return { emails, website: verified, websiteSource: "webSearch" };
      if (!deps.verifyWebsite && firstLoaded) return { emails, website: firstLoaded };
      // El sitio propio puede ser justo el enlace que Google escondió y no se resolvió.
      const incomplete = judgeFailed || hits.some(h => isHiddenLink(h.url));
      return { emails, website: null, ...(incomplete ? { searchBlocked: true } : {}) };
    },
  };
}

/** El título dice todo el nombre: dos palabras o más, y al menos una que identifica. */
function titleNamesCompany(name: string, title: string, identifies: (word: string) => boolean = () => true): boolean {
  const inTitle = new Set(contentTokens(title));
  const words = contentTokens(name);
  return words.length >= 2 && words.some(identifies) && words.every(w => inTitle.has(w));
}

const EMAIL = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;
const ANY_RUT = /(?<!\d)(?:\d{12}|\d{2}[ .-]\d{6}[ .-]\d{4}|\d{2}[ .-]\d{3}[ .-]\d{3}[ .-]\d{4})(?!\d)/g;
/** En un listado, el correo de una empresa está en su misma fila. */
const BESIDE = 200;

/**
 * El correo que acompaña al RUT de la empresa. Un listado trae muchas empresas: cuenta sólo el correo
 * más cercano a ese RUT, y sólo si ningún otro RUT le queda más cerca.
 */
function emailsBesideRut(rawRut: string, sources: string[]): Set<string> {
  const found = new Set<string>();
  const rut = rawRut.replace(/\D/g, "");
  if (rut.length < 8) return found;
  const own = new RegExp(`(?<!\\d)${[...rut].join("[ .-]?")}(?!\\d)`, "g");
  for (const source of sources) {
    const text = source.replace(/<a\b[^>]*?href=["']mailto:([^"'?]+)[^>]*>/gi, " $1 ").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
    const emails = [...text.matchAll(EMAIL)].map(m => ({ email: m[0].toLowerCase(), from: m.index, to: m.index + m[0].length }));
    const ruts = [...text.matchAll(ANY_RUT)].filter(m => m[0].replace(/\D/g, "") !== rut).map(m => ({ from: m.index, to: m.index + m[0].length }));
    for (const m of text.matchAll(own)) {
      const at = { from: m.index, to: m.index + m[0].length };
      const nearest = emails.sort((a, b) => gap(a, at) - gap(b, at))[0];
      if (nearest && gap(nearest, at) <= BESIDE && !ruts.some(r => gap(r, nearest) < gap(at, nearest))) found.add(nearest.email);
    }
  }
  return found;
}

interface Span { from: number; to: number }
const gap = (a: Span, b: Span): number => Math.max(a.from - b.to, b.from - a.to, 0);

/**
 * Person-level addresses from third-party listings need a country anchor. A
 * company name alone is insufficient because common names (for example
 * "Entre Lagos") produce homonyms throughout Latin America. Uruguay-hosted
 * listings are eligible; a non-UY page must explicitly mention Uruguay or the
 * supplier's full RUT in its search evidence.
 */
function isUruguayEvidenceHit(input: ResolverInput, hit: SearchHit): boolean {
  const host = hostOf(hit.url);
  if (host === "uy" || host.endsWith(".uy") || host.startsWith("uy.")) return true;
  const evidence = `${hit.title} ${hit.snippet} ${hit.url}`;
  if (/\buruguay\b/i.test(evidence)) return true;
  const rut = input.rut.replace(/\D/g, "");
  return rut.length >= 8 && evidence.replace(/\D/g, "").includes(rut);
}

function hostOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./i, "").toLowerCase(); } catch { return ""; }
}
function asWebSearch(candidate: ContactCandidate, cap: number): ContactCandidate {
  return {
    email: candidate.email,
    source: "webSearch",
    confidence: Math.min(candidate.confidence, cap),
    sourceUrl: candidate.sourceUrl ?? null,
  };
}
function isSupplementalContact(candidate: ContactCandidate, listingHost: string): boolean {
  const email = normalizeEmail(candidate.email);
  if (!email || isJunkEmail(email) || isRoleAccount(email)) return false;
  const emailHost = domainOf(email).replace(/^www\./i, "").toLowerCase();
  return emailHost !== listingHost && !!candidate.sourceUrl;
}
function add(map: Map<string, ContactCandidate>, c: ContactCandidate) {
  const prev = map.get(c.email);
  if (!prev || c.confidence > prev.confidence) map.set(c.email, c);
}
function mergeSeen(groups: Iterable<Map<string, ContactCandidate>>): Map<string, ContactCandidate> {
  const merged = new Map<string, ContactCandidate>();
  for (const group of groups) for (const candidate of group.values()) add(merged, candidate);
  return merged;
}
