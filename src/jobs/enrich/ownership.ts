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
import { isJunkEmail, pickPrimary } from "./hygiene";
import { contentTokens, normalizeCompanyName } from "./match-score";

const OFFICIAL = new Set<string>(["dei", "rupe", "impo", "manual"]);

/** Palabras que no identifican a nadie: están en miles de razones sociales. */
const GENERIC = new Set((
  "unipersonal empresa empresas uruguay uruguaya uruguayo montevideo comercial servicios servicio industrial "
  + "industria importadora distribuidora construcciones constructora grupo cooperativa social asociacion civil "
  + "centro club instituto internacional general del los las san para con productos ingenieria tecnologia "
  + "sistemas soluciones direccion nacional departamental"
).split(" "));

/** Una palabra que está en tantas empresas es un apellido o un rubro: no dice cuál de ellas es. */
const COMMON_WORD = 40;

/** Palabras de cualquier oficina del Estado. */
const OFFICE = new Set(["direccion", "general", "nacional", "departamental", "servicio", "servicios", "administracion", "uruguay"]);

const SUFFIX = /\.(?:com|org|net|gub|gov|edu|mil|uy|info|ar|br|es|cl|co|io|biz|site|online)(?=[./]|$)/g;

/** En estos dominios cada dueño tiene una página: lo identifica la ruta, no el dominio. */
const SHARED_PLATFORM = /^(?:gub\.uy|(?:[a-z-]+\.)?(?:facebook|instagram|linkedin)\.com|fb\.(?:com|me)|wa\.(?:me|link)|linktr\.ee|sites\.google\.com)$/;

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

/** Lo que se aparta de la ficha. Se guarda entero: si la regla mejora, el dato vuelve. */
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
const uniqueBy = <T>(rows: T[], key: (row: T) => string): T[] => [...new Map(rows.map(r => [key(r), r])).values()];

const emailKey = (e: IEmailEntry): string => e.email.toLowerCase();
const phoneEntryKey = (p: IPhoneEntry): string => `${phoneKey(p.phone)}|${p.source}`;
const linkKey = (l: ISocialLink): string => l.url;

/** La búsqueda encontró otro sitio u otra ficha de Google Maps: lo apartado no describe a lo nuevo. */
function isReplaced(doc: ContactFields, foreign: ForeignContact): boolean {
  if (doc.website && foreign.website) return siteOf(doc.website) !== siteOf(foreign.website);
  return !!doc.mapsUrl && !!foreign.mapsUrl && doc.mapsUrl !== foreign.mapsUrl;
}

/** Une lo publicado con lo apartado, para decidir de nuevo sobre todo lo que se encontró. */
function rejoin(doc: ContactFields, foreign: ForeignContact): ContactFields {
  const site = siteOf(foreign.website);
  // Un dato leído en un sitio apartado antes que éste no se puede volver a juzgar: queda apartado.
  const fits = (x: { source: string; sourceUrl?: string | null | undefined }): boolean =>
    !site || !x.sourceUrl || !(x.source === "website" || x.source === "webSearch") || siteOf(x.sourceUrl) === site;
  return {
    ...doc,
    website: doc.website ?? foreign.website,
    websiteSource: doc.website ? doc.websiteSource : foreign.websiteSource,
    emails: uniqueBy([...foreign.emails.filter(fits), ...(doc.emails ?? [])], emailKey),
    phones: uniqueBy([...foreign.phones.filter(fits), ...(doc.phones ?? [])], phoneEntryKey),
    websitePhone: doc.websitePhone ?? foreign.websitePhone,
    websiteAddress: doc.websiteAddress ?? foreign.websiteAddress,
    contactFormUrl: doc.contactFormUrl ?? foreign.contactFormUrl,
    socialLinks: uniqueBy([...foreign.socialLinks.filter(fits), ...(doc.socialLinks ?? [])], linkKey),
    mapsUrl: doc.mapsUrl ?? foreign.mapsUrl,
    hours: doc.hours ?? foreign.hours,
  };
}

/** Lo apartado en total: lo de antes que no volvió a la ficha, más lo de esta corrida. */
function keepForeign(before: ForeignContact, now: ForeignContact | null, own: Pick<ContactFields, "emails" | "phones" | "socialLinks">, replaced: boolean): ForeignContact | null {
  const rest = <T>(old: T[], found: T[], mine: T[], key: (row: T) => string): T[] => {
    const published = new Set(mine.map(key));
    return uniqueBy([...old, ...found], key).filter(row => !published.has(key(row)));
  };
  // Con otro sitio en la ficha, los campos sueltos de antes se conservan salvo que haya unos nuevos.
  const base = now?.website || now?.mapsUrl || !replaced ? now : before;
  return orNull({
    website: base?.website ?? null,
    websiteSource: base?.websiteSource ?? null,
    emails: rest(before.emails, now?.emails ?? [], own.emails, emailKey),
    phones: rest(before.phones, now?.phones ?? [], own.phones, phoneEntryKey),
    websitePhone: base?.websitePhone ?? null,
    websiteAddress: base?.websiteAddress ?? null,
    contactFormUrl: base?.contactFormUrl ?? null,
    socialLinks: rest(before.socialLinks, now?.socialLinks ?? [], own.socialLinks, linkKey),
    mapsUrl: base?.mapsUrl ?? null,
    hours: base?.hours ?? null,
  });
}

