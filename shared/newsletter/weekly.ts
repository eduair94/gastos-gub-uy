import {
  emailButton, emailEntries, emailHeading, emailLink, emailMoney, emailMuted, emailPage, emailPanel, emailParagraph, escapeHtml,
} from "../email/layout";
import { noticeFor } from "./notices";
import type { INewsletterAiAnalysis, INewsletterIssue } from "../types/newsletter";

const URUGUAY_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface NewsletterWeek {
  start: Date;
  end: Date;
  key: string;
  slug: string;
}

function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Last completed Monday–Sunday in America/Montevideo. Uruguay has remained at
 * UTC-03:00 since 2015; the explicit shift keeps this deterministic even when
 * the cron process itself runs in UTC.
 */
export function previousUruguayWeek(reference = new Date()): NewsletterWeek {
  const local = new Date(reference.getTime() - URUGUAY_OFFSET_MS);
  const mondayIndex = (local.getUTCDay() + 6) % 7;
  const thisMondayLocalMs = Date.UTC(
    local.getUTCFullYear(),
    local.getUTCMonth(),
    local.getUTCDate() - mondayIndex,
  );
  const start = new Date(thisMondayLocalMs - (7 * DAY_MS) + URUGUAY_OFFSET_MS);
  const end = new Date(thisMondayLocalMs + URUGUAY_OFFSET_MS);
  const key = isoDay(new Date(start.getTime() - URUGUAY_OFFSET_MS));
  return { start, end, key, slug: `resumen-semanal-${key}` };
}

function cleanText(value: unknown, maxLength: number): string {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, maxLength);
}

function cleanList(value: unknown, maxItems: number, maxLength: number): string[] {
  if (!Array.isArray(value)) return [];
  return value.map(item => cleanText(item, maxLength)).filter(Boolean).slice(0, maxItems);
}

/** Runtime validation after Gemini's response-schema validation. */
export function normalizeNewsletterAnalysis(value: unknown): INewsletterAiAnalysis {
  const input = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const analysis: INewsletterAiAnalysis = {
    headline: cleanText(input.headline, 140),
    overview: cleanList(input.overview, 4, 900),
    spendingPatterns: cleanList(input.spendingPatterns, 6, 500),
    cautions: cleanList(input.cautions, 5, 500),
  };
  if (!analysis.headline || analysis.overview.length < 2 || analysis.spendingPatterns.length < 1) {
    throw new Error("Gemini returned an incomplete newsletter analysis");
  }
  return analysis;
}

function formatUyu(value: number): string {
  return `$ ${new Intl.NumberFormat("es-UY", { maximumFractionDigits: 0 }).format(Math.round(value))}`;
}

