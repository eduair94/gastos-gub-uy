// src/jobs/enrich/website-verify.ts
//
// Decide whether a search hit is really the supplier's OWN website, before it is
// stored as `supplier_contacts.website`. The webSearch resolver used to take "the
// first hit whose page loads" — good enough to sometimes find the site, useless at
// keeping out directories, competitors and namesakes ("Innovaluy SRL" → an Italian
// furniture maker on innovaluy.it).
//
// Same shape as the Google Maps verification (match-score prefilter → Gemini judge
// on the ambiguous band, fails CLOSED), with two website-specific twists:
//   - aggregators/socials/marketplaces are never a company's own site → hard-dropped;
//   - a name of two or more words carried whole in a `.uy` domain is such a strong
//     ownership signal that it is auto-accepted without spending a judge call.
//     Everything else — one-word names, foreign TLDs, generic .com, title-only
//     matches — goes to the judge with what the supplier sells, because a name
//     score alone cannot tell a company from its namesake.

import type { SearchHit } from "./resolvers/web-search";
import type { JudgeFn, MatchPair, MatchVerdict } from "./match-judge";
import type { WebsiteSource } from "../../../shared/models/supplier_contacts";
import { scoreMatch, contentTokens, normalizeCompanyName, LOW_SCORE } from "./match-score";
import { isSharedPlatform, nameMatchesSite, siteOf } from "./ownership";
import { isRejectedSite } from "./rejected-sites";
import { type GeminiSchema } from "../ai/gemini-client";
import { callStructured } from "../../../shared/ai/structured";

/**
 * Trust ranking of a website's provenance — higher wins when the orchestrator
 * reconciles the website across resolvers and against a previously-stored one.
 * An official registry site (dei/rupe) beats a crawl4ai-verified one, which beats
 * a ToS-restricted Places site, which beats an unverified/unknown seed. This is
 * what lets a verified domain OVERRIDE the stale, unverified first-hit URL an
 * earlier run may have stored.
 */
export function websiteSourceRank(src: WebsiteSource | null | undefined): number {
  switch (src) {
    case "dei": return 4;
    case "rupe": return 3;
    case "webSearch": return 2;
    case "googleMaps": return 1;
    default: return 0; // unverified / unknown
  }
}

/** Registrable-domain suffixes that are never a supplier's own site. */
// A guild or an office that sells to the State does not go here: CE PRO TUR would lose ceprotur.com.uy. The judge decides those.
const AGGREGATOR_SUFFIXES = [
  // social
  "facebook.com", "instagram.com", "linkedin.com", "twitter.com", "x.com",
  "youtube.com", "tiktok.com", "wa.me", "whatsapp.com",
  // marketplaces / reviews / maps
  "mercadolibre.com.uy", "mercadolibre.com", "mercadolibre.com.ar",
  "yelp.com", "foursquare.com", "amazon.com", "booking.com", "tripadvisor.com",
  // business directories
  "paginasamarillas.com.uy", "paginasamarillas.com", "guiaempresas.com",
  "guialocal.com.uy", "cybo.com", "opendi.uy", "somosuruguay.com.uy",
  "empresite.com", "einforma.com", "dateas.com", "infoempresas.com.uy",
  // contact-data brokers (list a supplier, are not its site)
  "contactout.com", "rocketreach.co", "zoominfo.com", "apollo.io",
  "signalhire.com", "lusha.com", "leadiq.com", "kaspr.io", "databasesets.com",
  // company-info / financial / trade-data directories (a PROFILE of the firm, not its site)
  "dnb.com", "emis.com", "bloomberg.com", "crunchbase.com", "opencorporates.com",
  "kompass.com", "europages.com", "companywall.com.uy", "expouy.com", "guiauruguay.com.uy",
  "veritradecorp.com", "importgenius.com", "panjiva.com", "seair.co.in", "tradeindia.com",
  "exportgenius.in", "volza.com", "connect2india.com", "zauba.com", "infobel.com",
  "yelu.uy", "1122.com.uy", "eldirectorio.co", "guiacomercial.uy", "laguiadigital.uy", "laguiauruguay.com.uy",
  "planetauruguay.com", "boti.uy", "clearbid.uy", "construex.com.uy", "delrisco.pe", "dunsguide.com", "sociedad.info",
  "importkey.com", "connectamericas.com", "bnamericas.com", "biocompare.com", "scooglo.org",
  // procurement data about the supplier, this site included
  "checkleaked.cc", "gubly.com.uy", "verdat.com", "datospublicos.uy", "comprasestatales.gub.uy", "justia.uy",
  // encyclopedias / search / jobs
  "wikipedia.org", "google.com", "bing.com",
  "computrabajo.com.uy", "buscojobs.com.uy",
];

