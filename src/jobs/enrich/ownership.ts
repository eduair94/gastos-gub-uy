/**
 * ¿Este contacto es de esta empresa?
 *
 * Google Maps devuelve el negocio que está en la dirección registrada. Muchas empresas registran la
 * de su estudio contable, la de un cowork o la de una red de cobranza. Medido el 25-12-2026: 4.234 de
 * 18.757 sitios web y 9.172 de 29.113 correos eran de otra empresa. El sitio del estudio Ferrere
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

/** El sitio se parece al nombre: comparte una palabra propia, la sigla o el nombre corrido. */
export function nameMatchesSite(name: string, site: string): boolean {
  const label = site.replace(SUFFIX, "").replace(/[^a-z0-9]/g, "");
  // En el Estado el lugar sí identifica: «montevideo.gub.uy» es de la Intendencia de Montevideo.
  if (/(?:^|\.)gub\.uy(?:\/|$)/.test(site) && contentTokens(name).some(t => t.length >= 5 && !OFFICE.has(t) && label.includes(t))) return true;
  if (label.length < 3 || GENERIC.has(label)) return false;
  if (ownTokens(name).some(t => t.length >= 4 ? label.includes(t) : label.startsWith(t) || label.endsWith(t))) return true;
  const words = normalizeCompanyName(name).split(" ").filter(Boolean);
  if (label.length >= 4 && words.join("").includes(label)) return true;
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

/** Une lo publicado con lo apartado antes: cada corrida decide de nuevo sobre todo lo que se encontró. */
export function rejoin<T extends ContactFields>(doc: T, foreign: ForeignContact | null | undefined): T {
  if (!foreign) return doc;
  return {
    ...doc,
    website: doc.website ?? foreign.website,
    websiteSource: doc.website ? doc.websiteSource : foreign.websiteSource,
    emails: uniqueBy([...foreign.emails, ...(doc.emails ?? [])], e => e.email),
    phones: uniqueBy([...foreign.phones, ...(doc.phones ?? [])], p => `${phoneKey(p.phone)}|${p.source}`),
    websitePhone: doc.websitePhone ?? foreign.websitePhone,
    websiteAddress: doc.websiteAddress ?? foreign.websiteAddress,
    contactFormUrl: doc.contactFormUrl ?? foreign.contactFormUrl,
    socialLinks: uniqueBy([...foreign.socialLinks, ...(doc.socialLinks ?? [])], l => l.url),
    mapsUrl: doc.mapsUrl ?? foreign.mapsUrl,
    hours: doc.hours ?? foreign.hours,
  };
}

/** Qué empresas distintas muestran cada sitio, correo y teléfono. Un RUT con dos grafías cuenta una vez. */
export class ContactSharing {
  private readonly owners = new Map<string, Map<string, string>>();

  constructor(docs: Iterable<ContactFields>) {
    for (const d of docs) {
      const company = phoneKey(d.rut ?? "") || d.name;
      for (const key of this.keysOf(d)) {
        const owners = this.owners.get(key) ?? new Map<string, string>();
        this.owners.set(key, owners.set(company, d.name));
      }
    }
  }

  private keysOf(d: ContactFields): string[] {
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
    if (site && nameMatchesSite(doc.name, site)) return false;
    const company = phoneKey(doc.rut ?? "") || doc.name;
    const others = [...(this.owners.get(key) ?? [])].filter(([c]) => c !== company).map(([, name]) => name);
    if (!others.length) return false;
    const mine = new Set(ownTokens(doc.name).filter(t => t.length >= 4));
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
  const badSite = !!site && !site.includes(".") || !!site && !OFFICIAL.has(doc.websiteSource ?? "") && sharing.isForeign(doc, `web:${site}`, site);
  const badPhone = (p: IPhoneEntry): boolean => p.source === "googleMaps" && sharing.isForeign(doc, `tel:${phoneKey(p.phone)}`, null);
  // El sitio, el teléfono y el horario salen de la misma ficha de Google Maps: si uno es ajeno, los tres lo son.
  const badListing = (badSite && doc.websiteSource === "googleMaps") || phones.some(badPhone);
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
  const found = Object.values(foreign).some(v => Array.isArray(v) ? v.length > 0 : v !== null);
  return { own, foreign: found ? foreign : null };
}
