/**
 * El buzón del dueño, para saber si un organismo contestó un pedido antes de publicar que no lo hizo.
 *
 * REGLA: ante la duda, `unreadable`. «No encontré nada» sólo vale si la misma sesión encontró antes la
 * carta enviada: eso prueba que es el buzón correcto y que la búsqueda anda.
 *
 * TRAMPA: es el correo personal de una persona. Abrí cada carpeta en sólo lectura. No devuelvas ni
 * escribas en un log asuntos, textos ni direcciones completas.
 */
import { ImapFlow, type SearchObject } from "imapflow";
import { REQUEST_AUTHORITIES } from "../../shared/info-requests/authorities";

export interface LetterRef {
  /** Con sus ángulos, como salió en la carta. */
  messageId: string;
  address: string;
  compraIds: string[];
}

export type MailboxFinding =
  | { state: "none" | "unreadable" }
  /** `from` es sólo el dominio. */
  | { state: "found"; from: string; at: Date };

export interface OwnerMailbox {
  /** La carta enviada está en el buzón. */
  hasLetter(letter: LetterRef): Promise<boolean>;
  /** El mensaje más nuevo que puede ser una respuesta, un rebote o una prórroga, desde `since`. */
  findReply(letter: LetterRef, since: Date): Promise<MailboxFinding>;
}

export interface MessageHead {
  from: string;
  at: Date;
  threadId?: string | undefined;
}

export interface ImapSession {
  /** «Todos», spam y papelera, en ese orden. `null` si Gmail oculta alguna: faltaría una parte del correo. */
  folders(): Promise<[all: string, junk: string, trash: string] | null>;
  /** Texto en la sintaxis del buscador de Gmail, o un hilo entero. */
  search(folder: string, query: string | { threadId: string }): Promise<MessageHead[]>;
  close(): Promise<void>;
}

export interface MailboxContext {
  owner: string;
  /** El remitente de los avisos del sitio: nombran los mismos organismos y compras. */
  siteSender: string;
  /** Dominios de los otros organismos con pedidos propios. */
  otherDomains: string[];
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

const newest = (heads: MessageHead[]): MessageHead | undefined => heads.reduce<MessageHead | undefined>((a, b) => (a && a.at >= b.at ? a : b), undefined);

export function ownerMailbox(open: () => Promise<ImapSession>, context: MailboxContext): OwnerMailbox {
  async function withSession<T>(fallback: T, work: (session: ImapSession, folders: string[], all: string) => Promise<T>): Promise<T> {
    let session: ImapSession | undefined;
    try {
      session = await open();
      const folders = await session.folders();
      return folders ? await work(session, folders, folders[0]) : fallback;
    }
    catch {
      return fallback; // el mensaje de un error de IMAP puede repetir datos del buzón
    }
    finally {
      await session?.close().catch(() => {});
    }
  }
  const locate = async (session: ImapSession, all: string, letter: LetterRef) =>
    newest(await session.search(all, `rfc822msgid:${letter.messageId.replace(/[<>]/g, "")}`));

  return {
    hasLetter: letter => withSession(false, async (session, _folders, all) => !!await locate(session, all, letter)),
    findReply: (letter, since) => withSession<MailboxFinding>({ state: "unreadable" }, async (session, folders, all) => {
      const sent = await locate(session, all, letter);
      if (!sent?.threadId) return { state: "unreadable" };

      const found: MessageHead[] = [];
      for (const folder of folders) {
        const thread = await session.search(folder, { threadId: sent.threadId });
        found.push(...thread.filter(m => m.at >= since && m.from.toLowerCase() !== context.owner.toLowerCase()));
        for (const query of replyQueries(letter, since, context)) found.push(...await session.search(folder, query));
      }
      const last = newest(found);
      return last ? { state: "found", from: domainOf(last.from) || "un remitente sin dominio", at: last.at } : { state: "none" };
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
        return { from: m.envelope?.from?.[0]?.address ?? "", at, threadId: m.threadId };
      });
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
  });
}