// Path shapes that mark a THIRD-PARTY listing even on an otherwise-legit domain
// (e.g. uruguayxxi.gub.uy is a real gov site, but /en/service-directory/<firm>/ is
// a directory page, not the firm's own site).
const DIRECTORY_PATH_RX = /\/(business-directory|company-profiles?|service-directory|directorio|companies|company_profile|empresa-)/i;

// A tag or a news page is ABOUT somebody: «temac.com.uy/tag/siemens-gamesa» is not GAMESA's site.
const ABOUT_PATH_RX = /\/(tags?|etiquetas?|noticias?|novedades|news|blog|prensa|category|categorias?|clientes?|marcas?|proveedores)(\/|$)/i;

/** The domain is the supplier's name or acronym. «incosa» is «inco» plus the legal form. */
function domainSaysName(name: string, url: string): boolean {
  const label = domainLabel(url);
  // The whole host only matters on .gub.uy, where the place identifies: montevideo.gub.uy.
  return [label, label.replace(/(?:srl|sas|sa)$/, ""), hostOf(url)].some((l) => nameMatchesSite(name, l));
}

function pathOf(hit: SearchHit): string {
  try { return new URL(hit.shown ?? hit.url).pathname; } catch { return ""; }
}

/** True for a page about the supplier on a site whose domain does not carry the supplier's name. */
function isAboutPage(name: string, hit: SearchHit): boolean {
  return ABOUT_PATH_RX.test(pathOf(hit)) && !domainSaysName(name, hit.url);
}

function hostOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./i, "").toLowerCase(); } catch { return ""; }
}

/** True when the host is a social network / marketplace / directory, not a company site. */
export function isAggregatorHost(host: string): boolean {
  const h = host.replace(/^www\./i, "").toLowerCase();
  return AGGREGATOR_SUFFIXES.some((s) => h === s || h.endsWith("." + s));
}

/**
 * True when a URL is a third-party listing rather than the supplier's own site —
 * either the host is a known aggregator/directory, or the PATH is a directory
 * page on an otherwise-legit domain (so a firm's real .gub.uy page passes, but a
 * /service-directory/<firm>/ listing on the same host does not).
 */
export function isDirectoryUrl(url: string): boolean {
  const host = hostOf(url);
  if (!host || isAggregatorHost(host)) return true;
  let path = "";
  try { path = new URL(url).pathname; } catch { return false; }
  return DIRECTORY_PATH_RX.test(path);
}

// Two-level public suffixes seen on Uruguayan domains, stripped to expose the
// company's own label (ancap.com.uy → "ancap", garinohnos.com.uy → "garinohnos").
const TWO_LEVEL_TLD = new Set(["com", "gub", "org", "edu", "net", "co", "gov", "mil", "ltda"]);

/** The concatenated significant label of a domain (no www, no public suffix). */
export function domainLabel(url: string): string {
  const host = hostOf(url);
  if (!host) return "";
  const parts = host.split(".");
  if (parts.length >= 3 && TWO_LEVEL_TLD.has(parts[parts.length - 2]!)) parts.splice(parts.length - 2, 2);
  else if (parts.length >= 2) parts.splice(parts.length - 1, 1);
  return parts.join("");
}

/** True when the host is under `.uy` (any level). */
function isUyDomain(url: string): boolean {
  return /\.uy$/i.test(hostOf(url));
}

/** A supplier name token (>=5 chars) carried inside the domain label. */
function nameTokenInDomain(name: string, label: string, minLen: number): boolean {
  return contentTokens(name).some((t) => t.length >= minLen && label.includes(t));
}

/**
 * Similarity in [0,1] of a hit against the supplier name: the better of the page
 * title match and a domain-containment signal (a distinctive name token embedded
 * in the concatenated domain label, which the space-tokenised title match misses).
 */
