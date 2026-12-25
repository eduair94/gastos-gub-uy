/** Los avisos al dueño. Llevan el texto del pedido SIN la identidad: pasan por el correo del sitio. */
import type { OwnerAction } from "../../../shared/info-requests/state";
import { type RenderedEmail, renderPlainEmail } from "../../emails/templates";
import type { NoticeKind, StoredRequest } from "./run";

const LABELS: Record<OwnerAction, string> = {
  cancel: "Cancelar este pedido",
  answered: "Respondió",
  denied: "Negó la información",
  redirected: "Lo derivó a otra vía",
  extended: "Pidió prórroga",
  bounced: "El correo rebotó o no salió",
  delivered: "El correo sí salió",
  overdue: "Venció sin respuesta",
};

const REPLIES: OwnerAction[] = ["answered", "denied", "redirected", "extended"];

function when(at: Date): string {
  return new Intl.DateTimeFormat("es-UY", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Montevideo" }).format(at);
}

function day(value: string): string {
  return new Intl.DateTimeFormat("es-UY", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${value}T00:00:00Z`));
}

function content(kind: NoticeKind, r: StoredRequest): { subject: string; lead: string; actions: OwnerAction[] } {
  const who = r.authorityName;
  if (kind === "scheduled") {
    return {
      subject: `Pedido a ${who}: sale el ${when(r.sendAfter!)}`,
      lead: `Este pedido sale solo, con tu firma, el ${when(r.sendAfter!)}. Si ves un error, cancelalo antes. Al enviarlo se agregan tus datos.`,
      actions: ["cancel"],
    };
  }
  if (kind === "sent") {
    return {
      subject: `Pedido enviado a ${who}: vence el ${day(r.dueAt!)}`,
      lead: `El pedido salió desde tu buzón. El plazo vence el ${day(r.dueAt!)}. Cuando llegue la respuesta, marcala acá.`,
      actions: [...REPLIES, "bounced"],
    };
  }
  if (kind === "due") {
    return {
      subject: `Venció el pedido a ${who}`,
      lead: `El plazo venció el ${day(r.dueAt!)}. Revisá primero si el correo rebotó. La ficha dice «sin respuesta» sólo si lo confirmás.`,
      actions: ["bounced", ...REPLIES, "overdue"],
    };
  }
  if (r.status === "uncertain") {
    return {
      subject: `Revisá si salió el pedido a ${who}`,
      lead: `El envío se cortó (${r.lastError}). Buscalo en tu carpeta de enviados y decí qué pasó. El sistema no lo reintenta.`,
      actions: ["delivered", "bounced"],
    };
  }
  if (r.status === "failed") {
    return {
      subject: `No salió el pedido a ${who}`,
      lead: `El servidor rechazó el correo (${r.lastError}). No hay más pedidos a este organismo hasta corregir su dirección y liberar este: npm run info-requests -- --release=${r.id}`,
      actions: [],
    };
  }
  return {
    subject: `Se canceló el pedido a ${who}`,
    lead: `No salió: ${r.lastError}. No tenés que hacer nada.`,
    actions: [],
  };
}

export function renderNotice(kind: NoticeKind, r: StoredRequest, link: (action: OwnerAction) => string): RenderedEmail {
  const { subject, lead, actions } = content(kind, r);
  return renderPlainEmail({
    subject,
    lead,
    links: actions.map(a => ({ label: LABELS[a], url: link(a) })),
    quote: `Para: ${r.address ?? r.channel}\nAsunto: ${r.title}\n\n${r.body}`,
    foot: "Aviso interno de los pedidos automáticos de información.",
  });
}
