import { emailButton, emailLink, emailPage, emailParagraph, escapeHtml } from "../../shared/email/layout";

export interface CampaignInput {
  supplierName: string; rubroLabel: string; rubroCode: string; openCount: number;
  unsubscribeUrl: string; ctaUrl: string; senderIdentity: string; appBaseUrl: string;
}
export function campaignHeaders(unsubscribeUrl: string, unsubscribeMailto: string): Record<string,string> {
  return {
    "List-Unsubscribe": `<${unsubscribeMailto}>, <${unsubscribeUrl}>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  };
}
export function renderCampaignEmail(i: CampaignInput): { subject: string; html: string; text: string } {
  const n = i.openCount;
  const rubro = i.rubroLabel || "tu rubro";
  const subject = n > 0
    ? `${n} ${n === 1 ? "licitación abierta" : "licitaciones abiertas"} en ${rubro} — te avisamos gratis`
    : `Licitaciones del Estado en ${rubro} — te avisamos gratis`;
  const lead = n > 0
    ? `Hoy hay <strong>${n}</strong> ${n === 1 ? "llamado abierto" : "llamados abiertos"} del Estado en <strong>${escapeHtml(rubro)}</strong>.`
    : `El Estado publica llamados en <strong>${escapeHtml(rubro)}</strong> durante todo el año.`;
  const html = emailPage({
    title: n > 0 ? `Licitaciones abiertas en ${rubro}` : `Licitaciones del Estado en ${rubro}`,
    preheader: "Te avisamos gratis cuando se abre una licitación en tu rubro.",
    body: [
      emailParagraph(`Hola ${escapeHtml(i.supplierName)},`),
      emailParagraph(`${lead} Somos <strong>gastos-gub</strong>, un servicio <strong>gratuito</strong> de transparencia del gasto público.`),
      emailParagraph("Te avisamos por email cada vez que se abre una licitación en tu rubro, para que no pierdas ninguna."),
      emailButton(`Activar alertas gratis en ${rubro}`, i.ctaUrl),
      emailParagraph("Es gratis y te podés dar de baja cuando quieras.", "small"),
    ].join(""),
    foot: `${escapeHtml(i.senderIdentity)}.<br>Recibís esto porque tu empresa figura como proveedora del Estado en registros públicos. ${emailLink("Darse de baja", i.unsubscribeUrl)}.`,
    appBaseUrl: i.appBaseUrl,
  });
  const text = [
    `Hola ${i.supplierName},`, "",
    n > 0 ? `Hoy hay ${n} ${n === 1 ? "llamado abierto" : "llamados abiertos"} del Estado en ${rubro}.`
          : `El Estado publica llamados en ${rubro} durante todo el año.`,
    `Somos gastos-gub, un servicio gratuito de transparencia del gasto público. Te avisamos por email cuando se abre una licitación en tu rubro.`,
    "", `Activar alertas gratis: ${i.ctaUrl}`, "",
    i.senderIdentity + ".",
    `Recibís esto porque tu empresa figura como proveedora del Estado en registros públicos.`,
    `Darse de baja: ${i.unsubscribeUrl}`,
  ].join("\n");
  return { subject, html, text };
}