export function scoreWebsiteCandidate(name: string, hit: SearchHit): number {
  const titleScore = scoreMatch(name, hit.title);
  const label = domainLabel(hit.url);
  let domScore = 0;
  if (label && nameTokenInDomain(name, label, 5)) domScore = 0.85;
  else if (label && nameTokenInDomain(name, label, 4)) domScore = 0.6;
  return Math.max(titleScore, domScore);
}

/** Words that a company adds to or drops from its name in the domain without being another company. */
const DOMAIN_FILLER = /^(?:uruguay|uy|sa|srl|sas|ltda)$/;

/** True when the domain says a whole name of two or more words and nothing else: «arnaldocastro.com.uy». */
function domainIsWholeName(name: string, label: string, identifies: (word: string) => boolean = () => true): boolean {
  const words = contentTokens(name).filter((t) => !DOMAIN_FILLER.test(t));
  // A name made only of common words is a surname or a trade: castro.com.uy is not every CASTRO HNOS.
  // One word is a name that others share: scouts.org.uy is not SCOUT S.R.L. On 2026-12-28 four of the 13 wrong sites came in this way.
  if (words.length < 2 || !words.some(identifies) || !words.every((t) => label.includes(t))) return false;
  const rest = words.sort((a, b) => b.length - a.length).reduce((left, t) => left.replace(t, ""), label);
  return rest.length <= 2 || DOMAIN_FILLER.test(rest);
}

/**
 * The whole company name in a `.uy` domain: a strong enough ownership signal to skip the judge.
 * One word of the name proves little: «roble.com.uy» is not ESTANCIA EL ROBLE. The judge decides those.
 * A word that many companies carry proves nothing: «cooperativas.com.uy» matched three cooperatives.
 * On `.gub.uy` the host is shared, so the judge decides.
 */
function strongUyOwnership(name: string, url: string, identifies?: (word: string) => boolean): boolean {
  const host = hostOf(url);
  const label = domainLabel(url);
  return isUyDomain(url) && !/(^|\.)gub\.uy$/.test(host) && nameTokenInDomain(name, label, 5)
    && domainIsWholeName(name, label, identifies) && nameMatchesSite(name, host, identifies);
}

/** Below this, a "yes" from the judge does not count. */
const MIN_CONFIDENCE = 0.5;

/**
 * A site can carry a brand or an acronym instead of the legal name: incosa.com.uy is INTERAMERICANA DE
 * COMPUTOS, and edenred.com.uy is LUNCHEON TICKETS. Then the domain is the acronym, or the snippet says
 * the whole name. That only earns a look by the judge.
 */
function namedElsewhere(name: string, hit: SearchHit): boolean {
  if (domainSaysName(name, hit.url)) return true;
  const words = contentTokens(name);
  const said = new Set(contentTokens(`${hit.title} ${hit.snippet}`));
  return words.length >= 2 && words.every((w) => said.has(w));
}

/**
 * The front page: Google often finds the terms or the privacy page. The path stays when it says who the
 * owner is: on a shared platform, on a State or Wix site, or inside a group's site («grupo.uy/macabotta»).
 */
function frontPage(name: string, url: string): string {
  const host = hostOf(url);
  const { origin, pathname, search } = new URL(url);
  const first = normalizeCompanyName(pathname.split("/")[1] ?? "").replace(/ /g, "");
  const owned = !nameTokenInDomain(name, domainLabel(url), 4) && contentTokens(name).some((t) => t.length >= 4 && first.includes(t));
  return isSharedPlatform(host) || /\.(gub\.uy|wixsite\.com)$/.test(host) || owned || pathname + search === "/" ? url : `${origin}/`;
}

export interface WebsiteVerifierDeps {
  judge: JudgeFn;
  /** Minimum judge confidence to accept a match. Default 0.5. */
  minConf?: number;
  /** False for a word that many companies carry (see ownership.ts). Default: every word identifies. */
  identifies?: (word: string) => boolean;
}
export interface VerifyInput { name: string; rut: string; sells?: string[] }