function formatDate(date: Date): string {
  return new Intl.DateTimeFormat("es-UY", {
    timeZone: "America/Montevideo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

export interface NewsletterMail {
  subject: string;
  html: string;
  text: string;
}

/** RFC 8058 one-click headers for the newsletter-only unsubscribe endpoint. */
export function newsletterListUnsubscribeHeaders(
  appBaseUrl: string,
  unsubscribeToken: string,
): Record<string, string> {
  const base = appBaseUrl.replace(/\/+$/, "");
  const oneClickUrl = `${base}/api/newsletter/unsubscribe?token=${encodeURIComponent(unsubscribeToken)}`;
  return {
    "List-Unsubscribe": `<${oneClickUrl}>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  };
}

export function renderNewsletterMail(
  issue: Pick<INewsletterIssue,
    "title" | "excerpt" | "slug" | "periodStart" | "periodEnd" | "topExpenses"
    | "anomalySummary" | "analysis"> & Partial<Pick<INewsletterIssue, "topicHighlights">>,
  options: { appBaseUrl: string; unsubscribeToken: string; movedBackToWeekly?: boolean | undefined },
): NewsletterMail {
  const base = options.appBaseUrl.replace(/\/+$/, "");
  const issueUrl = `${base}/blog/${encodeURIComponent(issue.slug)}`;
  const unsubscribeUrl = `${base}/newsletter/unsubscribe?token=${encodeURIComponent(options.unsubscribeToken)}`;
  const period = `${formatDate(issue.periodStart)}–${formatDate(new Date(issue.periodEnd.getTime() - 1))}`;
  const expensesHtml = emailEntries(issue.topExpenses.slice(0, 5).map(expense => ({
    rank: expense.rank,
    title: expense.title,
    url: `${issueUrl}#gasto-${expense.rank}`,
    sub: `${expense.buyerName ?? "Organismo no informado"} · ${expense.supplierNames.join(", ") || "Proveedor no informado"}`,
    lines: [emailMoney(formatUyu(expense.amountUyu))],
  })));
  const paragraphs = (texts: string[]) => texts.map(text => emailParagraph(escapeHtml(text))).join("");

  // Spending topics: only rendered when the week actually moved one. An empty block
  // that says "0 new contracts" every week trains the reader to skip the section.
  const topics = issue.topicHighlights ?? [];
  const topicsHtml = topics.length
    ? emailHeading("Temas de gasto") + topics.map(topic =>
      emailParagraph(`<strong>${escapeHtml(topic.label)}</strong>: ${topic.newContracts} ${topic.newContracts === 1 ? "contrato visible" : "contratos visibles"} por primera vez esta semana${topic.newTotalUyu > 0 ? `, ${emailMoney(formatUyu(topic.newTotalUyu))} con monto cargado` : ""}.`)
      + emailEntries(topic.items.map(item => ({
        title: item.title,
        sub: item.buyerName ?? "Organismo no informado",
        lines: [item.hasAmount ? emailMoney(formatUyu(item.amountUyu)) : emailMuted("Sin monto en el feed")],
      })))
      + emailParagraph(emailLink("Ver el tema completo", `${base}/analytics/${encodeURIComponent(topic.slug)}`))).join("")
    : "";

  const notice = noticeFor(issue.slug);
  const noticeParagraphs = [
    ...(notice?.paragraphs ?? []),
    ...(notice && options.movedBackToWeekly
      ? ["Además, aceptaste un resumen semanal y te enviábamos un correo por día. Desde ahora recibís sólo éste. El boletín diario se activa en tu cuenta."]
      : []),
  ];
  const noticeHtml = notice
    ? emailPanel(
      `<strong style="display:block;margin:0 0 10px;font-size:17px;line-height:1.35">${escapeHtml(notice.title)}</strong>`
      + paragraphs(noticeParagraphs) + emailLink(notice.linkLabel, `${base}${notice.path}`),
    )
    : "";
  const noticeText = notice
    ? `${notice.title.toUpperCase()}\n${noticeParagraphs.join("\n\n")}\n${notice.linkLabel}: ${base}${notice.path}\n\n`
    : "";

  const { total, highCritical, unexplained } = issue.anomalySummary;
  const html = emailPage({
    title: issue.title,
    dek: issue.excerpt,
    meta: `Expediente semanal · ${period}`,
    body: [
      noticeHtml,
      paragraphs(issue.analysis.overview),
      emailHeading("Las adjudicaciones más grandes"),
      expensesHtml,
      topicsHtml,
      emailHeading("Alertas detectadas"),
      emailParagraph(`<strong>${total}</strong> señales nuevas; <strong>${highCritical}</strong> de severidad alta o crítica y <strong>${unexplained}</strong> sin explicación suficiente tras la revisión automática.`),
      emailParagraph("Una alerta estadística no prueba irregularidad. El reporte distingue señales sin explicación, posibles errores de carga y revisiones pendientes.", "small"),
      emailButton("Leer el expediente completo", issueUrl),
    ].join(""),
    foot: `Recibís este correo porque te suscribiste al resumen semanal. ${emailLink("Cancelar suscripción", unsubscribeUrl)}.`,
    appBaseUrl: base,
  });

  const expensesText = issue.topExpenses.slice(0, 5)
    .map(e => `${e.rank}. ${e.title} — ${formatUyu(e.amountUyu)}`)
    .join("\n");
  const topicLines = topics.map(topic =>
    `${topic.label}: ${topic.newContracts} ${topic.newContracts === 1 ? "contrato visible" : "contratos visibles"} por primera vez esta semana`
    + `${topic.newTotalUyu > 0 ? `, ${formatUyu(topic.newTotalUyu)} con monto` : ""}.`,
  );
  const topicsText = topicLines.length ? `\n\nTEMAS DE GASTO\n${topicLines.join("\n")}` : "";
  const text = `${issue.title}\n${period}\n\n${issue.excerpt}\n\n${noticeText}${issue.analysis.overview.join("\n\n")}\n\nLAS ADJUDICACIONES MÁS GRANDES\n${expensesText}\n\nALERTAS DETECTADAS\n${issue.anomalySummary.total} señales nuevas; ${issue.anomalySummary.highCritical} altas o críticas; ${issue.anomalySummary.unexplained} sin explicación suficiente.${topicsText}\n\nUna alerta estadística no prueba irregularidad.\n\nLeer: ${issueUrl}\nCancelar suscripción: ${unsubscribeUrl}`;

  return { subject: issue.title, html, text };
}
