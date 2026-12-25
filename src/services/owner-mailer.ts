/**
 * El buzón del dueño, para los pedidos de información que él firma.
 *
 * Va aparte de `./mailer` (Resend) por dos motivos. El organismo le contesta a una persona, en el
 * mismo hilo. Y la cédula y el domicilio no pasan por el proveedor de correo del sitio.
 *
 * TRAMPA: no escribas en un log el mensaje de un error SMTP. Puede repetir la carta o la dirección.
 */
import nodemailer from "nodemailer";

export type OwnerSendResult =
  | { outcome: "sent"; messageId: string }
  | { outcome: "rejected" | "unknown"; code: string };

export interface OwnerIdentity {
  name: string;
  idNumber: string;
  address: string;
  contact: string;
}

export interface OwnerLetter {
  to: string;
  subject: string;
  text: string;
  messageId: string;
}

export interface OwnerMailer {
  /** Conecta y se identifica, sin mandar nada. */
  ready(): Promise<boolean>;
  send(letter: OwnerLetter): Promise<OwnerSendResult>;
}

const clean = (value: string | undefined): string => value?.replace(/\s+/g, " ").trim() ?? "";

/** La identidad completa que pide el artículo 13, o null si falta un dato. */
export function ownerIdentityFromEnv(env: NodeJS.ProcessEnv): OwnerIdentity | null {
  const identity: OwnerIdentity = {
    name: clean(env.INFO_REQUESTS_OWNER_NAME),
    idNumber: clean(env.INFO_REQUESTS_OWNER_ID),
    address: clean(env.INFO_REQUESTS_OWNER_ADDRESS),
    contact: clean(env.INFO_REQUESTS_OWNER_CONTACT),
  };
  return Object.values(identity).every(Boolean) ? identity : null;
}

export function signLetter(body: string, id: OwnerIdentity): string {
  return `${body}\n\n${id.name}\nDocumento de identidad: ${id.idNumber}\nDomicilio: ${id.address}\nContacto: ${id.contact}\n\nLa Unidad de Acceso a la Información Pública admite los pedidos por correo electrónico (dictamen 6/013).\n`;
}

/** Errores que nodemailer da sólo antes de mandar el mensaje. */
const BEFORE_MESSAGE = new Set(["EDNS", "EAUTH", "ENOAUTH", "EOAUTH2", "EENVELOPE", "ECONFIG"]);

/**
 * `rejected` = seguro que no salió. `unknown` = puede haber salido.
 *
 * No uses `command` para decidir: nodemailer pone "CONN" en todo corte de red, también en el que
 * ocurre después de mandar el mensaje. Ante la duda es `unknown`, que nunca se reintenta.
 */
export function classifySmtpError(err: unknown): Extract<OwnerSendResult, { code: string }> {
  const e = (err ?? {}) as { code?: unknown; responseCode?: unknown };
  const code = typeof e.code === "string" ? e.code : "UNKNOWN";
  const refused = typeof e.responseCode === "number" && e.responseCode >= 400;
  return {
    outcome: refused || BEFORE_MESSAGE.has(code) ? "rejected" : "unknown",
    code: refused ? `${code} ${e.responseCode}` : code,
  };
}

export function createOwnerMailer(env: NodeJS.ProcessEnv): OwnerMailer | null {
  const host = env.INFO_REQUESTS_SMTP_HOST;
  const user = env.INFO_REQUESTS_SMTP_USER;
  const pass = env.INFO_REQUESTS_SMTP_PASS;
  const name = clean(env.INFO_REQUESTS_OWNER_NAME);
  if (!host || !user || !pass || !name) return null;

  const port = Number(env.INFO_REQUESTS_SMTP_PORT || "465");
  const transport = nodemailer.createTransport({ host, port, secure: port === 465, requireTLS: true, auth: { user, pass } });
  return {
    async ready() {
      try {
        return await transport.verify();
      }
      catch {
        return false;
      }
    },
    async send({ to, subject, text, messageId }) {
      try {
        await transport.sendMail({ from: { name, address: user }, to, subject, text, messageId });
        return { outcome: "sent", messageId };
      }
      catch (err) {
        return classifySmtpError(err);
      }
    },
  };
}