/**
 * Returns the verified website URL, or null. Fails CLOSED: an unresolved/uncertain
 * candidate is dropped rather than guessed. The judge is only consulted for the
 * plausible band that is not already strong-.uy-owned; aggregators and sub-LOW
 * scores never reach it.
 */
export function createWebsiteVerifier(deps: WebsiteVerifierDeps) {
  const minConf = deps.minConf ?? MIN_CONFIDENCE;
  return async function verify(input: VerifyInput, hits: SearchHit[]): Promise<string | null> {
    const scored = hits
      .filter((h) => /^https?:\/\//i.test(h.url) && !isDirectoryUrl(h.url) && !isAboutPage(input.name, h) && !isRejectedSite(input.rut, siteOf(h.url)))
      .map((h) => ({ h, score: scoreWebsiteCandidate(input.name, h) }))
      .filter((x) => x.score >= LOW_SCORE || namedElsewhere(input.name, x.h))
      .sort((a, b) => b.score - a.score);
    if (!scored.length) return null;

    // Strong .uy ownership → accept without a judge call, preferring the CANONICAL
    // domain: the shortest registrable label wins ("tiendainglesa.com.uy" over a
    // "paneltiendainglesa.com.uy" panel/sub-brand that also carries the name), score
    // as the tie-break.
    const strong = scored
      .filter((x) => strongUyOwnership(input.name, x.h.url, deps.identifies))
      .sort((a, b) => (domainLabel(a.h.url).length - domainLabel(b.h.url).length) || (b.score - a.score));
    if (strong.length) return frontPage(input.name, strong[0]!.h.url);

    // Otherwise let the judge decide the plausible band (namesakes, generic TLDs).
    const pairs = scored.map((x, i) => ({
      i,
      name: input.name,
      ...(input.sells?.length ? { sells: input.sells.join("; ") } : {}),
      candidate: `${domainLabel(x.h.url)} (${hostOf(x.h.url)}${pathOf(x.h).slice(0, 80)}) — ${x.h.title}${x.h.snippet ? ` | ${x.h.snippet.replace(/\s+/g, " ").slice(0, 200)}` : ""}`,
    }));
    const verdicts = await deps.judge(pairs);
    const accepted = scored
      .map((x, i) => ({ url: x.h.url, v: verdicts.get(i) }))
      .filter((x) => x.v && x.v.match && x.v.conf >= minConf)
      .sort((a, b) => (b.v!.conf) - (a.v!.conf));
    return accepted.length ? frontPage(input.name, accepted[0]!.url) : null;
  };
}

// A WEBSITE-SPECIFIC judge (distinct from match-judge's "same company?"). A
// directory/data-broker page IS "about" the firm, so the same-company judge
// waves it through (a live run stored veritradecorp.com for CIRCUITO VIAL). This
// one is told to accept ONLY the company's OWN official domain and reject any
// third-party listing/portal/marketplace/news, so a supplier with no site of its
// own correctly resolves to null rather than a directory. Same JudgeFn shape as
// createGeminiJudge, so createWebsiteVerifier takes either.
const WEBSITE_SYSTEM =
  "Sos un verificador de SITIOS WEB OFICIALES de empresas uruguayas. Te doy la razon social de un " +
  "proveedor del Estado y un CANDIDATO (dominio + titulo de pagina | resumen de la pagina). match=true SOLO si el candidato es el " +
  "sitio web PROPIO y oficial de esa empresa (su dominio corporativo). El dominio puede llevar la marca o la " +
  "sigla en vez de la razon social, si el resumen o la sigla muestran que es la misma empresa. match=false si es un directorio, " +
  "listado o portal de datos comerciales/aduaneros (dnb, emis, veritradecorp, guias de empresas), una red " +
  "social, un marketplace, una noticia, un organismo distinto, o cualquier pagina de un TERCERO que solo " +
  "menciona a la empresa. vende_al_estado dice que le vendio esa empresa al Estado y sirve solo para " +
  "contradecir: muchas empresas comparten el nombre, y si la actividad del sitio no puede vender eso, es otra empresa y " +
  "match=false aunque el nombre sea identico. Alcanza con que una parte sea razonable. Si dice 'sin datos', o el candidato " +
  "no muestra su actividad, eso no es motivo de rechazo: decidi por el nombre. Un dominio con el nombre completo y " +
  "distintivo, sin nada que lo contradiga, es match=true. El apellido de una persona en el dominio de una marca o de " +
  "una empresa de otro pais no alcanza. Una empresa de otro pais vale solo si su actividad coincide con lo vendido. " +
  "Ante la duda, match=false. Un veredicto por item, con su indice i.";

const WEBSITE_SCHEMA: GeminiSchema = {
  type: "OBJECT",
  properties: {
    verdicts: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: { i: { type: "INTEGER" }, match: { type: "BOOLEAN" }, conf: { type: "NUMBER" } },
        required: ["i", "match", "conf"],
      },
    },
  },
  required: ["verdicts"],
};

