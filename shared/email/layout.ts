/**
 * La plantilla de todos los correos del sitio: cabecera de tinta, cuerpo blanco y pie.
 *
 * Módulo PURO. Lo usan src/emails, shared/newsletter y el buzón del dashboard. Ningún correo arma su propio HTML.
 *
 * ATENCIÓN: el estilo que importa va inline. Varios lectores de correo borran `<style>`. Por eso el ancho es
 * fluido sin media queries, y las hojas de abajo sólo mejoran el resultado.
 * Los colores copian app/assets/scss/_tokens.scss: un correo no lee variables CSS. tests/unit/email-layout.test.ts
 * compara las dos listas.
 */

export type EmailLocale = "es" | "en";

/** Token del sitio → valor, en el tema claro. */
export const EMAIL_LIGHT = {
  "ink": "#0f2233",
  "paper": "#eef1f2",
  "paper-2": "#ffffff",
  "paper-3": "#e2e7e9",
  "celeste-deep": "#37658f",
  "grafito": "#536672",
  "sol": "#d9a441",
  "sol-deep": "#835e17",
  "rule": "#d3dade",
  "ink-fg-strong": "#ffffff",
  "ink-fg-dim": "#b9c8d4",
  "ink-fg-faint": "#93aabd",
} as const;

/** Lo mismo en el tema oscuro. La cabecera es de tinta en los dos temas. */
export const EMAIL_DARK = {
  "bg": "#0b1a27",
  "surface": "#12283a",
  "surface-sunken": "#0e2131",
  "text": "#e6edf2",
  "text-muted": "#93a7b4",
  "rule": "#21415a",
  "celeste-deep": "#a6cdec",
  "cta-fg": "#08161f",
  "sol": "#e8bc63",
} as const;

const L = EMAIL_LIGHT;
const D = EMAIL_DARK;
const BODY_FONT = "'Public Sans',-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const TITLE_FONT = "Archivo,'Public Sans',-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
/** Un nombre o una dirección sin espacios no puede ensanchar el correo. */
const WRAP = "word-break:break-word;overflow-wrap:anywhere";
const TABLE = `role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"`;

// Dos hojas: un lector que no entiende la segunda descarta esa hoja y conserva la primera.
const NARROW_CSS = "@media (max-width:600px){"
  + ".e-gutter{padding:0!important}"
  + ".e-pad{padding-left:20px!important;padding-right:20px!important}"
  + ".e-title{font-size:22px!important}"
  + ".e-btn{width:100%!important}"
  + ".e-btn a,.e-action{display:block!important;margin-right:0!important;text-align:center!important}"
  + ".e-fact td{display:block!important;width:auto!important}"
  + ".e-fact .e-label{padding-bottom:0!important;border-bottom:0!important}"
  + "}";
const DARK_CSS = "@media (prefers-color-scheme:dark){"
  + `.e-paper{background:${D.bg}!important}`
  + `.e-card{background:${D.surface}!important}`
  + `.e-sunken{background:${D["surface-sunken"]}!important}`
  + `.e-text{color:${D.text}!important}`
  + `.e-muted{color:${D["text-muted"]}!important}`
  + `.e-link{color:${D["celeste-deep"]}!important}`
  + `.e-money{color:${D.sol}!important}`
  + `.e-line{border-color:${D.rule}!important}`
  + `.e-action{border-color:${D["celeste-deep"]}!important}`
  + `.e-cta{background:${D["celeste-deep"]}!important}`
  + `.e-cta a{color:${D["cta-fg"]}!important}`
  + "}";

export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const withBreaks = (text: string): string => escapeHtml(text).replace(/\r?\n/g, "<br>");

// ---- Piezas. `text` y `label` son texto y salen escapados. `html` ya es HTML. ----

export function emailLink(label: string, url: string): string {
  return `<a href="${escapeHtml(url)}" class="e-link" style="color:${L["celeste-deep"]};font-weight:600;text-decoration:underline">${escapeHtml(label)}</a>`;
}

/** El oro es plata: sólo para montos. */
export function emailMoney(text: string): string {
  return `<strong class="e-money" style="color:${L["sol-deep"]};font-variant-numeric:tabular-nums">${escapeHtml(text)}</strong>`;
}

export function emailMuted(text: string): string {
  return `<span class="e-muted" style="color:${L.grafito}">${escapeHtml(text)}</span>`;
}

