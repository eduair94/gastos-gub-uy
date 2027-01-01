/** Un ejemplo de cada correo que manda el sitio. Lo usan la prueba de la plantilla y la vista previa. */
import { feedbackEmail } from "../../../shared/feedback/site-feedback";
import { renderDailyMail } from "../../../shared/newsletter/daily";
import { renderNewsletterMail } from "../../../shared/newsletter/weekly";
import { renderCampaignEmail } from "../../../src/emails/campaign-templates";
import {
  renderAgreementEmail, renderAlertEmail, renderAwardEmail, renderChangeEmail, renderPlainEmail, renderReminderEmail, renderResetEmail, renderSignInEmail,
  renderTrackingEmail, renderVerifyEmail,
} from "../../../src/emails/templates";
import type { EmailCall, RenderedEmail } from "../../../src/emails/templates";

const appBaseUrl = "https://conlatuya.checkleaked.cc";
const unsubscribeUrl = `${appBaseUrl}/unsubscribe?token=ejemplo`;
const LONG_WORD = "REF-2026-ADQUISICIONDEEQUIPAMIENTOINFORMATICOPARACENTROSEDUCATIVOSDELINTERIOR";

const calls: EmailCall[] = [
  {
    compraId: "1", title: "Suministro de tóner y cartuchos para impresoras", url: `${appBaseUrl}/llamados/1`,
    buyerName: "Ministerio de Salud Pública", procurementMethodDetails: "Licitación Abreviada",
    endDate: new Date("2027-01-15T10:00:00Z"), closesInDays: 14, budget: "$ 1.250.000", rubros: ["Tóner", "Cartuchos de tinta"],
  },
  { compraId: "2", title: `Equipos ${LONG_WORD} <b>&`, url: `${appBaseUrl}/llamados/2`, buyerName: "Administración Nacional de Educación Pública" },
];
const expenses = [
  { rank: 1, releaseId: "adjudicacion-1", ocid: "ocds-1", title: "Construcción de un liceo en Canelones", buyerName: "ANEP", supplierNames: ["Empresa Constructora S.A."], amountUyu: 182_450_000 },
  { rank: 2, ocid: "ocds-2", title: "Servicio de limpieza de hospitales", supplierNames: [], amountUyu: 45_900_000 },
];
const week = { slug: "resumen-semanal-2026-12-21", periodStart: new Date("2026-12-21T03:00:00Z"), periodEnd: new Date("2026-12-28T03:00:00Z") };

