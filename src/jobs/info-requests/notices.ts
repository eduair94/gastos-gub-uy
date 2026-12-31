/** Los avisos al dueño. Llevan el texto del pedido SIN la identidad: pasan por el correo del sitio. */
import { buildOverdueNote, noteText } from "../../../shared/info-requests/note";
import type { ReplyKind, RequestReply } from "../../../shared/info-requests/reply";
import type { OwnerAction, RequestStatus } from "../../../shared/info-requests/state";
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
  overdue: "No hubo respuesta: publicar la nota",
  hold: "No publicar la nota",
  holdReply: "No publicar estas citas",
  receipt: "Sólo es un acuse de recibo",
};

const REPLIES: OwnerAction[] = ["answered", "denied", "redirected", "extended"];
const STATUS: Partial<Record<RequestStatus, string>> = { sent: "en plazo", overdue: "vencido sin respuesta", answered: "contestado", denied: "negado", redirected: "derivado" };

function when(at: Date): string {
  return new Intl.DateTimeFormat("es-UY", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Montevideo" }).format(at);
}

function day(value: string): string {
  return new Intl.DateTimeFormat("es-UY", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${value}T00:00:00Z`));
}

const sentence = (text: string): string => text[0]!.toUpperCase() + text.slice(1);

const SAYS: Record<ReplyKind, string> = {
  "acuse": "acusó recibo",
  "prorroga": "pidió prórroga",
  "respondio": "contestó",
  "nego": "negó la información",
  "derivo": "derivó el pedido a otra vía",
  "sin-leer": "escribió",
};

function replyContent(r: StoredRequest, reply: RequestReply): { subject: string; lead: string; actions: OwnerAction[] } {
  const files = reply.attachments ? ` Adjuntos: ${reply.attachments}${reply.unread ? `, sin leer enteros: ${reply.unread}` : ""}.` : "";
  const next = reply.kind === "sin-leer"
    ? "No pude comprobar qué dice. Leelo en tu Gmail y marcalo acá."
    : reply.kind === "prorroga" && r.status === "sent"
      ? `Ya sumé la prórroga: el plazo vence el ${day(r.dueAt!)}.`
      : reply.findings.length
        ? `Estas citas se publican solas en la ficha de cada compra el ${when(reply.visibleAt!)}. Si ves un error o un dato personal, frenalas antes.`
        : `No encontré una explicación del precio que pueda citar. El pedido figura como ${STATUS[r.status] ?? r.status}. Si está mal, corregilo acá.`;
  return {
    subject: `${r.authorityName} ${SAYS[reply.kind]}`,
    lead: `Llegó un correo de ${reply.from}.${files} ${next}`,
    actions: [...(reply.findings.length ? ["holdReply" as const] : []), ...REPLIES, "receipt"],
  };
}

const findingsText = (reply: RequestReply): string =>
  reply.findings.map(f => `Compra N.º ${f.compraId}, ${f.item}\nCausa: ${f.cause}\n«${f.quote}»`).join("\n\n");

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
      lead: `El plazo venció el ${day(r.dueAt!)}. No publiqué nada: ${r.overdueReason}. Revisá si contestaron, si pidieron prórroga o si el correo rebotó, y decí qué pasó.${r.notePurchases ? " Si no hubo respuesta, abajo está la nota que se publica." : ""}`,
      actions: ["bounced", ...REPLIES, ...(r.notePurchases ? ["overdue" as const] : [])],
    };
  }
  if (kind === "unanswered") {
    return {
      subject: `${who} no respondió: la nota sale el ${when(r.noteAfter!)}`,
      lead: `El plazo venció el ${day(r.dueAt!)} y no encontré una respuesta en tu Gmail. Esta nota se publica sola el ${when(r.noteAfter!)}. Después, la ronda de LinkedIn se la cuenta a periodistas. Si contestaron o ves un error, frenala antes.`,
      actions: ["hold", ...REPLIES, "bounced"],
    };
  }
  if (kind === "published") {
    return {
      subject: `Publicada: ${who} no respondió el pedido`,
      lead: "La nota ya está en el sitio. La próxima ronda de LinkedIn se la cuenta a periodistas. Si contestan, marcalo acá y la nota se actualiza.",
      actions: [...REPLIES, "bounced", "hold"],
    };
  }
  if (kind === "mail" && r.status === "sent") {
    return {
      subject: `¿Respondió ${who}? Revisá tu Gmail`,
      lead: `${sentence(r.overdueReason!)}. Si es la respuesta, una prórroga o un rebote, marcalo acá. Si el último mensaje sólo es un acuse de recibo, también marcalo: el plazo sigue.`,
      actions: [...REPLIES, "receipt", "bounced"],
    };
  }
  if (kind === "mail") {
    return {
      subject: `La nota sobre ${who}: revisá tu Gmail`,
      lead: `La nota está publicada y ${r.overdueReason}. Fijate si contestaron y decí qué pasó. Hasta entonces no se la cuento a más periodistas.`,
      actions: [...REPLIES, "bounced", "overdue", "hold"],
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

/** La nota tal como sale, con la fecha prevista si todavía no se publicó. */
function noteQuote(r: StoredRequest): string {
  return noteText(buildOverdueNote({
    authorityName: r.authorityName,
    purchases: r.notePurchases!,
    sentAt: r.sentAt!,
    dueAt: r.dueAt!,
    noteAt: r.noteAt ?? r.noteAfter ?? r.overdueNoticeAt!,
    status: "overdue",
    extended: !!r.extendedAt,
  }));
}

export function renderNotice(kind: NoticeKind, r: StoredRequest, link: (action: OwnerAction) => string, reply?: RequestReply): RenderedEmail {
  const { subject, lead, actions } = reply ? replyContent(r, reply) : content(kind, r);
  // Con la nota ya publicada, el mismo enlace descarta el mensaje.
  const label = (a: OwnerAction) => (a === "overdue" && r.status === "overdue" ? "No es una respuesta: dejar la nota" : LABELS[a]);
  const showsNote = !!r.notePurchases && (kind === "due" || kind === "unanswered" || kind === "published");
  return renderPlainEmail({
    subject,
    lead,
    links: actions.map(a => ({ label: label(a), url: link(a) })),
    quote: reply?.findings.length ? findingsText(reply) : showsNote ? noteQuote(r) : `Para: ${r.address ?? r.channel}\nAsunto: ${r.title}\n\n${r.body}`,
    foot: "Aviso interno de los pedidos automáticos de información.",
  });
}
