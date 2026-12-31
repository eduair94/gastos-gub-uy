/**
 * El buzón del dueño, para saber si un organismo contestó un pedido antes de publicar que no lo hizo.
 *
 * REGLA: ante la duda, `unreadable`. «No encontré nada» sólo vale si la misma sesión encontró antes la
 * carta enviada: eso prueba que es el buzón correcto y que la búsqueda anda.
 *
 * TRAMPA: es el correo personal de una persona. Abrí cada carpeta en sólo lectura. No escribas en un log
 * ni en la base asuntos, textos ni direcciones completas. `readReplies` devuelve el texto de un mensaje
 * sólo si Gmail autenticó al remitente y el dominio es del organismo: el número de compra es público, y
 * cualquiera puede escribir un correo que lo nombre.
 */
import { ImapFlow, type SearchObject } from "imapflow";
import { simpleParser } from "mailparser";
import { PROCEDURES_PORTAL, REQUEST_AUTHORITIES } from "../../shared/info-requests/authorities";
import { replyText } from "../../shared/info-requests/reply";
import type { SeenMail } from "../../shared/info-requests/state";

export interface LetterRef {
  /** Con sus ángulos, como salió en la carta. */
  messageId: string;
  address: string;
  /** El nombre del organismo, como firma en el portal de trámites. */
  authority: string;
  compraIds: string[];
}

export interface ReplyAttachment {
  filename: string;
  content: Buffer;
}

/** Un mensaje del organismo, listo para leer. */
export interface ReplyMail {
  from: string;
  at: Date;
  /** Contesta en el hilo de nuestra carta. */
  inThread: boolean;
  subject: string;
  /** Sin el mensaje citado. */
  text: string;
  attachments: ReplyAttachment[];
}

export type MailboxFinding =
  | { state: "unreadable" }
  | { state: "read"; messages: SeenMail[] };

export interface OwnerMailbox {
  /** Los mensajes que pueden ser una respuesta, un rebote o una prórroga, desde `since`. */
  findReply(letter: LetterRef, since: Date): Promise<MailboxFinding>;
  /** Los mensajes auténticos del organismo que `known` no tiene. `null` si no se pudo leer. */
  readReplies(letter: LetterRef, since: Date, known: (at: Date) => boolean): Promise<ReplyMail[] | null>;
}

export interface MessageHead {
  from: string;
  /** El nombre que acompaña a la dirección. */
  name?: string | undefined;
  at: Date;
  threadId?: string | undefined;
  uid?: number | undefined;
}

export interface ImapSession {
  /** «Todos», spam y papelera, en ese orden. `null` si Gmail oculta alguna: faltaría una parte del correo. */
  folders(): Promise<[all: string, junk: string, trash: string] | null>;
  /** Texto en la sintaxis del buscador de Gmail, o un hilo entero. */
  search(folder: string, query: string | { threadId: string }): Promise<MessageHead[]>;
  /** El mensaje entero, como llegó. */
  source(folder: string, uid: number): Promise<Buffer>;
  close(): Promise<void>;
}

export interface MailboxContext {
  owner: string;
  /** El remitente de los avisos del sitio: nombran los mismos organismos y compras. */
  siteSender: string;
  /** Dominios de los otros organismos con pedidos propios. */
  otherDomains: string[];
  /** Los nombres de todos los organismos con pedidos propios. */
  authorities: string[];
}

const fold = (text: string): string => text.normalize("NFD").replace(/[\u0300-\u036F]/g, "").toLowerCase().trim();

/** El portal avisa en nombre de otro organismo. El 29-12-2026 un acuse del MSP contó para tres. */
function isForAnother(m: MessageHead, letter: LetterRef, c: MailboxContext): boolean {
  if (domainOf(m.from) !== PROCEDURES_PORTAL || !m.name) return false;
  const name = fold(m.name);
  return name !== fold(letter.authority) && (name.startsWith("ministerio") || c.authorities.some(a => fold(a) === name));
}

/** `transparencia.asse.com.uy` y `asse.com.uy` son el mismo dueño. */
const ownerDomain = (domain: string): string => domain.split(".").slice(-3).join(".");

function isFromAuthority(m: MessageHead, letter: LetterRef): boolean {
  const domain = domainOf(m.from);
  if (domain === PROCEDURES_PORTAL) return fold(m.name ?? "") === fold(letter.authority);
  return !!domain && ownerDomain(domain) === ownerDomain(domainOf(letter.address));
}

