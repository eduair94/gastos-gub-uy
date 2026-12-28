/**
 * ¿Este contacto es de esta empresa?
 *
 * Google Maps devuelve el negocio que está en la dirección registrada. Muchas empresas registran la
 * de su estudio contable, la de un cowork o la de una red de cobranza. Medido el 25-12-2026: 4.387 de
 * 18.757 sitios web y 9.879 de 29.113 correos eran de otra empresa. El sitio del estudio Ferrere
 * figuraba en 26 fichas ajenas.
 *
 * La prueba tiene dos partes. El valor lo comparten empresas sin parentesco de nombre. Y el dominio
 * no se parece al nombre de la empresa. Un dato de un registro oficial no pasa por esta prueba.
 */
import type { IEmailEntry, IPhoneEntry, ISocialLink, ISupplierContact } from "../../../shared/models/supplier_contacts";
import { domainOf, isJunkEmail, OFFICIAL, pickPrimary } from "./hygiene";
import { contentTokens, normalizeCompanyName } from "./match-score";
import { isRejectedSite } from "./rejected-sites";

/** Palabras que no identifican a nadie: están en miles de razones sociales. */
const GENERIC = new Set((
  "unipersonal empresa empresas uruguay uruguaya uruguayo montevideo comercial servicios servicio industrial "
  + "industria importadora distribuidora construcciones constructora grupo cooperativa social asociacion civil "
  + "centro club instituto internacional general del los las san para con productos ingenieria tecnologia "
  + "sistemas soluciones direccion nacional departamental"
).split(" "));

/** Una palabra que está en tantas empresas es un apellido o un rubro: no dice cuál de ellas es. */
const COMMON_WORD = 40;

/** ¿La palabra identifica a una empresa entre todas estas? */
export function identifyingWord(names: Iterable<string>): (word: string) => boolean {
  const spread = new Map<string, number>();
  for (const name of names) for (const t of new Set(ownTokens(name))) spread.set(t, (spread.get(t) ?? 0) + 1);
  return word => !GENERIC.has(word) && (spread.get(word) ?? 0) < COMMON_WORD;
}

/** Palabras de cualquier oficina del Estado. */
const OFFICE = new Set(["direccion", "general", "nacional", "departamental", "servicio", "servicios", "administracion", "uruguay"]);

const SUFFIX = /\.(?:com|org|net|gub|gov|edu|mil|uy|info|ar|br|es|cl|co|io|biz|site|online)(?=[./]|$)/g;

/** En estos dominios cada dueño tiene una página: lo identifica la ruta, no el dominio. */
const SHARED_PLATFORM = /^(?:gub\.uy|about\.me|(?:[a-z-]+\.)?(?:facebook|instagram|linkedin)\.com|fb\.(?:com|me)|wa\.(?:me|link)|linktr\.ee|sites\.google\.com)$/;

export const isSharedPlatform = (host: string): boolean => SHARED_PLATFORM.test(host.toLowerCase().replace(/^www\./, ""));

/** AGESIC hace los sitios de gub.uy y su correo está en el pie de página: 15 organismos lo tenían como propio. */
const isFooterEmail = (name: string, email: string): boolean =>
  domainOf(email) === "agesic.gub.uy" && !nameMatchesSite(name, "agesic.gub.uy");