const orNull = (foreign: ForeignContact): ForeignContact | null =>
  Object.values(foreign).some(v => Array.isArray(v) ? v.length > 0 : v !== null && v !== undefined) ? foreign : null;

/** Decide sobre una ficha que ya pasó por la limpieza. Repetirla sin datos nuevos no cambia nada. */
export function resplitContact(doc: ContactFields, before: ForeignContact | null | undefined, sharing: ContactSharing): ReturnType<typeof splitContact> {
  if (!before) return splitContact(doc, sharing);
  const replaced = isReplaced(doc, before);
  const { own, foreign } = splitContact(replaced ? doc : rejoin(doc, before), sharing);
  return { own, foreign: keepForeign(before, foreign, own, replaced) };
}

/** Qué empresas distintas muestran cada sitio, correo y teléfono. Un RUT con dos grafías cuenta una vez. */
export class ContactSharing {
  private readonly owners = new Map<string, Map<string, string>>();
  /** En cuántas empresas aparece cada palabra. */
  private readonly spread = new Map<string, number>();

  /** Lo apartado también cuenta: si no, al limpiar 25 fichas la número 26 parecería la dueña. */
  constructor(docs: Iterable<ContactFields & { foreignContact?: ForeignContact | null }>) {
    const seen = new Set<string>();
    for (const d of docs) {
      const company = phoneKey(d.rut ?? "") || d.name;
      if (!seen.has(company)) for (const t of new Set(ownTokens(d.name))) this.spread.set(t, (this.spread.get(t) ?? 0) + 1);
      seen.add(company);
      for (const key of [...this.keysOf(d), ...(d.foreignContact ? this.keysOf(d.foreignContact) : [])]) {
        const owners = this.owners.get(key) ?? new Map<string, string>();
        this.owners.set(key, owners.set(company, d.name));
      }
    }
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

  private readonly identifies = (word: string): boolean => (this.spread.get(word) ?? 0) < COMMON_WORD;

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

/** Separa lo propio de lo ajeno. `foreign` es `null` si toda la ficha es propia. */
export function splitContact(doc: ContactFields, sharing: ContactSharing): {
  own: Omit<ContactFields, "name" | "rut"> & { primaryEmail: string | null };
  foreign: ForeignContact | null;
} {
  const emails = doc.emails ?? [];
  const phones = doc.phones ?? [];
  const links = doc.socialLinks ?? [];
  const site = siteOf(doc.website);
  // El registro industrial trae «null» y «no» como sitio web de 33 empresas: la ficha los enlazaba.
  // El sitio, el teléfono y el horario salen de la misma ficha de Google Maps: si uno es ajeno, los tres lo son.
  // Un sitio que se parece al nombre es la excepción: prueba que la ficha es la correcta.
  const mapsSite = !!site && doc.websiteSource === "googleMaps";
  const badPhone = phones.some(p => p.source === "googleMaps" && sharing.isForeign(doc, `tel:${phoneKey(p.phone)}`, null))
    && !(mapsSite && nameMatchesSite(doc.name, site));
  const badSite = !!site && (!site.includes(".") || (mapsSite && badPhone)
    || (!OFFICIAL.has(doc.websiteSource ?? "") && sharing.isForeign(doc, `web:${site}`, site)));
  const badListing = (mapsSite && badSite) || badPhone;
  const fromBadSite = (source: string): boolean => badSite && (source === "website" || source === "webSearch");

  const dropPhone = (p: IPhoneEntry): boolean => (badListing && p.source === "googleMaps") || fromBadSite(p.source);
  const dropEmail = (e: IEmailEntry): boolean => isJunkEmail(e.email) || (!OFFICIAL.has(e.source) && (
    (badSite && siteOf(e.sourceUrl) === site)
    || sharing.isForeign(doc, `mail:${e.email.toLowerCase()}`, e.email.slice(e.email.lastIndexOf("@") + 1))
  ));
  // La plantilla de un sitio trae las redes de quien la vende: «instagram.com/wixstudio».
  const dropLink = (l: ISocialLink): boolean => (badSite && (!l.sourceUrl || siteOf(l.sourceUrl) === site))
    || sharing.isForeign(doc, `red:${l.url.toLowerCase()}`, l.url.toLowerCase().replace(/^https?:\/\/[^/]+\/?/, ""));

  const foreign: ForeignContact = {
    website: badSite ? doc.website : null,
    websiteSource: badSite ? doc.websiteSource : null,
    emails: emails.filter(dropEmail),
    phones: phones.filter(dropPhone),
    websitePhone: badSite ? doc.websitePhone : null,
    websiteAddress: badSite ? doc.websiteAddress : null,
    contactFormUrl: badSite ? doc.contactFormUrl : null,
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
    primaryEmail: pickPrimary([...ownEmails]),
    phones: ownPhones,
    phone: phoneDropped ? ownPhones[0]?.phone ?? null : doc.phone,
    phoneSource: phoneDropped ? ownPhones[0]?.source ?? null : doc.phoneSource,
    websitePhone: badSite ? null : doc.websitePhone,
    websiteAddress: badSite ? null : doc.websiteAddress,
    contactFormUrl: badSite ? null : doc.contactFormUrl,
    socialLinks: links.filter(l => !dropLink(l)),
    mapsUrl: badListing ? null : doc.mapsUrl,
    hours: badListing ? null : doc.hours,
  };
  return { own, foreign: orNull(foreign) };
}
