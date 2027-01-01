/**
 * Los correos del Monitor de Llamados, de la cuenta y los avisos internos.
 *
 * El diseño vive en shared/email/layout.ts. Acá va sólo el contenido.
 * El presupuesto va en el correo: es el dato que más decide si conviene ofertar.
 * Todo correo de avisos lleva su baja en el pie. Quien envía agrega los encabezados List-Unsubscribe.
 */

import {
  emailActions, emailButton, emailEntries, emailLink, emailMoney, emailMuted, emailPage, emailParagraph, emailQuote, escapeHtml,
} from "../../shared/email/layout";
import type { EmailEntry, EmailLocale } from "../../shared/email/layout";
import type { AgreementNotice } from "../../shared/framework-agreements";
import type { IFrameworkAgreement } from "../../shared/models/framework_agreement";

export type Locale = EmailLocale;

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

interface NoticePage {
  locale: Locale;
  title: string;
  dek: string;
  preheader?: string | undefined;
  body: string;
  appBaseUrl: string;
  unsubscribeUrl: string;
}

/** Un correo de avisos: su pie dice por qué llegó y cómo darse de baja. */
function noticePage({ unsubscribeUrl, ...page }: NoticePage): string {
  const en = page.locale === "en";
  const why = en ? "You receive this because you have active alerts." : "Recibís esto porque tenés alertas activas.";
  return emailPage({ ...page, foot: `${why} ${emailLink(en ? "Unsubscribe" : "Darte de baja", unsubscribeUrl)}.` });
}

function countdown(days: number | null | undefined, locale: Locale): string | null {
  if (days == null) return null;
  if (locale === "en") return days === 0 ? "closes today" : days === 1 ? "closes tomorrow" : `closes in ${days} days`;
  return days === 0 ? "cierra hoy" : days === 1 ? "cierra mañana" : `cierra en ${days} días`;
}

function callEntry(call: EmailCall, locale: Locale): EmailEntry {
  const en = locale === "en";
  const cd = countdown(call.closesInDays, locale);
  const rubros = (call.rubros ?? []).filter(Boolean);
  return {
    title: call.title,
    url: call.url,
    sub: [call.buyerName, call.procurementMethodDetails].filter(Boolean).join(" · "),
    lines: [
      ...(call.changes ?? []).map(change => `<strong>${escapeHtml(change)}</strong>`),
      ...(call.budget ? [`${en ? "Budget" : "Presupuesto"}: ${emailMoney(call.budget)}`] : []),
      `${en ? "Closes" : "Cierra"}: <strong>${escapeHtml(fmtDate(call.endDate, locale))}</strong>${cd ? ` ${emailMuted(`(${cd})`)}` : ""}`,
      ...(rubros.length ? [emailMuted(rubros.join(" · "))] : []),
    ],
  };
}

/** Gmail corta un correo a los 102 KB, y el corte se lleva el pie con la baja. */
const MAX_LISTED_CALLS = 50;