export const EMAIL_SAMPLES: Record<string, RenderedEmail> = {
  "alerta": renderAlertEmail({ calls, appBaseUrl, unsubscribeUrl }),
  "alerta-en": renderAlertEmail({ calls: calls.slice(0, 1), appBaseUrl, unsubscribeUrl, locale: "en" }),
  "cambio": renderChangeEmail({ calls: [{ ...calls[0]!, changes: ["El cierre pasó del 10 al 15 de enero."] }], appBaseUrl, unsubscribeUrl }),
  "recordatorio": renderReminderEmail({ call: calls[0]!, daysLeft: 1, appBaseUrl, unsubscribeUrl }),
  "adjudicado": renderAwardEmail({ call: calls[0]!, appBaseUrl, unsubscribeUrl }),
  "convenio": renderAgreementEmail({
    items: [{
      agreement: { object: "Arrendamiento de vehículos", number: "3/2024", buyer: "ARCE" } as never,
      notice: { kind: "expiring", to: new Date("2027-01-31T00:00:00Z"), daysLeft: 30 } as never,
    }],
    appBaseUrl, unsubscribeUrl,
  }),
  "confirmar-correo": renderVerifyEmail({ verifyUrl: `${appBaseUrl}/auth/verify?token=ejemplo`, appBaseUrl }),
  "entrar": renderSignInEmail({ url: `${appBaseUrl}/__/auth/action?mode=signIn&oobCode=ejemplo`, appBaseUrl }),
  "contrasena-nueva": renderResetEmail({ url: `${appBaseUrl}/__/auth/action?mode=resetPassword&oobCode=ejemplo`, appBaseUrl }),
  "pedido-de-informacion": renderPlainEmail({
    subject: "ANEP no respondió: la nota sale el lunes 4 de enero, 10:00",
    lead: "El plazo venció el 30 de diciembre de 2026 y no encontré una respuesta en tu Gmail.",
    links: ["No publicar la nota", "Respondió", "Negó la información", "Lo derivó a otra vía", "Pidió prórroga"].map(label => ({ label, url: `${appBaseUrl}/x` })),
    quote: `Para: compras@ejemplo.gub.uy\nAsunto: Pedido de información\n\n${LONG_WORD}`,
    foot: "Aviso interno de los pedidos automáticos de información.",
  }),
  "seguimiento": renderTrackingEmail({
    title: "Gobierno no aumenta precios de los combustibles en enero de 2027",
    summary: "Presidencia informó: «El Ministerio de Industria, Energía y Minería (MIEM) informó que los precios de venta al público de los combustibles se mantendrán durante enero de 2027.»",
    slug: "combustibles-enero-2027",
    officialUrl: "https://www.gub.uy/presidencia/comunicacion/noticias/ejemplo",
  }, appBaseUrl),
  "campania": renderCampaignEmail({
    supplierName: "ACME S.A.", rubroLabel: "Alcohol rectificado", rubroCode: "28267", openCount: 3,
    unsubscribeUrl, ctaUrl: `${appBaseUrl}/registro?rubro=28267`, senderIdentity: "gastos-gub · Montevideo, UY", appBaseUrl,
  }),
  "boletin-diario": renderDailyMail({
    title: "Una compra de sillas costó el triple que la anterior", excerpt: "El mismo organismo pagó $ 4.100 por unidad en marzo.",
    slug: "diario-2026-12-24", dayKey: "2026-12-24", periodStart: new Date("2026-12-24T03:00:00Z"),
    notes: [{ slug: "sillas", title: "Una compra de sillas costó el triple que la anterior", dek: "El organismo pagó $ 12.300 por unidad.", measured: "Comparamos 14 compras del mismo artículo entre 2024 y 2026." }] as never,
    topExpenses: expenses as never, newAnomalies: 42, eligibleExpenseCount: 2, totalAmountUyu: 228_350_000,
  }, { appBaseUrl, unsubscribeToken: "ejemplo" }),
  "boletin-semanal": renderNewsletterMail({
    ...week, title: "Semana del 21 al 27 de diciembre", excerpt: "ANEP concentró el gasto de la semana.", topExpenses: expenses,
    anomalySummary: { total: 7, highCritical: 2, unexplained: 1 },
    analysis: { headline: "Semana", overview: ["ANEP adjudicó la obra más grande de la semana.", "El resto se repartió entre 40 organismos."], spendingPatterns: [], cautions: [] },
    topicHighlights: [{ slug: "genero", label: "Género", newContracts: 2, newTotalUyu: 900_000, items: [
      { title: "Taller de prevención", buyerName: "Mides", hasAmount: true, amountUyu: 900_000 },
      { title: "Campaña de difusión", hasAmount: false, amountUyu: 0 },
    ] }],
  } as never, { appBaseUrl, unsubscribeToken: "ejemplo", movedBackToWeekly: true }),
  "buzon": feedbackEmail({
    kind: "bug", message: "<img src=x> El buscador no anda.\nProbé dos veces.", email: "persona@example.com", path: "/contracts", locale: "es",
    tech: { viewport: "390x844", screen: "390x844", language: "es-UY", theme: "dark" },
  } as never, { ticketId: "BUG-ABCDE", siteUrl: appBaseUrl, at: new Date("2026-12-20T12:00:00Z"), appVersion: "abc1234", userAgent: "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36" }),
};
