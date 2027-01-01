import { emailButton, emailEntries, emailHeading, emailLink, emailMoney, emailPage, emailParagraph, escapeHtml } from "../email/layout";
import type { INewsletterDailyIssue } from "../models/newsletter_daily_issue";

/**
 * El correo diario.
 *
 * TRAE DOS SALIDAS, NO UNA. Además del enlace de baja lleva uno de «quiero sólo el semanal».
 * Los suscriptos existentes pasaron a cadencia diaria sin pedirlo, y sin una salida intermedia
 * el que se molesta sólo tiene el botón de baja o el de spam. Perder un suscriptor es caro;
 * una denuncia de spam es peor, porque castiga la entrega de todo el resto.
 */

const URUGUAY_TZ = "America/Montevideo";

export interface DailyMail {
  subject: string;
  html: string;
  text: string;
}

function formatUyu(value: number): string {
  return `$ ${new Intl.NumberFormat("es-UY", { maximumFractionDigits: 0 }).format(Math.round(value))}`;
}

function formatDate(date: Date): string {
  return new Intl.DateTimeFormat("es-UY", {
    timeZone: URUGUAY_TZ,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

/** El día cuyas adjudicaciones lleva la edición `dayKey`. */
export function dayBefore(dayKey: string): string {
  return new Date(Date.parse(`${dayKey}T00:00:00Z`) - 864e5).toISOString().slice(0, 10);
}

function anomaliesLine(count: number): string {
  if (!count) return "Ninguna señal de precio nueva en las últimas 24 horas.";
  const found = count === 1 ? "1 señal de precio nueva" : `${count} señales de precio nuevas`;
  return `${found} en las últimas 24 horas. Una alerta estadística no prueba irregularidad.`;
}

/** RFC 8058: un clic, sin confirmación, o el proveedor de correo lo penaliza. */
export function dailyListUnsubscribeHeaders(appBaseUrl: string, unsubscribeToken: string): Record<string, string> {
  const base = appBaseUrl.replace(/\/+$/, "");
  const oneClickUrl = `${base}/api/newsletter/unsubscribe?token=${encodeURIComponent(unsubscribeToken)}`;
  return {
    "List-Unsubscribe": `<${oneClickUrl}>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  };
}

export function renderDailyMail(
  issue: Pick<INewsletterDailyIssue, "title" | "excerpt" | "slug" | "dayKey" | "periodStart" | "notes" | "topExpenses" | "newAnomalies" | "eligibleExpenseCount" | "totalAmountUyu">,
  options: { appBaseUrl: string; unsubscribeToken: string },
): DailyMail {
  const base = options.appBaseUrl.replace(/\/+$/, "");
  const issueUrl = `${base}/blog/${encodeURIComponent(issue.slug)}`;
  const unsubscribeUrl = `${base}/newsletter/unsubscribe?token=${encodeURIComponent(options.unsubscribeToken)}`;
  const weeklyOnlyUrl = `${base}/newsletter/unsubscribe?token=${encodeURIComponent(options.unsubscribeToken)}&frequency=weekly`;
  const day = formatDate(issue.periodStart);

  const notesHtml = emailEntries(issue.notes.map((note) => {
    const noteUrl = `${base}/investigaciones/diario/${encodeURIComponent(note.slug)}`;
    return {
      title: note.title,
      url: noteUrl,
      lines: [escapeHtml(note.dek), emailParagraph(escapeHtml(note.measured), "small"), emailButton("Leer la nota completa", noteUrl)],
    };
  }));

  const expensesHtml = emailEntries(issue.topExpenses.slice(0, 5).map(expense => ({
    rank: expense.rank,
    title: expense.title,
    url: expense.releaseId ? `${base}/contracts/${encodeURIComponent(expense.releaseId)}` : undefined,
    sub: `${expense.buyerName ?? "Organismo no informado"} · ${expense.supplierNames.join(", ") || "Proveedor no informado"}`,
    lines: [emailMoney(formatUyu(expense.amountUyu))],
  })));

  const html = emailPage({
    title: issue.title,
    dek: issue.excerpt,
    meta: `Boletín diario · ${day}`,
    body: [
      notesHtml,
      expensesHtml && emailHeading("Lo más grande que se adjudicó ayer") + expensesHtml,
      emailParagraph(anomaliesLine(issue.newAnomalies), "small"),
      emailParagraph(emailLink("Ver la edición completa en el sitio", issueUrl)),
    ].join(""),
    foot: `Recibís este correo porque te suscribiste al newsletter de Con la tuya, contribuyente.<br>¿Demasiado seguido? ${emailLink("Pasate al resumen semanal", weeklyOnlyUrl)} · ${emailLink("Cancelar suscripción", unsubscribeUrl)}`,
    appBaseUrl: base,
  });

  const notesText = issue.notes
    .map(note => `${note.title}\n${note.dek}\n${note.measured}\n${base}/investigaciones/diario/${note.slug}`)
    .join("\n\n");
  const expensesText = issue.topExpenses.slice(0, 5)
    .map(e => `${e.rank}. ${e.title} — ${formatUyu(e.amountUyu)}`)
    .join("\n");

  const text = `${issue.title}\n${day}\n\n${issue.excerpt}\n\n${notesText}`
    + (expensesText ? `\n\nLO MÁS GRANDE QUE SE ADJUDICÓ AYER\n${expensesText}` : "")
    + `\n\n${anomaliesLine(issue.newAnomalies)}`
    + `\n\nEdición completa: ${issueUrl}`
    + `\n¿Demasiado seguido? Pasate al resumen semanal: ${weeklyOnlyUrl}`
    + `\nCancelar suscripción: ${unsubscribeUrl}`;

  return { subject: issue.title, html, text };
}