/** Un correo sobre un solo llamado lleva además su botón. */
function callList(calls: EmailCall[], locale: Locale, appBaseUrl: string): string {
  const en = locale === "en";
  const list = emailEntries(calls.slice(0, MAX_LISTED_CALLS).map(c => callEntry(c, locale)));
  if (calls.length === 1) return list + emailButton(en ? "See the tender" : "Ver el llamado", calls[0]!.url);
  const more = calls.length - MAX_LISTED_CALLS;
  if (more <= 0) return list;
  const label = en ? `See ${more} more in your notifications` : `Ver ${more} más en tus notificaciones`;
  return list + emailButton(label, `${appBaseUrl}${en ? "/en" : ""}/app/notificaciones`);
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

  const html = noticePage({
    locale, title: subject, dek: intro, preheader: params.calls.map(c => c.title).join(" · ").slice(0, 140),
    body: callList(params.calls, locale, params.appBaseUrl), appBaseUrl: params.appBaseUrl, unsubscribeUrl: params.unsubscribeUrl,
  });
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
  // El asunto lleva el nombre del llamado. El título no: el nombre ya encabeza la lista.
  const title = locale === "en"
    ? n === 1 ? "A tender you saved has changed" : subject
    : n === 1 ? "Cambió un llamado que guardaste" : subject;
  const html = noticePage({
    locale, title, dek: intro, preheader: params.calls[0]?.changes?.join(" "),
    body: callList(params.calls, locale, params.appBaseUrl), appBaseUrl: params.appBaseUrl, unsubscribeUrl: params.unsubscribeUrl,
  });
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
  const html = noticePage({
    locale, title: subject, dek: intro, preheader: params.call.title,
    body: callList([params.call], locale, params.appBaseUrl), appBaseUrl: params.appBaseUrl, unsubscribeUrl: params.unsubscribeUrl,
  });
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
  return {
    subject,
    html: noticePage({
      locale, title: subject, dek: intro, preheader: rows[0]?.title,
      body: emailEntries(rows.map(r => ({ title: r.title, sub: r.ref, lines: [escapeHtml(r.line)] }))) + emailButton(link, url),
      appBaseUrl: params.appBaseUrl, unsubscribeUrl: params.unsubscribeUrl,
    }),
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
  const html = noticePage({
    locale, title: subject, dek: intro, preheader: params.call.title,
    body: callList([params.call], locale, params.appBaseUrl), appBaseUrl: params.appBaseUrl, unsubscribeUrl: params.unsubscribeUrl,
  });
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
  const html = emailPage({
    locale: en ? "en" : "es",
    title: en ? "Confirm your email" : "Confirmá tu correo",
    preheader: intro,
    body: emailParagraph(escapeHtml(intro)) + emailButton(action, params.verifyUrl),
    foot: escapeHtml(foot),
    appBaseUrl: params.appBaseUrl,
  });
  return { subject, html, text: `${intro}\n\n${params.verifyUrl}\n\n${foot}` };
}

export interface AccountLinkEmailParams {
  url: string;
  appBaseUrl: string;
  locale?: Locale;
}

interface AccountLinkCopy { subject: string; intro: string; action: string; foot: string }

function accountLinkEmail(copy: AccountLinkCopy, p: AccountLinkEmailParams): RenderedEmail {
  return {
    subject: copy.subject,
    html: emailPage({
      locale: p.locale,
      title: copy.subject,
      preheader: copy.intro,
      body: emailParagraph(escapeHtml(copy.intro)) + emailButton(copy.action, p.url),
      foot: escapeHtml(copy.foot),
      appBaseUrl: p.appBaseUrl,
    }),
    text: `${copy.intro}\n\n${p.url}\n\n${copy.foot}`,
  };
}

/** El enlace para entrar sin contraseña. */
export function renderSignInEmail(p: AccountLinkEmailParams): RenderedEmail {
  return accountLinkEmail(p.locale === "en"
    ? {
        subject: "Your sign-in link",
        intro: "Open this link on the device where you asked for it. You sign in without a password.",
        action: "Sign in",
        foot: "The link expires and works only once. If you did not ask for it, ignore this message.",
      }
    : {
        subject: "Tu enlace para entrar",
        intro: "Abrí este enlace en el dispositivo donde lo pediste. Entrás sin contraseña.",
        action: "Entrar",
        foot: "El enlace vence y sirve una sola vez. Si no lo pediste, ignorá este mensaje.",
      }, p);
}

/** El enlace para elegir una contraseña nueva. */
export function renderResetEmail(p: AccountLinkEmailParams): RenderedEmail {
  return accountLinkEmail(p.locale === "en"
    ? {
        subject: "Choose a new password",
        intro: "You asked to change the password of your account. Choose the new one with this link.",
        action: "Choose a password",
        foot: "The link expires and works only once. If you did not ask for it, ignore this message: your password does not change.",
      }
    : {
        subject: "Elegí una contraseña nueva",
        intro: "Pediste cambiar la contraseña de tu cuenta. Elegí la nueva con este enlace.",
        action: "Elegir contraseña",
        foot: "El enlace vence y sirve una sola vez. Si no lo pediste, ignorá este mensaje: tu contraseña no cambia.",
      }, p);
}

export interface PlainEmailParams {
  subject: string;
  lead: string;
  links: { label: string; url: string }[];
  /** Texto que se muestra tal cual, con sus saltos de línea. */
  quote: string;
  /** Una instrucción que va después del texto citado. */
  note?: string | undefined;
  foot: string;
  appBaseUrl?: string | undefined;
}

/** Un aviso interno: una frase, sus enlaces y un texto citado. */
export function renderPlainEmail(p: PlainEmailParams): RenderedEmail {
  const base = p.appBaseUrl ?? "https://conlatuya.checkleaked.cc";
  return {
    subject: p.subject,
    html: emailPage({
      title: p.subject,
      preheader: p.lead,
      body: emailParagraph(escapeHtml(p.lead)) + emailActions(p.links) + emailQuote(p.quote)
        + (p.note ? emailParagraph(escapeHtml(p.note), "small") : ""),
      foot: escapeHtml(p.foot),
      appBaseUrl: base,
    }),
    text: [p.lead, ...p.links.map(l => `${l.label}: ${l.url}`), "---", p.quote, ...(p.note ? [p.note] : [])].join("\n\n"),
  };
}

const WITHDRAW_URL = "https://github.com/eduair94/gastos-gub-uy/actions/workflows/withdraw-tracking.yml";

/** Se publicó un seguimiento sin que nadie lo mire: el dueño lo lee y puede retirarlo. */
export function renderTrackingEmail(t: { title: string; summary: string; slug: string; officialUrl: string | null }, appBaseUrl: string): RenderedEmail {
  return renderPlainEmail({
    subject: `Seguimiento nuevo: ${t.title}`,
    lead: "Se abrió un seguimiento automático. Este es el resumen que publica el sitio.",
    links: [
      { label: "Ver el seguimiento", url: `${appBaseUrl}/seguimientos/${t.slug}` },
      ...(t.officialUrl ? [{ label: "Documento oficial", url: t.officialUrl }] : []),
      { label: "Retirarlo", url: WITHDRAW_URL },
    ],
    quote: t.summary,
    note: `Para retirarlo: GitHub, Actions, «Retirar un seguimiento», Run workflow, y escribí ${t.slug}.`,
    foot: "Aviso interno de los seguimientos automáticos.",
    appBaseUrl,
  });
}