/** La propiedad de cada método que dice qué dominio comprobó Gmail. */
const PROVES: Readonly<Record<string, readonly string[]>> = { dkim: ["header.i", "header.d"], spf: ["smtp.mailfrom"] };

/**
 * Gmail comprobó que el correo salió del dominio que dice. Sólo vale el primer encabezado: lo pone Gmail.
 *
 * TRAMPA: el encabezado repite direcciones que elige quien escribe. `dkim=pass+header.d=x.gub.uy@falso.com`
 * es una dirección válida. Por eso cada método se lee al principio de su tramo y el dominio es lo que
 * sigue a la última arroba. Una comilla, una barra o un paréntesis suelto lo vuelve dudoso: no vale.
 */
export function isAuthentic(results: string | undefined, domain: string): boolean {
  if (!results || /["\\]/.test(results)) return false;
  const [server, ...methods] = results.replace(/\([^()]*\)/g, " ").split(";").map(s => s.trim());
  if (server?.toLowerCase() !== "mx.google.com" || methods.some(m => /[()]/.test(m))) return false;
  return methods.some((m) => {
    const [verdict, ...properties] = m.toLowerCase().split(/\s+/);
    const [method, result] = verdict!.split("=");
    return result === "pass" && properties.some((p) => {
      const at = p.indexOf("=");
      return !!PROVES[method!]?.includes(p.slice(0, at)) && ownerDomain(p.slice(at + 1).split("@").at(-1)!) === ownerDomain(domain);
    });
  });
}

const domainOf = (address: string): string => address.split("@")[1]?.toLowerCase() ?? "";

/** Las búsquedas de Gmail que encuentran una respuesta fuera del hilo. */
export function replyQueries(letter: LetterRef, since: Date, c: MailboxContext): string[] {
  const domain = domainOf(letter.address);
  const base = `after:${Math.floor(since.getTime() / 1000)} -from:me -from:${c.siteSender}`;
  const others = c.otherDomains.filter(d => d !== domain).map(d => ` -from:${d}`).join("");
  return [
    `from:${domain}`,
    `subject:(${letter.compraIds.join(" OR ")})`,
    `from:(mailer-daemon OR postmaster) "${letter.address}"`,
    `from:gub.uy {"18.381" "acceso a la información"}${others}`,
  ].map(q => `${q} ${base}`);
}

export function ownerMailbox(open: () => Promise<ImapSession>, context: MailboxContext): OwnerMailbox {
  type Found = MessageHead & { folder: string; hidden: boolean; inThread: boolean };

  /** `null` si la sesión no prueba nada: falta una carpeta o no aparece la carta enviada. */
  async function find(session: ImapSession, letter: LetterRef, since: Date): Promise<Found[] | null> {
    const folders = await session.folders();
    if (!folders) return null;
    const [sent] = await session.search(folders[0], `rfc822msgid:${letter.messageId.replace(/[<>]/g, "")}`);
    if (!sent?.threadId) return null;

    // Un mensaje sale en varias búsquedas.
    const found = new Map<string, Found>();
    for (const folder of folders) {
      const thread = await session.search(folder, { threadId: sent.threadId });
      const replies = thread.filter(m => m.at >= since && m.from.toLowerCase() !== context.owner.toLowerCase());
      const others: MessageHead[] = [];
      for (const query of replyQueries(letter, since, context)) others.push(...await session.search(folder, query));
      const add = (m: MessageHead, inThread: boolean) => found.set(`${m.from} ${m.at.getTime()}`, { ...m, folder, hidden: folder !== folders[0], inThread });
      for (const m of others) if (!isForAnother(m, letter, context)) add(m, false);
      for (const m of replies) add(m, true);
    }
    return [...found.values()].sort((a, b) => a.at.getTime() - b.at.getTime());
  }

  async function withSession<T>(use: (session: ImapSession) => Promise<T | null>): Promise<T | null> {
    let session: ImapSession | undefined;
    try {
      session = await open();
      return await use(session);
    }
    catch {
      return null; // el mensaje de un error de IMAP puede repetir datos del buzón
    }
    finally {
      await session?.close().catch(() => {});
    }
  }

  return {
    async findReply(letter, since) {
      const found = await withSession(session => find(session, letter, since));
      if (!found) return { state: "unreadable" };
      return { state: "read", messages: found.map(m => ({ from: domainOf(m.from) || "un remitente sin dominio", at: m.at, hidden: m.hidden })) };
    },
    readReplies: (letter, since, known) => withSession(async (session) => {
      const found = await find(session, letter, since);
      if (!found) return null;
      const mails: ReplyMail[] = [];
      for (const m of found) {
        // Lo que está en spam lo mira el dueño.
        if (m.hidden || m.uid === undefined || known(m.at) || !isFromAuthority(m, letter)) continue;
        const parsed = await simpleParser(await session.source(m.folder, m.uid));
        const results = parsed.headerLines.find(h => h.key === "authentication-results")?.line.replace(/^[^:]*:/, "").replace(/\s+/g, " ");
        if (!isAuthentic(results, domainOf(m.from))) continue;
        mails.push({
          from: domainOf(m.from), at: m.at, inThread: m.inThread, subject: parsed.subject ?? "", text: replyText(parsed.text ?? ""),
          // Los logos de la firma llegan como adjuntos del cuerpo.
          attachments: parsed.attachments.filter(a => !a.related).map(a => ({ filename: a.filename ?? "", content: a.content })),
        });
      }
      return mails;
    }),
  };
}

async function openGmail(host: string, user: string, pass: string): Promise<ImapSession> {
  // `logger: false`: el registro de imapflow incluye los mensajes.
  const client = new ImapFlow({ host, port: 993, secure: true, auth: { user, pass }, logger: false, connectionTimeout: 20_000, socketTimeout: 45_000 });
  client.on("error", () => {}); // sin escucha, un corte de red termina el proceso
  await client.connect();
  let current = "";
  return {
    async folders() {
      const list = await client.list();
      const path = (use: string) => list.find(f => f.specialUse === use)?.path;
      const [all, junk, trash] = [path("\\All"), path("\\Junk"), path("\\Trash")];
      return all && junk && trash ? [all, junk, trash] : null;
    },
    async search(folder, query) {
      if (current !== folder) {
        await client.mailboxOpen(folder, { readOnly: true });
        current = folder;
      }
      const criteria: SearchObject = typeof query === "string" ? { gmraw: query } : { threadId: query.threadId };
      const uids = await client.search(criteria, { uid: true, strict: true });
      // `false` o `undefined` es un rechazo del servidor, no una búsqueda vacía.
      if (!Array.isArray(uids)) throw new Error("búsqueda rechazada");
      if (!uids.length) return [];
      const messages = await client.fetchAll(uids, { envelope: true, internalDate: true, threadId: true }, { uid: true });
      if (messages.length !== uids.length) throw new Error("lectura incompleta");
      return messages.map((m) => {
        const at = new Date(m.internalDate ?? m.envelope?.date ?? Number.NaN);
        if (Number.isNaN(at.getTime())) throw new Error("mensaje sin fecha");
        const from = m.envelope?.from?.[0];
        return { from: from?.address ?? "", name: from?.name, at, threadId: m.threadId, uid: m.uid };
      });
    },
    async source(folder, uid) {
      if (current !== folder) {
        await client.mailboxOpen(folder, { readOnly: true });
        current = folder;
      }
      const message = await client.fetchOne(String(uid), { source: true }, { uid: true });
      if (!message || !message.source) throw new Error("mensaje sin contenido");
      return message.source;
    },
    close: () => client.logout(),
  };
}

export function createOwnerMailbox(env: NodeJS.ProcessEnv): OwnerMailbox | null {
  const smtp = env.INFO_REQUESTS_SMTP_HOST;
  const user = env.INFO_REQUESTS_SMTP_USER;
  const pass = env.INFO_REQUESTS_SMTP_PASS;
  if (!smtp || !user || !pass) return null;
  return ownerMailbox(() => openGmail(smtp.replace(/^smtp\./, "imap."), user, pass), {
    owner: user,
    siteSender: /[^\s<>]+@[^\s<>]+/.exec(env.ALERTS_FROM_EMAIL ?? "")?.[0] ?? "onboarding@resend.dev",
    otherDomains: [...new Set(Object.values(REQUEST_AUTHORITIES).flatMap(a => a.address ? [domainOf(a.address)] : []))],
    authorities: Object.values(REQUEST_AUTHORITIES).map(a => a.name),
  });
}
