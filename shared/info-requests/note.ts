/**
 * La nota pública de un pedido que venció sin respuesta.
 *
 * REGLA: afirma una sola cosa, que el organismo no contestó dentro del plazo. Nunca dice que la compra
 * es irregular: el precio puede ser un error de carga. Tampoco nombra al proveedor ni a quien firma.
 *
 * El aviso al dueño y la página usan este mismo texto. Lo que él revisa es lo que sale.
 */
import { ANOMALY_DOCUMENTS, publishedPrice } from "../info-request";
import type { RequestPurchase } from "./select";
import type { RequestStatus } from "./state";

export interface OverdueNoteInput {
  authorityName: string;
  purchases: readonly RequestPurchase[];
  sentAt: Date;
  /** "YYYY-MM-DD" en Uruguay. */
  dueAt: string;
  noteAt: Date;
  status: RequestStatus;
  extended?: boolean | undefined;
  repliedAt?: Date | undefined;
}

export interface OverdueNotePurchase {
  compraId: string;
  releaseId: string;
  heading: string;
  facts: string[];
  officialUrl: string;
}

export interface OverdueNote {
  title: string;
  /** El organismo contestó después de publicada la nota. */
  update: string | null;
  lead: string;
  purchases: OverdueNotePurchase[];
  asked: readonly string[];
  law: { cite: string; quote: string }[];
  limits: string[];
}

export const LAW_URL = "https://www.impo.com.uy/bases/leyes/18381-2008";

const LAW = [
  {
    cite: "Ley 18.381, Artículo 15",
    quote: "En caso contrario tendrá un plazo máximo de veinte días hábiles para permitir o negar el acceso o contestar la consulta.",
  },
  {
    cite: "Ley 18.381, Artículo 18",
    quote: "Vencido el plazo de veinte días hábiles desde la presentación de la solicitud, si no ha mediado prórroga o vencida la misma sin que exista resolución expresa notificada al interesado, éste podrá acceder a la información respectiva, considerándose falta grave la negativa de cualquier funcionario a proveérsela […].",
  },
];

const REPLIES: Partial<Record<RequestStatus, { title: string; verb: string }>> = {
  answered: { title: "respondió un pedido de información pública", verb: "respondió el pedido" },
  denied: { title: "negó un pedido de información pública", verb: "negó la información" },
  redirected: { title: "derivó un pedido de información pública", verb: "derivó el pedido a otra vía" },
};

const longDate = (at: Date, timeZone = "America/Montevideo"): string =>
  new Intl.DateTimeFormat("es-UY", { day: "numeric", month: "long", year: "numeric", timeZone }).format(at);

const pesos = (amount: number): string => `$ ${new Intl.NumberFormat("es-UY", { maximumFractionDigits: 0 }).format(amount)}`;

export function buildOverdueNote(n: OverdueNoteInput): OverdueNote {
  const one = n.purchases.length === 1;
  const reply = REPLIES[n.status];
  return {
    title: `${n.authorityName} ${reply?.title ?? "no respondió un pedido de información pública"}`,
    update: reply ? `Actualización: ${n.authorityName} ${reply.verb}. Lo registramos el ${longDate(n.repliedAt ?? n.noteAt)}. El resto del texto es el de la publicación original.` : null,
    lead: [
      `El Estado publicó ${one ? "una compra con un precio muy superior al habitual y no explicó" : `${n.purchases.length} compras con precios muy superiores a los habituales y no explicó`} por qué.`,
      `El ${longDate(n.sentAt)} le pedimos los documentos a ${n.authorityName}.`,
      `El plazo legal${n.extended ? ", con su prórroga," : ""} venció el ${longDate(new Date(`${n.dueAt}T00:00:00Z`), "UTC")}.`,
      `Al ${longDate(n.noteAt)} no recibimos respuesta.`,
    ].join(" "),
    purchases: n.purchases.map(p => ({
      compraId: p.compraId,
      releaseId: p.releaseId,
      heading: `Compra N.º ${p.compraId}, ${p.organism}`,
      facts: [
        ...p.items.map(i => `${i.description}: precio unitario publicado de ${publishedPrice(i.unitPrice, i.currency)}.`),
        `La diferencia con el máximo habitual de nuestros registros suma ${pesos(p.excessUyu)}.`,
      ],
      officialUrl: p.officialUrl,
    })),
    asked: ANOMALY_DOCUMENTS,
    law: LAW,
    limits: [
      `No sabemos por qué ${one ? "el precio es ese" : "los precios son esos"}. Puede haber un error de carga o una característica que el registro no publica. Los documentos que pedimos lo aclaran.`,
      ...(n.extended || reply ? [] : ["El organismo puede extender el plazo por escrito y con motivos. No recibimos un pedido de prórroga."]),
      "Esta nota informa la falta de respuesta dentro del plazo. Si el organismo contesta, la actualizamos.",
    ],
  };
}

/** La nota en texto plano, para el aviso al dueño. */
export function noteText(note: OverdueNote): string {
  return [
    note.title,
    ...(note.update ? [note.update] : []),
    note.lead,
    ...note.purchases.map(p => [p.heading, ...p.facts, `Ficha oficial: ${p.officialUrl}`].join("\n")),
    `Qué pedimos:\n${note.asked.map(a => `- ${a}`).join("\n")}`,
    `Qué dice la ley:\n${note.law.map(l => `«${l.quote}» (${l.cite})`).join("\n")}`,
    `Qué no sabemos:\n${note.limits.join("\n")}`,
  ].join("\n\n");
}
