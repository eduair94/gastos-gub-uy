import type { IEmailEntry, IPhoneEntry } from "../../../shared/models/supplier_contacts";
import { emailRank, normalizeEmail } from "./hygiene";

const DAY = "(?:0[1-9]|1[0-2])S(?:0[1-9]|[12]\\d|3[01])";
/** Con separador vale cualquier año. Sin él, sólo hasta 2029: «2030 xxxx» es una numeración real de Montevideo. */
const DATES = [
  ...["-", "\\.", "/"].map(s => new RegExp(`^20\\d\\d${s}${DAY.replace("S", s)}$`)),
  new RegExp(`^20[0-2]\\d${DAY.replace("S", "")}$`),
  /^20[0-2]\d\s*[-–]\s*20[0-3]\d$/,
];

/** «2026-12-28» y «© 2019-2026» tienen la forma de un teléfono de Montevideo: ocho dígitos que empiezan con 2. */
export function isDate(value: string): boolean {
  return DATES.some(rx => rx.test(value.trim()));
}

/** El número sin el texto de alrededor: «Teléfono092 645 353Llamanos» es «092 645 353». */
export function barePhone(value: string): string {
  const start = value.replace(/^[^\d(+]+/, "");
  const bare = start.slice(0, start.search(/\d\D*$/) + 1);
  return bare.startsWith("(") && !bare.includes(")") ? bare.slice(1).trim() : bare;
}

interface Values {
  emails?: IEmailEntry[] | null;
  phones?: IPhoneEntry[] | null;
  websitePhone?: string | null;
  phone?: string | null;
  phoneSource?: string | null;
}

function mergeEmails(rows: IEmailEntry[]): IEmailEntry[] {
  const best = new Map<string, IEmailEntry>();
  for (const e of rows) {
    const key = e.email.toLowerCase();
    const prev = best.get(key);
    if (!prev || emailRank(e) > emailRank(prev)) best.set(key, e);
  }
  return [...best.values()];
}

/** Arregla lo que se guardó antes de estas reglas. Un teléfono de un registro oficial no se toca. */
export function tidyContact<T extends Values>(doc: T): Pick<T, keyof Values & keyof T> {
  const fix = (phone: string): string | null => isDate(phone) ? null : barePhone(phone) || phone;
  const phones = (doc.phones ?? []).flatMap((p) => {
    const phone = p.source === "website" ? fix(p.phone) : p.phone;
    return phone ? [{ ...p, phone }] : [];
  });
  const out: Values = {
    emails: mergeEmails((doc.emails ?? []).map(e => ({ ...e, email: normalizeEmail(e.email) ?? e.email }))),
    phones,
    websitePhone: doc.websitePhone ? fix(doc.websitePhone) : doc.websitePhone ?? null,
  };
  if ("phone" in doc) {
    out.phone = doc.phone && doc.phoneSource === "website" ? fix(doc.phone) : doc.phone ?? null;
    out.phoneSource = doc.phoneSource ?? null;
    // El teléfono principal era una fecha: pasa al siguiente de la lista.
    if (doc.phone && !out.phone) [out.phone, out.phoneSource] = [phones[0]?.phone ?? null, phones[0]?.source ?? null];
  }
  return out as Pick<T, keyof Values & keyof T>;
}
