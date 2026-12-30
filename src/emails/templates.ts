/**
 * Email templates for the Monitor de Llamados. Plain, DESIGN.md-toned HTML with
 * inline styles (email clients ignore <style>).
 *
 * The budget figure is now included: it is the single strongest "should I bid?"
 * signal, so an alert that omits it forces the reader to click through just to
 * triage. It is rendered as plain bold ink (not gold) — email clients strip the
 * design system, and gold-on-white reads as spam decoration rather than money.
 *
 * Every email includes a one-click unsubscribe (footer link + the caller adds the
 * List-Unsubscribe headers).
 */

import type { AgreementNotice } from "../../shared/framework-agreements";
import type { IFrameworkAgreement } from "../../shared/models/framework_agreement";

export type Locale = "es" | "en";

export interface EmailCall {
  compraId: string;
  title: string;
  buyerName?: string | undefined;
  procurementMethodDetails?: string | undefined;
  endDate?: Date | undefined;
  url: string;
  // Enriched decide-to-bid fields (from the shared AlertCard).
  closesInDays?: number | null | undefined;
  budget?: string | null | undefined;
  rubros?: string[] | undefined;
  matchedOn?: { categories?: string[] | undefined; keywords?: string[] | undefined } | undefined;
  /** Qué cambió, en frases, si el correo es por un cambio. */
  changes?: string[] | undefined;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

const INK = "#0f2233";
const CELESTE = "#3c6d9c";
const MUTED = "#64757f";
const PAPER = "#eef1f2";
const RULE = "#dfe4e7";

function esc(s: string | undefined): string {
  if (!s) return "";
  return s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

function fmtDate(d: Date | undefined, locale: Locale): string {
  if (!d) return locale === "en" ? "no deadline published" : "sin fecha de cierre publicada";
  return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "es-UY", {
    day: "2-digit",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    // La fuente escribe la hora local con sufijo `Z`. Con la zona del servidor, un cierre a las
    // 10:00 salía en el correo como 05:00. Ver shared/utils/deadline.ts.
    timeZone: "UTC",
  }).format(d);
}

function layout(innerHtml: string, opts: { unsubscribeUrl: string; appBaseUrl: string; locale: Locale }): string {
  return page(innerHtml, opts.appBaseUrl, opts.locale === "en"
    ? `You receive this because you have active alerts. <a href="${esc(opts.unsubscribeUrl)}" style="color:${MUTED}">Unsubscribe</a>.`
    : `Recibís esto porque tenés alertas activas. <a href="${esc(opts.unsubscribeUrl)}" style="color:${MUTED}">Darte de baja</a>.`);
}

function page(innerHtml: string, appBaseUrl: string, foot: string): string {
  return `<!doctype html><html><body style="margin:0;background:${PAPER};padding:24px 0;font-family:'Public Sans',Arial,sans-serif;color:${INK}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#fff;border:1px solid ${RULE};border-radius:12px;overflow:hidden">
<tr><td style="padding:20px 28px;border-bottom:1px solid ${RULE}">
<span style="font-weight:800;font-size:16px;letter-spacing:-0.02em">Con la tuya, contribuyente</span>
</td></tr>
<tr><td style="padding:24px 28px">${innerHtml}</td></tr>
<tr><td style="padding:18px 28px;border-top:1px solid ${RULE};font-size:12px;color:${MUTED};line-height:1.5">
<a href="${esc(appBaseUrl)}" style="color:${CELESTE};text-decoration:none">${esc(appBaseUrl.replace(/^https?:\/\//, ""))}</a><br>${foot}
</td></tr>
</table></td></tr></table></body></html>`;
}

function countdown(days: number | null | undefined, locale: Locale): string | null {
  if (days == null) return null;
  if (locale === "en") return days === 0 ? "closes today" : days === 1 ? "closes tomorrow" : `closes in ${days} days`;
  return days === 0 ? "cierra hoy" : days === 1 ? "cierra mañana" : `cierra en ${days} días`;
}

function callBlock(call: EmailCall, locale: Locale): string {
  const meta: string[] = [];
  if (call.buyerName) meta.push(esc(call.buyerName));
  if (call.procurementMethodDetails) meta.push(esc(call.procurementMethodDetails));
  const deadlineLabel = locale === "en" ? "Closes" : "Cierra";
  const budgetLabel = locale === "en" ? "Budget" : "Presupuesto";
  const cd = countdown(call.closesInDays, locale);
  const rubros = (call.rubros ?? []).filter(Boolean);
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 14px">
<tr><td style="padding:14px 16px;border:1px solid ${RULE};border-radius:10px">
<a href="${esc(call.url)}" style="color:${INK};text-decoration:none;font-weight:700;font-size:15px;line-height:1.35">${esc(call.title)}</a>
${meta.length ? `<div style="color:${MUTED};font-size:13px;margin-top:4px">${meta.join(" · ")}</div>` : ""}
${(call.changes ?? []).map(change => `<div style="font-size:14px;font-weight:700;margin-top:8px">${esc(change)}</div>`).join("")}
${call.budget ? `<div style="font-size:13px;margin-top:6px"><strong>${budgetLabel}:</strong> ${esc(call.budget)}</div>` : ""}
<div style="font-size:13px;margin-top:6px"><strong>${deadlineLabel}:</strong> ${esc(fmtDate(call.endDate, locale))}${cd ? ` <span style="color:${MUTED}">(${esc(cd)})</span>` : ""}</div>
${rubros.length ? `<div style="color:${MUTED};font-size:12px;margin-top:6px">${esc(rubros.join(" · "))}</div>` : ""}
</td></tr></table>`;
}

function callText(call: EmailCall, locale: Locale): string {
  const deadlineLabel = locale === "en" ? "Closes" : "Cierra";
  const budgetLabel = locale === "en" ? "Budget" : "Presupuesto";
  const lines = [`• ${call.title}`];
  if (call.buyerName) lines.push(`  ${call.buyerName}`);
  for (const change of call.changes ?? []) lines.push(`  ${change}`);
  if (call.budget) lines.push(`  ${budgetLabel}: ${call.budget}`);
  const cd = countdown(call.closesInDays, locale);
  lines.push(`  ${deadlineLabel}: ${fmtDate(call.endDate, locale)}${cd ? ` (${cd})` : ""}`);
  lines.push(`  ${call.url}`);
  return lines.join("\n");
}

export interface AlertParams {
  calls: EmailCall[];
  appBaseUrl: string;
  unsubscribeUrl: string;
  locale?: Locale;
  digest?: boolean;
}

export function renderAlertEmail(params: AlertParams): RenderedEmail {
  const locale = params.locale ?? "es";
  const n = params.calls.length;
  const subject = locale === "en"
    ? `${n} new tender${n === 1 ? "" : "s"} matching your alerts`
    : `${n} ${n === 1 ? "nuevo llamado" : "nuevos llamados"} para tu rubro`;

  const intro = locale === "en"
    ? `We found ${n} new open call${n === 1 ? "" : "s"} matching your alerts.`
    : `Encontramos ${n} ${n === 1 ? "llamado nuevo" : "llamados nuevos"} que coinciden con tus alertas.`;

  const inner = `<p style="margin:0 0 18px;font-size:14px;line-height:1.5">${intro}</p>${params.calls.map(c => callBlock(c, locale)).join("")}`;
  const html = layout(inner, { unsubscribeUrl: params.unsubscribeUrl, appBaseUrl: params.appBaseUrl, locale });
  const text = `${intro}\n\n${params.calls.map(c => callText(c, locale)).join("\n\n")}\n\n${params.unsubscribeUrl}`;
  return { subject, html, text };
}

/** Cambios en llamados que la persona guardó. */
export function renderChangeEmail(params: AlertParams): RenderedEmail {
  const locale = params.locale ?? "es";
  const n = params.calls.length;
  const first = params.calls[0]?.title ?? "";
  const subject = locale === "en"
    ? n === 1 ? `Update on a tender you saved: ${first}` : `Updates on ${n} tenders you saved`
    : n === 1 ? `Cambió un llamado que guardaste: ${first}` : `Cambiaron ${n} llamados que guardaste`;
  const intro = locale === "en"
    ? "You receive this notice because you saved the tender on the site."
    : "Recibís este aviso porque guardaste el llamado en el sitio.";
  const inner = `<p style="margin:0 0 18px;font-size:14px;line-height:1.5">${intro}</p>${params.calls.map(c => callBlock(c, locale)).join("")}`;
  const html = layout(inner, { unsubscribeUrl: params.unsubscribeUrl, appBaseUrl: params.appBaseUrl, locale });
  const text = `${intro}\n\n${params.calls.map(c => callText(c, locale)).join("\n\n")}\n\n${params.unsubscribeUrl}`;
  return { subject, html, text };
}

export interface ReminderParams {
  call: EmailCall;
  /** Días de calendario que faltan; 0 es hoy. */
  daysLeft: number;
  appBaseUrl: string;
  unsubscribeUrl: string;
  locale?: Locale;
}

export function renderReminderEmail(params: ReminderParams): RenderedEmail {
  const locale = params.locale ?? "es";
  const subject = locale === "en"
    ? `Reminder: a saved tender ${countdown(params.daysLeft, locale)}`
    : `Recordatorio: un llamado guardado ${countdown(params.daysLeft, locale)}`;
  const intro = locale === "en"
    ? `A call you saved is about to close.`
    : `Un llamado que guardaste está por cerrar.`;
  const inner = `<p style="margin:0 0 18px;font-size:14px;line-height:1.5">${intro}</p>${callBlock(params.call, locale)}`;
  const html = layout(inner, { unsubscribeUrl: params.unsubscribeUrl, appBaseUrl: params.appBaseUrl, locale });
  const text = `${intro}\n\n${callText(params.call, locale)}\n\n${params.unsubscribeUrl}`;
  return { subject, html, text };
}

export interface AgreementEmailParams {
  items: { agreement: IFrameworkAgreement; notice: AgreementNotice }[];
  appBaseUrl: string;
  unsubscribeUrl: string;
  locale?: Locale;
}

/** Un convenio marco que la persona sigue está por vencer, o cambió su vigencia. */
export function renderAgreementEmail(params: AgreementEmailParams): RenderedEmail {
  const locale = params.locale ?? "es";
  const en = locale === "en";
  const url = `${params.appBaseUrl}${en ? "/en" : ""}/convenios-marco`;
  const date = (d: Date) => new Intl.DateTimeFormat(en ? "en-GB" : "es-UY", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(d);
  const line = (n: AgreementNotice): string => {
    if (n.kind === "moved") return en ? `New expiry date: ${date(n.to)}. It was ${date(n.from)}.` : `Nueva fecha de vigencia: ${date(n.to)}. Antes era ${date(n.from)}.`;
    if (n.daysLeft === 0) return en ? "It expires today." : "Vence hoy.";
    const days = en ? `${n.daysLeft} day${n.daysLeft === 1 ? "" : "s"}` : `${n.daysLeft} día${n.daysLeft === 1 ? "" : "s"}`;
    return en ? `It expires on ${date(n.to)}, in ${days}.` : `Vence el ${date(n.to)}, en ${days}.`;
  };
  const rows = params.items.map(({ agreement, notice }) => ({
    title: agreement.object,
    ref: `${en ? "Framework agreement" : "Convenio marco"} ${agreement.number} · ${agreement.buyer}`,
    line: line(notice),
  }));
  const subject = en ? "News on the framework agreements you follow" : "Novedades de los convenios marco que seguís";
  const intro = en ? "You asked for a notice on these agreements." : "Pediste aviso de estos convenios.";
  const link = en ? "See every agreement in force" : "Ver todos los convenios vigentes";
  const inner = `<p style="margin:0 0 18px;font-size:14px;line-height:1.5">${intro}</p>`
    + rows.map((r) => `<div style="padding:14px 0;border-top:1px solid ${RULE}">
<div style="font-weight:700;font-size:15px;line-height:1.35">${esc(r.title)}</div>
<div style="font-size:12px;color:${MUTED};margin:4px 0 8px">${esc(r.ref)}</div>
<div style="font-size:14px;line-height:1.5">${esc(r.line)}</div></div>`).join("")
    + `<p style="margin:18px 0 0;font-size:14px"><a href="${esc(url)}" style="color:${CELESTE};font-weight:600">${link}</a></p>`;
  return {
    subject,
    html: layout(inner, { unsubscribeUrl: params.unsubscribeUrl, appBaseUrl: params.appBaseUrl, locale }),
    text: `${intro}\n\n${rows.map((r) => `${r.title}\n${r.ref}\n${r.line}`).join("\n\n")}\n\n${url}\n\n${params.unsubscribeUrl}`,
  };
}

export interface AwardParams {
  call: EmailCall;
  appBaseUrl: string;
  unsubscribeUrl: string;
  locale?: Locale;
}

export function renderAwardEmail(params: AwardParams): RenderedEmail {
  const locale = params.locale ?? "es";
  const subject = locale === "en"
    ? `A tender you followed was awarded`
    : `Se adjudicó un llamado que seguías`;
  const intro = locale === "en"
    ? `A call you were following has been awarded.`
    : `Un llamado que seguías fue adjudicado.`;
  const inner = `<p style="margin:0 0 18px;font-size:14px;line-height:1.5">${intro}</p>${callBlock(params.call, locale)}`;
  const html = layout(inner, { unsubscribeUrl: params.unsubscribeUrl, appBaseUrl: params.appBaseUrl, locale });
  const text = `${intro}\n\n${callText(params.call, locale)}\n\n${params.unsubscribeUrl}`;
  return { subject, html, text };
}

export interface VerifyEmailParams {
  verifyUrl: string;
  appBaseUrl: string;
  locale?: Locale;
}

/** El enlace que confirma el correo de una cuenta nueva. */
export function renderVerifyEmail(params: VerifyEmailParams): RenderedEmail {
  const en = params.locale === "en";
  const subject = en ? "Confirm your email to receive your alerts" : "Confirmá tu correo para recibir tus avisos";
  const intro = en
    ? "You created an account. Confirm this address and the alerts you set up will start arriving."
    : "Creaste una cuenta. Confirmá esta dirección y empiezan a llegar los avisos que configures.";
  const action = en ? "Confirm my email" : "Confirmar mi correo";
  const foot = en
    ? "The link works for 3 days. If you did not create an account, ignore this message."
    : "El enlace sirve por 3 días. Si no creaste una cuenta, ignorá este mensaje.";
  const inner = `<p style="margin:0 0 18px;font-size:14px;line-height:1.5">${intro}</p>
<p style="margin:0"><a href="${esc(params.verifyUrl)}" style="display:inline-block;padding:12px 20px;border-radius:8px;background:${CELESTE};color:#fff;font-weight:700;font-size:15px;text-decoration:none">${action}</a></p>`;
  return { subject, html: page(inner, params.appBaseUrl, foot), text: `${intro}\n\n${params.verifyUrl}\n\n${foot}` };
}

export interface PlainEmailParams {
  subject: string;
  lead: string;
  links: { label: string; url: string }[];
  /** Texto que se muestra tal cual, con sus saltos de línea. */
  quote: string;
  foot: string;
  appBaseUrl?: string | undefined;
}

/** Un aviso interno: una frase, sus enlaces y un texto citado. */
export function renderPlainEmail(p: PlainEmailParams): RenderedEmail {
  const base = p.appBaseUrl ?? "https://conlatuya.checkleaked.cc";
  const links = p.links.map(l => `<a href="${esc(l.url)}" style="display:inline-block;margin:0 10px 10px 0;padding:9px 14px;border:1px solid ${CELESTE};border-radius:8px;color:${CELESTE};text-decoration:none;font-weight:600;font-size:14px">${esc(l.label)}</a>`).join("");
  return {
    subject: p.subject,
    html: page(`<p style="margin:0 0 16px;font-size:15px;line-height:1.5">${esc(p.lead)}</p>${links}
<div style="margin-top:12px;padding:14px 16px;border:1px solid ${RULE};border-radius:10px;white-space:pre-wrap;font-size:13px;line-height:1.5">${esc(p.quote)}</div>`, base, esc(p.foot)),
    text: [p.lead, ...p.links.map(l => `${l.label}: ${l.url}`), "---", p.quote].join("\n\n"),
  };
}