/** The stronger model did not answer. The first judge did, so this is not a dead judge. */
export class ConfirmationError extends Error {
  constructor(readonly reason: unknown) {
    super(`website judge: no confirmation: ${reason instanceof Error ? reason.message : String(reason)}`);
    this.name = "ConfirmationError";
  }
}

export interface WebsiteJudgeDeps {
  apiKey: string;
  model?: string;
  call?: typeof callStructured;
  /**
   * A stronger model that must repeat a "yes" of a weaker one. On 2026-12-27 Gemini Lite accepted 59 sites
   * and Sonnet refused 24 of them, every wrong one included. A "yes" is rare, so this costs few calls.
   */
  confirm?: typeof callStructured | null;
  batchSize?: number;
}

/** Build a website-ownership judge bound to a Gemini key. Empty input → empty map (no call). Throws when no model answers or when a pair has no verdict and no other pair matches. */
export function createWebsiteJudge(deps: WebsiteJudgeDeps): JudgeFn {
  const model = deps.model ?? "gemini-2.5-flash-lite";
  const batchSize = deps.batchSize ?? 25;
  const accepted = (v: MatchVerdict | undefined): boolean => !!v?.match && v.conf >= MIN_CONFIDENCE;

  const ask = async (call: typeof callStructured, group: MatchPair[]) => {
    const verdicts = new Map<number, MatchVerdict>();
    const prompt = group.map((p) => `${p.i}. razon_social="${p.name}" | vende_al_estado="${p.sells ?? "sin datos"}" | candidato="${p.candidate}"`).join("\n");
    const res = await call<{ verdicts: MatchVerdict[] }>({
      apiKey: deps.apiKey, model, systemInstruction: WEBSITE_SYSTEM, prompt, schema: WEBSITE_SCHEMA, temperature: 0,
    });
    for (const v of res.data?.verdicts ?? []) {
      const i = Number(v?.i ?? NaN);
      if (Number.isInteger(i)) verdicts.set(i, { i, match: v.match === true, conf: Number(v.conf) || 0 });
    }
    // A pair without a verdict is not a "no". It does not matter once another pair is the site.
    const missing = group.filter((p) => !verdicts.has(p.i)).length;
    if (missing && !group.some((p) => accepted(verdicts.get(p.i)))) throw new Error(`website judge: ${missing} of ${group.length} candidates without a verdict`);
    return { verdicts, modelUsed: res.modelUsed };
  };

  return async (pairs: MatchPair[]): Promise<Map<number, MatchVerdict>> => {
    const out = new Map<number, MatchVerdict>();
    for (let i = 0; i < pairs.length; i += batchSize) {
      const group = pairs.slice(i, i + batchSize);
      const { verdicts, modelUsed } = await ask(deps.call ?? callStructured, group);
      for (const p of group) { const v = verdicts.get(p.i); if (v) out.set(p.i, v); }
      const yes = group.filter((p) => accepted(verdicts.get(p.i)));
      if (!yes.length || !deps.confirm || modelUsed?.startsWith("claude:")) continue;
      const second = await ask(deps.confirm, yes).catch((error) => { throw new ConfirmationError(error); });
      for (const p of yes) out.set(p.i, second.verdicts.get(p.i) ?? { i: p.i, match: false, conf: 0 });
      // The first judge may skip a pair once it accepts another. If that other falls, the skipped one is unknown.
      if (!group.some((p) => accepted(out.get(p.i))) && group.some((p) => !out.has(p.i))) throw new Error("website judge: a candidate without a verdict after the confirmation");
    }
    return out;
  };
}