/** El sitio de una dirección: el dominio, o el dominio con su ruta en una plataforma compartida. */
export function siteOf(url: string | null | undefined): string | null {
  const [, host, path] = String(url ?? "").toLowerCase().match(/^(?:https?:\/\/)?(?:www\.)?([^/:?#]+)(?::\d+)?([^?#]*)/) ?? [];
  if (!host) return null;
  return SHARED_PLATFORM.test(host) ? host + (path ?? "").replace(/\/+$/, "") : host;
}

const ownTokens = (name: string): string[] => contentTokens(name).filter(t => !GENERIC.has(t));

/**
 * El sitio se parece al nombre: comparte una palabra propia, la sigla o el nombre corrido.
 * `identifies` descarta las palabras que llevan muchas empresas. Dos de ellas juntas sí identifican.
 */
export function nameMatchesSite(name: string, site: string, identifies: (word: string) => boolean = () => true): boolean {
  const label = site.replace(SUFFIX, "").replace(/[^a-z0-9]/g, "");
  // En el Estado el lugar sí identifica: «montevideo.gub.uy» es de la Intendencia de Montevideo.
  if (/(?:^|\.)gub\.uy(?:\/|$)/.test(site) && contentTokens(name).some(t => t.length >= 5 && !OFFICE.has(t) && label.includes(t))) return true;
  if (label.length < 3 || GENERIC.has(label)) return false;
  // Todo el nombre: «castro.com.uy» es de CASTRO S.A. aunque el apellido sea común.
  if (ownTokens(name).join("") === label) return true;
  const hits = new Set(ownTokens(name).filter(t => t.length >= 4 ? label.includes(t) : label.startsWith(t) || label.endsWith(t)));
  if (hits.size >= 2 || [...hits].some(identifies)) return true;
  const words = normalizeCompanyName(name).split(" ").filter(Boolean);
  // Palabras enteras: «cooperativas» no sale de «COOPERATIVA Social», y así figuraba en 26 cooperativas.
  const spelled = (joined: string): boolean => joined === label || joined === `${label}s` || joined === `${label}es`;
  if (label.length >= 4 && identifies(label) && words.some((_, i) => words.slice(i).some((__, n) => spelled(words.slice(i, i + n + 1).join(""))))) return true;
  return label.length <= 6 && isAcronym(label, words.filter(w => w.length > 1));
}

/** «latu» sale de LAboratorio Tecnológico del Uruguay: comienzos de palabras, en orden, desde la primera. */
function isAcronym(label: string, words: string[]): boolean {
  const fits = (rest: string, from: number, used: number): boolean => {
    if (!rest) return used >= 2;
    for (let i = from; i < (used ? words.length : Math.min(1, words.length)); i++) {
      for (let n = 1; n <= rest.length && words[i]!.startsWith(rest.slice(0, n)); n++) {
        if (fits(rest.slice(n), i + 1, used + 1)) return true;
      }
    }
    return false;
  };
  return fits(label, 0, 0);
}

/** Lo que se aparta de la ficha: un bloque por sitio o ficha de Google Maps ajena. Nunca se mezclan. */
export interface ForeignContact {
  website: string | null;
  websiteSource: ISupplierContact["websiteSource"];
  emails: IEmailEntry[];
  phones: IPhoneEntry[];
  websitePhone: string | null;
  websiteAddress: string | null;
  contactFormUrl: string | null;
  socialLinks: ISocialLink[];
  mapsUrl: string | null;
  hours: string | null;
}

export type ContactFields = Pick<ISupplierContact, keyof ForeignContact | "name" | "rut" | "phone" | "phoneSource">;

const phoneKey = (phone: string): string => phone.replace(/\D/g, "");
const emailKey = (e: IEmailEntry): string => e.email.toLowerCase();
const phoneEntryKey = (p: IPhoneEntry): string => `${phoneKey(p.phone)}|${p.source}`;
const linkKey = (l: ISocialLink): string => l.url.toLowerCase();
const uniqueBy = <T>(rows: T[], key: (row: T) => string): T[] => [...new Map(rows.map(r => [key(r), r])).values()];

/** Une dos lecturas de la misma fuente. Un campo suelto toma el valor de `now` si lo tiene. */
function union<T extends ForeignContact>(before: ForeignContact, now: T): T {
  return {
    ...now,
    website: now.website ?? before.website,
    websiteSource: now.website ? now.websiteSource : before.websiteSource,
    emails: uniqueBy([...before.emails, ...(now.emails ?? [])], emailKey),
    phones: uniqueBy([...before.phones, ...(now.phones ?? [])], phoneEntryKey),
    websitePhone: now.websitePhone ?? before.websitePhone,
    websiteAddress: now.websiteAddress ?? before.websiteAddress,
    contactFormUrl: now.contactFormUrl ?? before.contactFormUrl,
    socialLinks: uniqueBy([...before.socialLinks, ...(now.socialLinks ?? [])], linkKey),
    mapsUrl: now.mapsUrl ?? before.mapsUrl,
    hours: now.hours ?? before.hours,
  };
}

type Source = Pick<ForeignContact, "website" | "mapsUrl">;
const sourcePairs = (a: Source, b: Source) => [[siteOf(a.website), siteOf(b.website)], [a.mapsUrl, b.mapsUrl]] as const;

/** Los dos tienen sitio, o los dos tienen ficha de Google Maps, y no es la misma. */
const contradicts = (a: Source, b: Source): boolean => sourcePairs(a, b).some(([x, y]) => !!x && !!y && x !== y);

/** Dos bloques son la misma fuente si comparten el sitio o la ficha de Google Maps y no se contradicen en el otro. */
const sameSource = (a: Source, b: Source): boolean =>
  !contradicts(a, b) && (sourcePairs(a, b).some(([x, y]) => !!x && x === y) || sourcePairs(a, b).every(([x, y]) => !x && !y));

/**
 * Decide de nuevo sobre una ficha que ya pasó por la limpieza.
 *
 * Cada bloque se juzga solo y vuelve entero o no vuelve. Si la ficha ya muestra otro sitio, el bloque
 * es de otra empresa aunque nadie más lo muestre. Lo que un bloque sigue reteniendo no se publica
 * aunque los buscadores lo traigan otra vez. Repetirla sin datos nuevos no cambia nada.
 */
export function resplitContact(doc: ContactFields, before: ForeignContact[], sharing: ContactSharing): {
  own: OwnContact;
  foreign: ForeignContact[];
} {
  const { name, rut } = doc;
  // Un correo de plantilla o del pie de página no retiene al resto del bloque: al volver a la ficha se aparta solo.
  const isHeld = (b: ForeignContact): boolean => contradicts(b, doc)
    || !!splitContact({ ...b, emails: b.emails.filter(e => !isJunkEmail(e.email) && !isFooterEmail(name, emailKey(e))), name, rut, phone: null, phoneSource: null }, sharing).foreign;
  const held = before.filter(isHeld);
  const joined = before.filter(b => !held.includes(b)).reduce<ContactFields>((d, b) => union(b, d), doc);

  const { own, foreign } = splitContact(joined, sharing, held);
  if (!foreign) return { own, foreign: held };
  const at = held.findIndex(b => sameSource(b, foreign));
  // Lo que un bloque ya retiene no se repite en otro.
  const others = held.filter((_, i) => i !== at);
  const once = <K extends "website" | "websitePhone" | "websiteAddress" | "contactFormUrl" | "mapsUrl">(key: K) =>
    others.some(b => b[key] === foreign[key]) ? null : foreign[key];
  const fresh = orNull({
    ...foreign,
    website: once("website"),
    websiteSource: once("website") ? foreign.websiteSource : null,
    websitePhone: once("websitePhone"),
    websiteAddress: once("websiteAddress"),
    contactFormUrl: once("contactFormUrl"),
    mapsUrl: once("mapsUrl"),
    hours: foreign.mapsUrl && !once("mapsUrl") ? null : foreign.hours,
    emails: foreign.emails.filter(e => !others.some(b => b.emails.some(x => emailKey(x) === emailKey(e)))),
    phones: foreign.phones.filter(p => !others.some(b => b.phones.some(x => phoneEntryKey(x) === phoneEntryKey(p)))),
    socialLinks: foreign.socialLinks.filter(l => !others.some(b => b.socialLinks.some(x => linkKey(x) === linkKey(l)))),
  });
  if (!fresh) return { own, foreign: held };
  return { own, foreign: at < 0 ? [...held, fresh] : held.map((b, i) => i === at ? union(b, fresh) : b) };
}

const orNull = (foreign: ForeignContact): ForeignContact | null =>
  Object.values(foreign).some(v => Array.isArray(v) ? v.length > 0 : v !== null && v !== undefined) ? foreign : null;

/** Qué empresas distintas muestran cada sitio, correo y teléfono. Un RUT con dos grafías cuenta una vez. */
export class ContactSharing {
  private readonly owners = new Map<string, Map<string, string>>();
  private readonly identifies: (word: string) => boolean;

  /** Lo apartado también cuenta: si no, al limpiar 25 fichas la número 26 parecería la dueña. */
  constructor(docs: Iterable<ContactFields & { foreignContact?: ForeignContact[] | null }>) {
    const names = new Map<string, string>();
    for (const d of docs) {
      const company = phoneKey(d.rut ?? "") || d.name;
      if (!names.has(company)) names.set(company, d.name);
      for (const key of [...this.keysOf(d), ...(d.foreignContact ?? []).flatMap(b => this.keysOf(b))]) {
        const owners = this.owners.get(key) ?? new Map<string, string>();
        this.owners.set(key, owners.set(company, d.name));
      }
    }
    this.identifies = identifyingWord(names.values());
  }

  private keysOf(d: Pick<ContactFields, "website" | "emails" | "phones" | "socialLinks">): string[] {
    const site = siteOf(d.website);
    return [
      ...(site ? [`web:${site}`] : []),
      ...(d.emails ?? []).map(e => `mail:${e.email.toLowerCase()}`),
      ...(d.phones ?? []).filter(p => p.source === "googleMaps").map(p => `tel:${phoneKey(p.phone)}`),
      ...(d.socialLinks ?? []).map(l => `red:${l.url.toLowerCase()}`),
    ];
  }

  /** `site` es el sitio, el dominio del correo o la cuenta de la red. Un teléfono no tiene. */
  isForeign(doc: Pick<ContactFields, "name" | "rut">, key: string, site: string | null): boolean {
    if (site && nameMatchesSite(doc.name, site, this.identifies)) return false;
    const company = phoneKey(doc.rut ?? "") || doc.name;
    const others = [...(this.owners.get(key) ?? [])].filter(([c]) => c !== company).map(([, name]) => name);
    if (!others.length) return false;
    // «castro.com.uy» figuraba en 33 empresas que sólo tienen el apellido en común.
    if (site && others.length < 3 && nameMatchesSite(doc.name, site)) return false;
    // Entre oficinas del Estado el nombre común sí es parentesco: 22 jefaturas de policía usan el sitio del Ministerio.
    const anyWord = !site || /(?:^|\.)gub\.uy(?:\/|$)/.test(site);
    const mine = new Set(ownTokens(doc.name).filter(t => t.length >= 4 && (anyWord || this.identifies(t))));
    const kin = others.filter(name => ownTokens(name).some(t => mine.has(t))).length;
    if (kin * 2 >= others.length) return false;
    return others.length >= 2 || (!!site && others.some(name => nameMatchesSite(name, site)));
  }
}

type OwnContact = Omit<ContactFields, "name" | "rut"> & { primaryEmail: string | null };

/** Separa lo propio de lo ajeno. `held` es lo que ya estaba apartado. `foreign` es `null` si no hay nada nuevo que apartar. */
export function splitContact(doc: ContactFields, sharing: ContactSharing, held: ForeignContact[] = []): {
  own: OwnContact;
  foreign: ForeignContact | null;
} {
  const heldSites = new Set(held.map(b => siteOf(b.website)).filter(Boolean));
  const heldMaps = new Set(held.map(b => b.mapsUrl).filter(Boolean));
  const heldValues = new Set(held.flatMap(b => [...b.emails.map(emailKey), ...b.phones.map(phoneEntryKey), ...b.socialLinks.map(linkKey)]));
  const fromHeldSite = (url: string | null | undefined): boolean => heldSites.has(siteOf(url));
  const emails = doc.emails ?? [];
  const phones = doc.phones ?? [];
  const links = doc.socialLinks ?? [];
  const site = siteOf(doc.website);
  // El sitio, el teléfono y el horario salen de la misma ficha de Google Maps: si uno es ajeno, los tres lo son.
  // Un sitio que se parece al nombre es la excepción: prueba que la ficha es la correcta.
  const mapsSite = !!site && doc.websiteSource === "googleMaps";
  const badPhone = heldMaps.has(doc.mapsUrl) || (phones.some(p => p.source === "googleMaps" && sharing.isForeign(doc, `tel:${phoneKey(p.phone)}`, null))
    && !(mapsSite && nameMatchesSite(doc.name, site)));
  // El registro industrial trae «null» y «no tiene.» como sitio web de 33 empresas: la ficha los enlazaba.
  const badSite = !!site && (!/^[^\s/]+\.[^\s/.]{2,}(?:\/|$)/.test(site) || (mapsSite && badPhone)
    || (!OFFICIAL.has(doc.websiteSource ?? "") && (isRejectedSite(doc.rut, site) || heldSites.has(site) || sharing.isForeign(doc, `web:${site}`, site))));
  const badListing = (mapsSite && badSite) || badPhone;
  const fromBadSite = (source: string): boolean => badSite && (source === "website" || source === "webSearch");

  /** Lo que se leyó en el sitio aceptado es de la empresa, aunque antes se haya visto en uno ajeno. */
  const ownSite = badSite ? null : site;
  const onOwnSite = (url: string | null | undefined): boolean => !!ownSite && siteOf(url) === ownSite;
  // Un buscador que leyó la ficha antes de la limpieza vuelve a escribir los campos sueltos de la otra empresa.
  const dropField = (key: "websitePhone" | "websiteAddress" | "contactFormUrl"): boolean => badSite || (!!doc[key] && held.some(b => b[key] === doc[key]));
  const badWebPhone = dropField("websitePhone") && !phones.some(p => onOwnSite(p.sourceUrl) && phoneKey(p.phone) === phoneKey(doc.websitePhone!));
  const badAddress = dropField("websiteAddress");
  const badForm = !onOwnSite(doc.contactFormUrl) && (dropField("contactFormUrl") || fromHeldSite(doc.contactFormUrl));

  const dropPhone = (p: IPhoneEntry): boolean => !OFFICIAL.has(p.source)
    && ((badListing && p.source === "googleMaps") || fromBadSite(p.source) || (heldValues.has(phoneEntryKey(p)) && !onOwnSite(p.sourceUrl)));
  const dropEmail = (e: IEmailEntry): boolean => isJunkEmail(e.email) || (!OFFICIAL.has(e.source) && (
    (badSite && siteOf(e.sourceUrl) === site) || fromHeldSite(e.sourceUrl)
    || (heldValues.has(emailKey(e)) && !onOwnSite(e.sourceUrl) && !onOwnSite(domainOf(e.email)))
    || (isRejectedSite(doc.rut, domainOf(e.email)) && !onOwnSite(domainOf(e.email))) || isFooterEmail(doc.name, emailKey(e)) || sharing.isForeign(doc, `mail:${emailKey(e)}`, domainOf(e.email))
  ));
  // La plantilla de un sitio trae las redes de quien la vende: «instagram.com/wixstudio».
  const dropLink = (l: ISocialLink): boolean => (badSite && (!l.sourceUrl || siteOf(l.sourceUrl) === site)) || fromHeldSite(l.sourceUrl)
    || (heldValues.has(linkKey(l)) && !onOwnSite(l.sourceUrl))
    || sharing.isForeign(doc, `red:${l.url.toLowerCase()}`, l.url.toLowerCase().replace(/^https?:\/\/[^/]+\/?/, ""));

  const foreign: ForeignContact = {
    website: badSite ? doc.website : null,
    websiteSource: badSite ? doc.websiteSource : null,
    emails: emails.filter(dropEmail),
    phones: phones.filter(dropPhone),
    websitePhone: badWebPhone ? doc.websitePhone : null,
    websiteAddress: badAddress ? doc.websiteAddress : null,
    contactFormUrl: badForm ? doc.contactFormUrl : null,
    socialLinks: links.filter(dropLink),
    mapsUrl: badListing ? doc.mapsUrl : null,
    hours: badListing ? doc.hours : null,
  };

  const ownPhones = phones.filter(p => !dropPhone(p));
  const phoneDropped = !!doc.phone && foreign.phones.some(p => phoneKey(p.phone) === phoneKey(doc.phone!))
    && !ownPhones.some(p => phoneKey(p.phone) === phoneKey(doc.phone!));
  const ownEmails = emails.filter(e => !dropEmail(e));
  const own = {
    website: badSite ? null : doc.website,
    websiteSource: badSite ? null : doc.websiteSource,
    emails: ownEmails,
    primaryEmail: pickPrimary([...ownEmails], badSite ? null : doc.website),
    phones: ownPhones,
    phone: phoneDropped ? ownPhones[0]?.phone ?? null : doc.phone,
    phoneSource: phoneDropped ? ownPhones[0]?.source ?? null : doc.phoneSource,
    websitePhone: badWebPhone ? null : doc.websitePhone,
    websiteAddress: badAddress ? null : doc.websiteAddress,
    contactFormUrl: badForm ? null : doc.contactFormUrl,
    socialLinks: links.filter(l => !dropLink(l)),
    mapsUrl: badListing ? null : doc.mapsUrl,
    hours: badListing ? null : doc.hours,
  };
  return { own, foreign: orNull(foreign) };
}
