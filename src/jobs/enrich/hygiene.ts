// src/jobs/enrich/hygiene.ts
import { promises as dns } from "node:dns";
import type { IEmailEntry } from "../../../shared/models/supplier_contacts";
import type { ContactCandidate } from "./types";

const EMAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;

const ROLE_LOCALS = new Set([
  "info", "contacto", "contact", "ventas", "sales", "admin", "administracion",
  "administración", "compras", "hola", "consultas", "atencion", "atención",
  "soporte", "gerencia", "recepcion", "recepción", "secretaria", "secretaría",
]);

const JUNK_DOMAINS = new Set([
  "example.com", "example.org", "email.com", "test.com", "sentry.io",
  "domain.com", "yourdomain.com", "empresa.com", "databasesets.com",
  "dominio.com", "tudominio.com", "mydomain.com", "misitio.com", "mysite.com", "company.com", "company.site",
  "yourcompany.com", "yourbusiness.com", "correo.com", "address.com", "datos.nop",
  "yourwebsite.com", "sucorreo.com",
  // Autores de tipografías y de extensiones: su correo viene en el código de la página.
  "latofonts.com", "micahrich.com", "quadlayers.com",
]);

export function normalizeEmail(raw: string): string | null {
  if (!raw) return null;
  // «%20info@…» y «u003eventas@…» son un correo con un pedazo de código pegado adelante.
  let e = raw.trim().toLowerCase().replace(/^mailto:/, "").replace(/^(?:%[0-9a-f]{2}|\\?u00[0-9a-f]{2})+/, "");
  e = e.replace(/[.,;:)>\]]+$/, "").replace(/^[(<\[]+/, "");
  if (!EMAIL_RE.test(e)) return null;
  return e;
}

export function domainOf(email: string): string {
  return email.slice(email.lastIndexOf("@") + 1);
}

export function isRoleAccount(email: string): boolean {
  const local = email.slice(0, email.indexOf("@"));
  return ROLE_LOCALS.has(local);
}

export function isJunkEmail(email: string): boolean {
  const d = domainOf(email);
  if (JUNK_DOMAINS.has(d)) return true;
  // obvious placeholders
  if (/^(no-?reply|noreply|donotreply)@/.test(email)) return true;
  // Claves de Sentry que las páginas de Wix llevan en el código: 705 empresas tenían la misma.
  if (/[@.](sentry|wixpress|sentry-next)\./.test(email) || /^[0-9a-f]{24,}@/.test(email)) return true;
  // Textos de ejemplo de una plantilla: «correo@dominio.com», «tu.email@ejemplo.com».
  if (/^(ejemplo|example|mail\.ejemplo|sample|usuario|user|nombre|name|your|you|su|tu)@/.test(email)) return true;
  if (/^(tu|su|your)[-._]?(correo|e?mail|nombre|name)@/.test(email)) return true;
  if (/@([a-z0-9-]+\.)?(ejemplo|example)\./.test(email)) return true;
  return false;
}

// DNS error codes that mean "couldn't reach a resolver at all" — as opposed to
// a definitive "this domain has no records" (ENOTFOUND/ENODATA/NXDOMAIN-class).
// Shared with the orchestrator's startup canary (see enrich-supplier-contacts.ts).
export const CONNECTIVITY_DNS_ERROR_CODES = new Set([
  "ECONNREFUSED", "ETIMEOUT", "ESERVFAIL", "EAI_AGAIN",
]);

const mxCache = new Map<string, boolean>();
/** `null`: el DNS no respondió, así que no se sabe. */
export async function mxValid(domain: string): Promise<boolean | null> {
  if (mxCache.has(domain)) return mxCache.get(domain)!;
  let ok = false;
  let definitive = true;
  try {
    const mx = await dns.resolveMx(domain);
    ok = mx.length > 0;
  } catch (e: any) {
    if (CONNECTIVITY_DNS_ERROR_CODES.has(e?.code)) {
      definitive = false;
    } else {
      // No MX → try an A record as a weak fallback (some small UY hosts).
      try {
        ok = (await dns.resolve(domain)).length > 0;
      } catch (e2: any) {
        if (CONNECTIVITY_DNS_ERROR_CODES.has(e2?.code)) definitive = false;
        else ok = false;
      }
    }
  }
  // Only cache a definitive result — a connectivity blip during a long run
  // must not permanently poison the cache with a false negative.
  if (!definitive) return null;
  mxCache.set(domain, ok);
  return ok;
}

export const OFFICIAL = new Set<string>(["dei", "rupe", "impo", "manual"]);

/** Entre dos copias del mismo correo gana la del registro oficial, y después la de más confianza. */
export function emailRank(e: { source: string; confidence: number }): number {
  return (OFFICIAL.has(e.source) ? 10 : 0) + e.confidence;
}

export async function mergeCandidates(
  cands: ContactCandidate[],
  mx: (domain: string) => Promise<boolean | null> = mxValid,
): Promise<IEmailEntry[]> {
  // Normalize + drop junk, then dedupe keeping the official or highest-confidence source.
  const best = new Map<string, ContactCandidate>();
  const knownValid = new Set<string>();
  for (const c of cands) {
    const email = normalizeEmail(c.email);
    if (!email || isJunkEmail(email)) continue;
    if (c.knownValid) knownValid.add(email);
    const prev = best.get(email);
    if (!prev || emailRank(c) > emailRank(prev)
      || (emailRank(c) === emailRank(prev) && !prev.sourceUrl && c.sourceUrl)) {
      best.set(email, { ...c, email });
    }
  }
  const out: IEmailEntry[] = [];
  for (const c of best.values()) {
    const ok = (await mx(domainOf(c.email))) ?? knownValid.has(c.email);
    out.push({
      email: c.email,
      source: c.source,
      sourceUrl: c.sourceUrl ?? null,
      confidence: c.confidence,
      isRoleAccount: isRoleAccount(c.email),
      mxValid: ok,
      status: ok ? "valid" : "invalid",
    });
  }
  return out;
}

/**
 * Carry forward previously validated addresses when a later crawl discovers
 * additional contact channels. Enrichment is additive: a verified corporate
 * site must not erase a valid person-level address found in an earlier run.
 * Invalid/suppressed legacy rows are deliberately not promoted back into the
 * candidate set; mergeCandidates still applies normalization and junk filters.
 */
export function existingEmailCandidates(
  entries: IEmailEntry[] | null | undefined,
): ContactCandidate[] {
  return (entries ?? [])
    .filter(entry => entry.status === "valid" && entry.mxValid)
    .map(entry => ({
      email: entry.email,
      source: entry.source,
      sourceUrl: entry.sourceUrl ?? null,
      confidence: Number.isFinite(entry.confidence) ? entry.confidence : 0.5,
      knownValid: true,
    }));
}

/** Otra oficina de una empresa mundial: «infodenmark@ibm.com», «invoicereception.argentina@kyndryl.com». «francesca@» no lo es. */
const OTHER_COUNTRY = /(?:argentina|brasil|brazil|chile|paraguay|bolivia|peru|colombia|ecuador|venezuela|mexico|panama|spain|espana|portugal|france|italy|italia|germany|denmark|sweden|norway|finland|poland|slovakia|romania|turkiye|turkey|india|china|japan|thailand|australia|canada)(?![a-z])/;

const CRAWLED = new Set<string>(["website", "webSearch"]);

/** 0: sirve. 1: se leyó en la página pero es de otro dominio. 2: es de otro país. Un registro oficial siempre es 0. */
function mismatch(entry: IEmailEntry, siteHost: string | null): number {
  if (!CRAWLED.has(entry.source)) return 0;
  const domain = domainOf(entry.email);
  if (OTHER_COUNTRY.test(entry.email.slice(0, -domain.length))) return 2;
  return !siteHost || siteHost === domain || siteHost.endsWith(`.${domain}`) || domain.endsWith(`.${siteHost}`) ? 0 : 1;
}

/** `website` es el sitio de la empresa. Un correo de su dominio va antes que otro leído en la misma página. */
export function pickPrimary(entries: IEmailEntry[], website?: string | null): string | null {
  const siteHost = String(website ?? "").toLowerCase().match(/^(?:https?:\/\/)?(?:www\.)?([^/:?#]+)/)?.[1] ?? null;
  const valid = entries.filter(e => e.mxValid);
  if (!valid.length) return null;
  // Three-key comparator: mismatch, then non-role accounts first, then confidence desc.
  return valid.sort((a, b) => {
    const gap = mismatch(a, siteHost) - mismatch(b, siteHost);
    if (gap) return gap;
    if (a.isRoleAccount !== b.isRoleAccount) return a.isRoleAccount ? 1 : -1;
    return b.confidence - a.confidence;
  })[0]!.email;
}