export function emailParagraph(html: string, tone: "body" | "small" = "body"): string {
  return tone === "small"
    ? `<p class="e-muted" style="margin:0 0 16px;font-size:14px;line-height:1.55;color:${L.grafito}">${html}</p>`
    : `<p class="e-text" style="margin:0 0 16px;font-size:16px;line-height:1.55;color:${L.ink}">${html}</p>`;
}

export function emailHeading(text: string): string {
  return `<h2 class="e-text" style="margin:32px 0 12px;font-family:${TITLE_FONT};font-size:19px;line-height:1.3;font-weight:700;color:${L.ink}">${escapeHtml(text)}</h2>`;
}

/** La acción principal. Una tabla, porque Outlook ignora el relleno de un enlace. */
export function emailButton(label: string, url: string): string {
  return `<table role="presentation" class="e-btn" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 16px"><tr>
<td class="e-cta" bgcolor="${L["celeste-deep"]}" style="background:${L["celeste-deep"]};border-radius:6px;mso-padding-alt:12px 22px"><a href="${escapeHtml(url)}" style="display:inline-block;padding:12px 22px;font-size:15px;line-height:20px;font-weight:700;color:#ffffff;text-decoration:none">${escapeHtml(label)}</a></td>
</tr></table>`;
}

/** Varias acciones del mismo peso. */
export function emailActions(links: { label: string; url: string }[]): string {
  if (!links.length) return "";
  return `<div style="margin:4px 0 8px">${links.map(l => `<a href="${escapeHtml(l.url)}" class="e-link e-action" style="display:inline-block;margin:0 8px 8px 0;padding:11px 16px;border:1px solid ${L["celeste-deep"]};border-radius:6px;font-size:14px;line-height:20px;font-weight:600;color:${L["celeste-deep"]};text-decoration:none">${escapeHtml(l.label)}</a>`).join("")}</div>`;
}

export interface EmailEntry {
  /** El puesto, si la lista es un orden. */
  rank?: number | undefined;
  title: string;
  url?: string | undefined;
  /** Organismo, proveedor, modalidad. */
  sub?: string | undefined;
  /** Líneas de HTML, en orden. */
  lines?: string[] | undefined;
}

/** Una lista de registros separados por una línea. */
export function emailEntries(entries: EmailEntry[]): string {
  const title = `font-size:16px;line-height:1.4;font-weight:700;color:${L.ink}`;
  return entries.map((entry, i) => `<table ${TABLE} style="table-layout:fixed"><tr><td class="e-text e-line" style="padding:${i ? "16px" : "4px"} 0 16px;${i ? `border-top:1px solid ${L.rule};` : ""}font-size:15px;line-height:1.5;color:${L.ink};${WRAP}">
${entry.rank ? `<span class="e-muted" style="font-size:16px;line-height:1.4;color:${L.grafito}">${entry.rank}.</span> ` : ""}${entry.url
    ? `<a href="${escapeHtml(entry.url)}" class="e-text" style="${title};text-decoration:underline">${escapeHtml(entry.title)}</a>`
    : `<span class="e-text" style="${title}">${escapeHtml(entry.title)}</span>`}
${entry.sub ? `<div class="e-muted" style="margin-top:4px;font-size:14px;color:${L.grafito}">${escapeHtml(entry.sub)}</div>` : ""}
${(entry.lines ?? []).map(line => `<div style="margin-top:6px">${line}</div>`).join("")}
</td></tr></table>`).join("");
}

/** Pares de nombre y valor. En un teléfono el valor baja debajo del nombre. */
export function emailFacts(rows: [string, string][]): string {
  const cell = `font-size:14px;line-height:1.5;vertical-align:top;${WRAP}`;
  return `<table ${TABLE} style="margin:16px 0;table-layout:fixed">${rows.map(([label, value]) => `<tr class="e-fact">
<td class="e-label e-muted e-line" width="36%" style="padding:8px 12px 8px 0;border-bottom:1px solid ${L.rule};color:${L.grafito};${cell}">${escapeHtml(label)}</td>
<td class="e-text e-line" style="padding:8px 0;border-bottom:1px solid ${L.rule};color:${L.ink};${cell}">${escapeHtml(value)}</td></tr>`).join("")}</table>`;
}

/** Un bloque hundido: un texto citado o un aviso dentro del correo. */
export function emailPanel(html: string): string {
  return `<table ${TABLE} style="margin:4px 0 20px;table-layout:fixed"><tr><td class="e-sunken e-text" bgcolor="${L["paper-3"]}" style="padding:16px 18px;background:${L["paper-3"]};border-radius:6px;font-size:15px;line-height:1.55;color:${L.ink};${WRAP}">${html}</td></tr></table>`;
}

/** Un texto de afuera tal cual, con sus saltos de línea. */
export function emailQuote(text: string): string {
  return emailPanel(withBreaks(text));
}

// ---- El documento ----

/** La marca son tres reglas de oro. Van en HTML: se ven aunque el lector bloquee las imágenes. */
function mark(): string {
  const bar = (width: number) => `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="${width}" height="3" bgcolor="${L.sol}" style="width:${width}px;height:3px;background:${L.sol};border-radius:2px;font-size:0;line-height:0">&nbsp;</td></tr><tr><td height="3" style="height:3px;font-size:0;line-height:0">&nbsp;</td></tr></table>`;
  return `<div aria-hidden="true">${[8, 14, 20].map(bar).join("")}</div>`;
}

export interface EmailPageParams {
  locale?: EmailLocale | undefined;
  title: string;
  dek?: string | undefined;
  /** La fecha o el período, debajo del título. */
  meta?: string | undefined;
  /** Lo que la bandeja muestra al lado del asunto. Sin valor, usa la bajada. */
  preheader?: string | undefined;
  /** HTML del cuerpo, hecho con las piezas de este archivo. */
  body: string;
  /** HTML del pie: por qué llegó el correo y cómo darse de baja. */
  foot: string;
  appBaseUrl: string;
}

export function emailPage(p: EmailPageParams): string {
  const site = p.appBaseUrl.replace(/\/+$/, "");
  const preheader = p.preheader ?? p.dek;
  return `<!doctype html>
<html lang="${p.locale ?? "es"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><meta name="format-detection" content="telephone=no,date=no,address=no,email=no"><title>${escapeHtml(p.title)}</title>
<style>${NARROW_CSS}</style><style>${DARK_CSS}</style></head>
<body class="e-paper" style="margin:0;padding:0;background:${L.paper};-webkit-text-size-adjust:100%;text-size-adjust:100%">
${preheader ? `<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;opacity:0">${escapeHtml(preheader)}${"&#847;&zwnj;&nbsp;".repeat(40)}</div>` : ""}
<table ${TABLE} class="e-paper" bgcolor="${L.paper}" style="background:${L.paper}"><tr><td class="e-gutter" align="center" style="padding:24px 12px">
<!--[if mso]><table role="presentation" width="600" align="center" cellpadding="0" cellspacing="0"><tr><td><![endif]-->
<table ${TABLE} style="max-width:600px;margin:0 auto;table-layout:fixed;text-align:left;font-family:${BODY_FONT}">
<tr><td class="e-pad e-line" bgcolor="${L.ink}" style="padding:22px 28px 26px;background:${L.ink};border:1px solid ${L.ink};border-radius:10px 10px 0 0;${WRAP}">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="30" style="width:30px;vertical-align:middle">${mark()}</td>
<td style="vertical-align:middle"><a href="${escapeHtml(site)}" style="display:inline-block;padding:4px 0;font-family:${TITLE_FONT};font-size:15px;line-height:20px;font-weight:700;color:${L["ink-fg-strong"]};text-decoration:none">Con la tuya, contribuyente</a></td></tr></table>
<h1 class="e-title" style="margin:20px 0 0;font-family:${TITLE_FONT};font-size:25px;line-height:1.25;font-weight:700;color:${L["ink-fg-strong"]}">${escapeHtml(p.title)}</h1>
${p.dek ? `<p style="margin:10px 0 0;font-size:16px;line-height:1.5;color:${L["ink-fg-dim"]}">${escapeHtml(p.dek)}</p>` : ""}
${p.meta ? `<p style="margin:10px 0 0;font-size:13px;line-height:1.5;color:${L["ink-fg-faint"]}">${escapeHtml(p.meta)}</p>` : ""}
</td></tr>
<tr><td class="e-pad e-card e-line e-text" bgcolor="${L["paper-2"]}" style="padding:24px 28px 12px;background:${L["paper-2"]};border:1px solid ${L.rule};border-top:0;border-radius:0 0 10px 10px;color:${L.ink};${WRAP}">${p.body}</td></tr>
<tr><td class="e-pad e-muted" style="padding:18px 28px 24px;font-size:13px;line-height:1.6;color:${L.grafito};${WRAP}">${p.foot}<div style="margin-top:10px">${emailLink(site.replace(/^https?:\/\//, ""), site)}</div></td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table></body></html>`;
}
