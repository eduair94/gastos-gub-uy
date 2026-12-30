/**
 * Comparativa · Servicios de alertas de licitaciones en Uruguay.
 *
 * Recurso para proveedores del Estado: qué servicio (pago o gratuito) elegir para
 * enterarse y presentarse a licitaciones. La plataforma actúa de árbitro NEUTRAL:
 * conlatuya NO figura en la tabla.
 *
 * El directorio tiene dos mitades. La CURADA es este archivo: la decide una persona y cada dato sale
 * del sitio del servicio. La AUTOMÁTICA la escribe `src/jobs/check-tender-services.ts` todos los días:
 * si el sitio responde, si el precio sigue publicado y qué servicios nuevos aparecieron.
 *
 * Reglas:
 *   - Cada precio se muestra TAL CUAL, con su moneda. Lo no publicado es "Consultar".
 *   - `GUIDE` ordena por necesidad y cada motivo es un hecho de la ficha. No hay un «mejor servicio».
 *   - Sin patrocinio ni vínculo comercial. Cada empresa puede pedir una corrección.
 */

export interface Bi { es: string, en: string }
export type Tri = 'si' | 'no' | 'desconocido'

/** Grupos, en orden de relevancia para un proveedor uruguayo. `unverified` es un sitio que no respondió. */
export type ProviderGroup = 'core' | 'opaque' | 'regional' | 'unverified'

export type Currency = 'UYU' | 'USD' | 'EUR' | 'UNKNOWN'
export type Period = 'mes' | 'ano' | 'unico' | 'desconocido'

export interface Plan {
  name: string
  /** Precio exacto como lo muestra el sitio. */
  priceText: string
  /** Monto numérico (0 = consultar / desconocido). Para los gráficos. */
  amount: number
  currency: Currency
  period: Period
  /** El precio se muestra "+ IVA" (no comparable de igual a igual con brutos). */
  ivaExcluded?: boolean
  note?: Bi
}

export interface ProviderFeatures {
  /** Resumen/análisis de pliegos con IA. */
  aiPliego: Tri
  emailAlerts: Tri
  whatsappTelegram: Tri
  savedSearches: Tri
  /** Gestión de ofertas: constructor, checklist, calendario, dashboard. */
  bidTooling: Tri
  api: Tri
  /** Respaldo/asesoría jurídica propia del servicio. */
  legalAdvisory: Tri
  /** El servicio declara que cubre las 19 intendencias. */
  intendencias: Tri
  /** Declara llamados de organismos que no publican en ARCE: CND, LATU, MEVIR, Salto Grande. */
  outsideArce: Tri
}

export interface Provider {
  id: string
  name: string
  url: string
  group: ProviderGroup
  tagline: Bi
  /** Foco de país + fuente oficial cubierta. */
  countryFocus: Bi
  reachable: boolean
  hasFreeTier: boolean
  freeTrial: Bi
  plans: Plan[]
  /** Plan pago más barato (para el gráfico de precio de entrada); null si opaco. */
  entryPaid: { amount: number, currency: Currency, text: string } | null
  /** La página de precios y los precios como están escritos ahí. El control diario avisa si falta uno. */
  priceCheck?: { url: string, prices: string[] }
  features: ProviderFeatures
  coverage: Bi
  /** Reclamo de validación jurídica, casi textual, o "ninguna". */
  legalValidation: Bi
  ux: Bi
  sources: string[]
  confidence: 'alta' | 'media' | 'baja'
  /** Salvedades a mostrar junto a la ficha (moneda inferida, add-on pago, etc.). */
  caveats?: Bi[]
}

/** El día en que se leyeron las fichas. */
export const VERIFIED_ON = '2026-12-29'

/** Dólar promedio de diciembre de 2026 (BCU). Sólo para el valor APROXIMADO en pesos. */
export const USD_UYU_REF = 41.4
export const EUR_UYU_REF = 44.5

/** Convierte un monto a pesos con el tipo de cambio de referencia. Devuelve el
 *  mismo monto si ya es UYU, y 0 si la moneda es desconocida. */
export function toPesos(amount: number, currency: Currency, usdRate = USD_UYU_REF): number {
  if (currency === 'UYU') return amount
  if (currency === 'USD') return Math.round(amount * usdRate)
  if (currency === 'EUR') return Math.round(amount * EUR_UYU_REF)
  return 0
}

/**
 * Sitios que una persona revisó y NO son un servicio de este directorio. El buscador automático no los
 * vuelve a proponer. Para sacar un detectado que sobra, agregá acá su dominio.
 */
export const DISMISSED_HOSTS: string[] = [
  // El dueño de Licitaciones.uy, que ya tiene ficha.
  'f5inteligenciacomercial.com.uy',
  // La empresa de Licitam, que ya tiene ficha.
  'nextechone.com',
  'neuratek.ai',
  'reddit.com',
  'wikipedia.org',
  'youtube.com',
]

export const PROVIDERS: Provider[] = [
  // ─── Núcleo comparable: uruguayos, accesibles y con precio público ───────────
  {
    id: 'gubly',
    name: 'Gubly',
    url: 'https://gubly.com.uy/',
    group: 'core',
    tagline: { es: 'Ganá más licitaciones sin leer 300 páginas de pliego.', en: 'Win more tenders without reading 300 pages of specs.' },
    countryFocus: { es: 'Uruguay · ARCE y organismos semiestatales', en: 'Uruguay · ARCE and semi-state bodies' },
    reachable: true,
    hasFreeTier: true,
    freeTrial: { es: 'Plan Gratis sin tarjeta: 3 análisis de pliego con IA por mes.', en: 'Free plan, no card: 3 AI document analyses per month.' },
    plans: [
      { name: 'Gratis', priceText: 'UYU 0 / mes', amount: 0, currency: 'UYU', period: 'mes', note: { es: '3 análisis con IA por mes, 5 llamados en seguimiento y un reporte semanal.', en: '3 AI analyses a month, 5 tracked calls and a weekly report.' } },
      { name: 'Pro', priceText: 'USD 25 + IVA / mes', amount: 25, currency: 'USD', period: 'mes', ivaExcluded: true, note: { es: 'Análisis con IA sin tope, alertas en tiempo real, 1 usuario.', en: 'Uncapped AI analyses, real-time alerts, 1 user.' } },
      { name: 'Equipos', priceText: 'Consultar', amount: 0, currency: 'UNKNOWN', period: 'desconocido', note: { es: 'Varios usuarios o una integración.', en: 'Several users or an integration.' } },
    ],
    entryPaid: { amount: 25, currency: 'USD', text: 'USD 25 + IVA/mes' },
    priceCheck: { url: 'https://gubly.com.uy/precios', prices: ['USD 25'] },
    features: { aiPliego: 'si', emailAlerts: 'si', whatsappTelegram: 'desconocido', savedSearches: 'si', bidTooling: 'no', api: 'desconocido', legalAdvisory: 'no', intendencias: 'si', outsideArce: 'si' },
    coverage: { es: 'Declara ARCE sincronizado cada hora, las 19 intendencias, los convenios marco y organismos que publican sólo en su propio sitio, como la CND y MEVIR.', en: 'States that it covers ARCE, synced hourly, the 19 departmental governments, framework agreements, and bodies that publish only on their own site, such as CND and MEVIR.' },
    legalValidation: { es: 'Ninguna.', en: 'None.' },
    ux: { es: 'Compara cada pliego con adjudicaciones anteriores y avisa las aclaraciones. Los avisos llegan por correo.', en: 'Compares each document with past awards and reports clarifications. Notices arrive by email.' },
    sources: ['https://gubly.com.uy/', 'https://gubly.com.uy/precios', 'https://gubly.com.uy/blog/licitaciones-que-no-estan-en-comprasestatales', 'https://nic.com.uy/consulta-whois'],
    confidence: 'alta',
  },
  {
    id: 'clearbid',
    name: 'ClearBid',
    url: 'https://clearbid.uy/',
    group: 'core',
    tagline: { es: 'Ganá más licitaciones con inteligencia de datos.', en: 'Win more tenders with data intelligence.' },
    countryFocus: { es: 'Uruguay · ARCE y 9 organismos fuera de ARCE', en: 'Uruguay · ARCE and 9 bodies outside ARCE' },
    reachable: true,
    hasFreeTier: true,
    freeTrial: { es: 'Plan Free sin costo y 15 días de prueba de los planes pagos.', en: 'Free plan at no cost and a 15-day trial of the paid plans.' },
    plans: [
      { name: 'Free', priceText: 'USD 0', amount: 0, currency: 'USD', period: 'mes', note: { es: 'Exploración completa y avisos por correo con un cupo mensual.', en: 'Full exploration and email notices with a monthly quota.' } },
      { name: 'Pro', priceText: 'USD 25 / mes', amount: 25, currency: 'USD', period: 'mes', note: { es: 'Avisos sin cupo, oportunidades, estadísticas de oferentes e informe de mercado.', en: 'Uncapped notices, opportunities, bidder statistics and market report.' } },
      { name: 'Premium', priceText: 'USD 89 / mes', amount: 89, currency: 'USD', period: 'mes', note: { es: 'Previsión de demanda, consejero de precios y equipo.', en: 'Demand forecast, price advisor and team.' } },
    ],
    entryPaid: { amount: 25, currency: 'USD', text: 'USD 25/mes' },
    priceCheck: { url: 'https://clearbid.uy/', prices: ['USD 25', 'USD 89'] },
    features: { aiPliego: 'si', emailAlerts: 'si', whatsappTelegram: 'no', savedSearches: 'si', bidTooling: 'si', api: 'desconocido', legalAdvisory: 'no', intendencias: 'si', outsideArce: 'si' },
    coverage: { es: 'Declara ARCE cada 5 minutos, los sistemas propios de Montevideo y Canelones, y 9 organismos que publican sólo en su página: CND, CARU, INALE, ANII, República AFISA, Salto Grande, INIA, INAVI y la AUF.', en: 'States that it reads ARCE every 5 minutes, the own systems of Montevideo and Canelones, and 9 bodies that publish only on their own page: CND, CARU, INALE, ANII, República AFISA, Salto Grande, INIA, INAVI and AUF.' },
    legalValidation: { es: 'Ninguna.', en: 'None.' },
    ux: { es: 'Responde preguntas sobre el pliego y cita el pasaje. Sigue a competidores y ordena las ofertas en un tablero.', en: 'Answers questions about the document and cites the passage. Tracks competitors and keeps bids on a board.' },
    sources: ['https://clearbid.uy/', 'https://clearbid.uy/planes', 'https://nic.com.uy/consulta-whois'],
    confidence: 'alta',
  },
  {
    id: 'tenderis',
    name: 'Tenderis',
    url: 'https://tenderis.org/',
    group: 'core',
    tagline: { es: 'La plataforma con IA para empresas que le venden al Estado uruguayo.', en: 'The AI platform for companies that sell to the Uruguayan State.' },
    countryFocus: { es: 'Uruguay · ARCE y organismos semiestatales', en: 'Uruguay · ARCE and semi-state bodies' },
    reachable: true,
    hasFreeTier: true,
    freeTrial: { es: '7 días de prueba sin tarjeta. Con una demo son 15.', en: '7-day trial, no card. With a demo it is 15.' },
    plans: [
      { name: 'Básico', priceText: 'USD 35 / mes', amount: 35, currency: 'USD', period: 'mes', note: { es: 'Compras estatales, 2 usuarios, análisis con IA sin tope y 15 preguntas al pliego por mes.', en: 'State purchases, 2 users, uncapped AI analysis and 15 document questions a month.' } },
      { name: 'Avanzado', priceText: 'USD 119 / mes', amount: 119, currency: 'USD', period: 'mes', note: { es: 'Suma las compras semiestatales, 5 usuarios y el histórico desde 2002.', en: 'Adds semi-state purchases, 5 users and history since 2002.' } },
      { name: 'A medida', priceText: 'Consultar', amount: 0, currency: 'UNKNOWN', period: 'desconocido', note: { es: 'Integraciones, API y reportes.', en: 'Integrations, API and reports.' } },
    ],
    entryPaid: { amount: 35, currency: 'USD', text: 'USD 35/mes' },
    priceCheck: { url: 'https://tenderis.org/', prices: ['USD 35', 'USD 119'] },
    features: { aiPliego: 'si', emailAlerts: 'si', whatsappTelegram: 'no', savedSearches: 'desconocido', bidTooling: 'si', api: 'si', legalAdvisory: 'no', intendencias: 'si', outsideArce: 'si' },
    coverage: { es: 'Declara ARCE con las 19 intendencias y, en el plan Avanzado, organismos que no publican ahí: CND, República AFISA, Salto Grande y LATU. También analiza un llamado privado que cargues.', en: 'States that it covers ARCE with the 19 departmental governments and, in the Avanzado plan, bodies that do not publish there: CND, República AFISA, Salto Grande and LATU. It also analyzes a private call you upload.' },
    legalValidation: { es: 'Ninguna.', en: 'None.' },
    ux: { es: 'Reúne análisis del pliego, precios adjudicados, lista de requisitos y calendario de plazos. El pago anual descuenta 2 meses.', en: 'Combines document analysis, awarded prices, a requirements list and a deadline calendar. Yearly payment takes 2 months off.' },
    sources: ['https://tenderis.org/', 'https://rdap.org/domain/tenderis.org'],
    confidence: 'alta',
    caveats: [
      { es: 'La API figura sólo en el plan a medida.', en: 'The API is listed only in the custom plan.' },
    ],
  },
  {
    id: 'licitapro',
    name: 'LicitaPro',
    url: 'https://licitapro.uy/',
    group: 'core',
    tagline: { es: 'Licitaciones públicas en Uruguay con IA: resúmenes, chat y alertas.', en: 'Uruguayan public tenders with AI: summaries, chat and alerts.' },
    countryFocus: { es: 'Uruguay · no nombra la fuente', en: 'Uruguay · source unnamed' },
    reachable: true,
    hasFreeTier: true,
    freeTrial: { es: '1 semana de prueba.', en: '1-week trial.' },
    plans: [
      { name: 'Inicio', priceText: 'USD 7 / mes', amount: 7, currency: 'USD', period: 'mes', note: { es: '400 créditos por mes. Soporte por correo.', en: '400 credits a month. Email support.' } },
      { name: 'Pro', priceText: 'USD 19 / mes', amount: 19, currency: 'USD', period: 'mes', note: { es: '1.200 créditos por mes. Soporte telefónico.', en: '1,200 credits a month. Phone support.' } },
      { name: 'Empresarial', priceText: 'USD 89 / mes', amount: 89, currency: 'USD', period: 'mes', note: { es: '6.000 créditos por mes.', en: '6,000 credits a month.' } },
    ],
    entryPaid: { amount: 7, currency: 'USD', text: 'USD 7/mes' },
    priceCheck: { url: 'https://licitapro.uy/', prices: ['7 USD', '19 USD', '89 USD'] },
    features: { aiPliego: 'si', emailAlerts: 'si', whatsappTelegram: 'no', savedSearches: 'si', bidTooling: 'si', api: 'desconocido', legalAdvisory: 'no', intendencias: 'desconocido', outsideArce: 'desconocido' },
    coverage: { es: 'Licitaciones públicas de Uruguay, con filtros por sector, organismo y artículo. No nombra la fuente.', en: 'Uruguayan public tenders, with filters by sector, agency and item. It does not name its source.' },
    legalValidation: { es: 'Ninguna.', en: 'None.' },
    ux: { es: 'Cobra por créditos: cada resumen, consulta o propuesta gasta del mismo cupo mensual. Arma un borrador de oferta con un clic.', en: 'Charges by credits: each summary, query or proposal spends from the same monthly quota. Drafts an offer in one click.' },
    sources: ['https://licitapro.uy/', 'https://licitapro.uy/resumenes-licitaciones', 'https://nic.com.uy/consulta-whois'],
    confidence: 'alta',
    caveats: [
      { es: 'Un crédito no equivale a una cantidad fija de resúmenes.', en: 'A credit does not equal a fixed number of summaries.' },
    ],
  },
  {
    id: 'licitaya',
    name: 'Licita Ya',
    url: 'https://www.licitaya.uy/',
    group: 'core',
    tagline: { es: 'Buscador de licitaciones para tu empresa.', en: 'Tender search for your company.' },
    countryFocus: { es: 'Uruguay (marca de Portal Genial, Brasil) · no nombra la fuente', en: 'Uruguay (a Portal Genial brand, Brazil) · source unnamed' },
    reachable: true,
    hasFreeTier: true,
    freeTrial: { es: '14 días de prueba, sin tarjeta.', en: '14-day trial, no card.' },
    plans: [
      { name: 'Esencial', priceText: 'desde $ 890 / mes', amount: 890, currency: 'UYU', period: 'mes', note: { es: '1 acceso y 10 preguntas a la IA por día.', en: '1 login and 10 AI questions a day.' } },
      { name: 'Profesional', priceText: 'desde $ 1.290,50 / mes', amount: 1290.5, currency: 'UYU', period: 'mes', note: { es: '2 accesos simultáneos y 50 preguntas a la IA por día.', en: '2 simultaneous logins and 50 AI questions a day.' } },
      { name: 'Avanzado', priceText: 'desde $ 2.937 / mes', amount: 2937, currency: 'UYU', period: 'mes', note: { es: '6 accesos simultáneos y 200 preguntas a la IA por día.', en: '6 simultaneous logins and 200 AI questions a day.' } },
    ],
    entryPaid: { amount: 890, currency: 'UYU', text: 'desde $ 890/mes' },
    priceCheck: { url: 'https://www.licitaya.uy/planes', prices: ['$ 890,00', '$ 1.290,50', '$ 2.937,00'] },
    features: { aiPliego: 'si', emailAlerts: 'si', whatsappTelegram: 'no', savedSearches: 'si', bidTooling: 'no', api: 'si', legalAdvisory: 'no', intendencias: 'desconocido', outsideArce: 'desconocido' },
    coverage: { es: 'Publicaciones oficiales de compras públicas de Uruguay y Brasil. No detalla las fuentes uruguayas.', en: 'Official procurement listings from Uruguay and Brazil. It does not detail its Uruguayan sources.' },
    legalValidation: { es: 'Ninguna.', en: 'None.' },
    ux: { es: 'Buscador con mapa y grupos de productos. La IA contesta preguntas sobre el pliego. Entrega los datos por API en JSON o XML.', en: 'Search with a map and product groups. The AI answers questions about the document. Delivers data by API in JSON or XML.' },
    sources: ['https://www.licitaya.uy/home.php', 'https://www.licitaya.uy/planes', 'https://nic.com.uy/consulta-whois'],
    confidence: 'alta',
    caveats: [
      { es: 'El precio «desde» corresponde a los períodos más largos. El mes suelto cuesta más.', en: 'The “from” price applies to the longest terms. A single month costs more.' },
    ],
  },
  {
    id: 'dsoluciones',
    name: 'Des@rrollo Soluciones',
    url: 'https://www.dsoluciones.com.uy/servicios/notificaciones/compras-estatales',
    group: 'core',
    tagline: { es: 'Alertas automáticas de llamados de Compras Estatales (ARCE).', en: 'Automatic alerts for Compras Estatales (ARCE) tenders.' },
    countryFocus: { es: 'Uruguay · ARCE, por organismo', en: 'Uruguay · ARCE, by agency' },
    reachable: true,
    hasFreeTier: true,
    freeTrial: { es: 'Plan Gratis limitado a 1 organismo.', en: 'Free plan limited to 1 agency.' },
    plans: [
      { name: 'Gratis', priceText: 'Gratis', amount: 0, currency: 'UYU', period: 'mes', note: { es: '1 organismo, con avisos de llamados nuevos y de modificaciones.', en: '1 agency, with notices of new calls and changes.' } },
      { name: 'Mensual', priceText: '$ 250 / mes', amount: 250, currency: 'UYU', period: 'mes', note: { es: 'Varios organismos y recordatorio de cierre.', en: 'Several agencies and a deadline reminder.' } },
      { name: 'Anual', priceText: '$ 2.500 / año', amount: 2500, currency: 'UYU', period: 'ano' },
    ],
    entryPaid: { amount: 250, currency: 'UYU', text: '$ 250/mes' },
    priceCheck: { url: 'https://www.dsoluciones.com.uy/servicios/notificaciones/compras-estatales', prices: ['$ 250', '$ 2500'] },
    features: { aiPliego: 'no', emailAlerts: 'si', whatsappTelegram: 'no', savedSearches: 'desconocido', bidTooling: 'no', api: 'desconocido', legalAdvisory: 'no', intendencias: 'desconocido', outsideArce: 'no' },
    coverage: { es: 'Compras Estatales (ARCE). Se elige por organismo, no por palabra clave.', en: 'Compras Estatales (ARCE). You choose by agency, not by keyword.' },
    legalValidation: { es: 'Ninguna.', en: 'None.' },
    ux: { es: 'Avisa por correo los llamados nuevos, las aclaraciones y las prórrogas. No usa IA.', en: 'Emails new calls, clarifications and extensions. It does not use AI.' },
    sources: ['https://www.dsoluciones.com.uy/servicios/notificaciones/compras-estatales', 'https://nic.com.uy/consulta-whois'],
    confidence: 'alta',
  },
  {
    id: 'alertasuy',
    name: 'alertas.uy',
    url: 'https://licitaciones.alertas.uy/',
    group: 'core',
    tagline: { es: 'Nunca más pierdas una licitación por llegar tarde.', en: 'Never miss a tender for being late again.' },
    countryFocus: { es: 'Uruguay · Compras Estatales', en: 'Uruguay · Compras Estatales' },
    reachable: true,
    hasFreeTier: true,
    freeTrial: { es: 'Prueba gratis sin tarjeta. No publica cuánto dura.', en: 'Free trial, no card. It does not publish its length.' },
    plans: [
      { name: 'Mensual', priceText: '$ 300 / mes', amount: 300, currency: 'UYU', period: 'mes', note: { es: 'Correo diario, filtro por palabras clave y por tipo de compra, y panel web.', en: 'Daily email, keyword and purchase-type filters, and a web panel.' } },
    ],
    entryPaid: { amount: 300, currency: 'UYU', text: '$ 300/mes' },
    priceCheck: { url: 'https://licitaciones.alertas.uy/', prices: ['$ 300'] },
    features: { aiPliego: 'no', emailAlerts: 'si', whatsappTelegram: 'no', savedSearches: 'si', bidTooling: 'no', api: 'desconocido', legalAdvisory: 'no', intendencias: 'desconocido', outsideArce: 'desconocido' },
    coverage: { es: 'Los llamados que publica Compras Estatales, revisados cada mañana.', en: 'The calls published by Compras Estatales, checked every morning.' },
    legalValidation: { es: 'Ninguna.', en: 'None.' },
    ux: { es: 'Un correo a las 7 con los llamados que coinciden con tus palabras. Marca como urgente lo que cierra en menos de 72 horas.', en: 'One email at 7 a.m. with the calls that match your words. Marks as urgent anything closing within 72 hours.' },
    sources: ['https://licitaciones.alertas.uy/', 'https://www.alertas.uy/'],
    confidence: 'alta',
  },
  {
    id: 'licitauy',
    name: 'LicitaUY',
    url: 'https://licita.uy/',
    group: 'core',
    tagline: { es: 'Todo el proceso, de punta a punta, en un solo lugar.', en: 'The whole process, end to end, in one place.' },
    countryFocus: { es: 'Uruguay · compras públicas', en: 'Uruguay · public procurement' },
    reachable: true,
    hasFreeTier: false,
    freeTrial: { es: 'No publica una prueba gratis.', en: 'It does not publish a free trial.' },
    plans: [
      { name: 'Básico', priceText: 'USD 100 + IVA / mes', amount: 100, currency: 'USD', period: 'mes', ivaExcluded: true, note: { es: '6 llamados armados por su equipo al año.', en: '6 bids prepared by their team a year.' } },
      { name: 'Clásico', priceText: 'USD 120 + IVA / mes', amount: 120, currency: 'USD', period: 'mes', ivaExcluded: true, note: { es: '12 llamados armados al año y las compras previstas para 2027.', en: '12 bids prepared a year and the purchases planned for 2027.' } },
      { name: 'Premium', priceText: 'USD 200 + IVA / mes', amount: 200, currency: 'USD', period: 'mes', ivaExcluded: true, note: { es: '24 llamados armados y 24 informes comerciales al año.', en: '24 bids prepared and 24 business reports a year.' } },
    ],
    entryPaid: { amount: 100, currency: 'USD', text: 'USD 100 + IVA/mes' },
    priceCheck: { url: 'https://licita.uy/planes', prices: ['USD 100', 'USD 120', 'USD 200'] },
    features: { aiPliego: 'desconocido', emailAlerts: 'desconocido', whatsappTelegram: 'desconocido', savedSearches: 'desconocido', bidTooling: 'si', api: 'desconocido', legalAdvisory: 'no', intendencias: 'desconocido', outsideArce: 'desconocido' },
    coverage: { es: 'Llamados del rubro de la empresa y seguimiento hasta la adjudicación y la cobranza. No detalla las fuentes.', en: 'Calls in the company’s sector and follow-up through award and collection. It does not detail its sources.' },
    legalValidation: { es: 'Ninguna.', en: 'None.' },
    ux: { es: 'Es un servicio con personas: su equipo arma y presenta la oferta. Firma digital, garantías y logística van por empresas aliadas.', en: 'A service with people: their team prepares and submits the bid. Digital signature, guarantees and logistics go through partner companies.' },
    sources: ['https://licita.uy/', 'https://licita.uy/planes'],
    confidence: 'alta',
    caveats: [
      { es: 'Además del abono cobra una comisión por adjudicación: del 1 % al 5 % + IVA, según el monto.', en: 'On top of the subscription it charges a success fee: 1% to 5% + VAT, depending on the amount.' },
      { es: 'Publica un resumen ejecutivo del llamado. No dice si lo hace una IA o una persona.', en: 'It advertises an executive summary of each call. It does not say whether AI or a person writes it.' },
    ],
  },
  {
    id: 'simplecompras',
    name: 'Simple Compras Públicas',
    url: 'https://simplecompraspublicas.com/',
    group: 'core',
    tagline: { es: 'Para empresas que venden al Estado en Uruguay.', en: 'For companies that sell to the State in Uruguay.' },
    countryFocus: { es: 'Uruguay · no nombra la fuente', en: 'Uruguay · source unnamed' },
    reachable: true,
    hasFreeTier: true,
    freeTrial: { es: 'Muestra gratis para tu empresa, sin tarjeta. No publica cuánto dura.', en: 'Free sample for your company, no card. It does not publish its length.' },
    plans: [
      { name: 'Suscripción', priceText: 'USD 30 / mes', amount: 30, currency: 'USD', period: 'mes', note: { es: 'Un correo por día con los llamados que encajan con la empresa. Devuelve el primer pago si lo pedís dentro de los 7 días.', en: 'One email a day with the calls that fit the company. It refunds the first payment if you ask within 7 days.' } },
    ],
    entryPaid: { amount: 30, currency: 'USD', text: 'USD 30/mes' },
    priceCheck: { url: 'https://simplecompraspublicas.com/oportunidades-personalizadas', prices: ['USD 30'] },
    features: { aiPliego: 'si', emailAlerts: 'si', whatsappTelegram: 'desconocido', savedSearches: 'desconocido', bidTooling: 'desconocido', api: 'desconocido', legalAdvisory: 'no', intendencias: 'desconocido', outsideArce: 'desconocido' },
    coverage: { es: 'Convocatorias públicas de Uruguay. No nombra la fuente.', en: 'Uruguayan public calls. It does not name its source.' },
    legalValidation: { es: 'Ninguna.', en: 'None.' },
    ux: { es: 'Cada aviso trae tus últimas adjudicaciones y precios de referencia del mismo producto, con fecha, organismo y empresa.', en: 'Each notice brings your latest awards and reference prices for the same product, with date, agency and company.' },
    sources: ['https://simplecompraspublicas.com/', 'https://simplecompraspublicas.com/oportunidades-personalizadas', 'https://simplecompraspublicas.com/asistente-lectura-pliegos', 'https://rdap.verisign.com/com/v1/domain/simplecompraspublicas.com'],
    confidence: 'alta',
    caveats: [
      { es: 'El asistente que lee pliegos figura en «acceso anticipado».', en: 'The assistant that reads tender documents is listed as “early access”.' },
    ],
  },
  {
    id: 'vigia',
    name: 'VIGÍA',
    url: 'https://vigiamonitor.uy/',
    group: 'core',
    tagline: { es: 'Monitoreá licitaciones activas y analizá proveedores del Estado uruguayo.', en: 'Monitor active tenders and analyze suppliers of the Uruguayan State.' },
    countryFocus: { es: 'Uruguay · ARCE, SICE y RUPE (de TalaLab)', en: 'Uruguay · ARCE, SICE and RUPE (by TalaLab)' },
    reachable: true,
    hasFreeTier: false,
    freeTrial: { es: 'No publica una prueba gratis. Ofrece una demo.', en: 'It does not publish a free trial. It offers a demo.' },
    plans: [
      { name: 'Explorador', priceText: 'USD 44 / mes', amount: 44, currency: 'USD', period: 'mes', note: { es: '10.000 créditos por mes, 1 usuario y alertas por correo.', en: '10,000 credits a month, 1 user and email alerts.' } },
      { name: 'Profesional', priceText: 'USD 145 / mes', amount: 145, currency: 'USD', period: 'mes', note: { es: '30.000 créditos por mes, hasta 3 perfiles y escaneos históricos completos.', en: '30,000 credits a month, up to 3 profiles and full historical scans.' } },
      { name: 'Enterprise', priceText: 'USD 450 / mes', amount: 450, currency: 'USD', period: 'mes', note: { es: '100.000 créditos por mes, usuarios sin tope y acceso a la API.', en: '100,000 credits a month, uncapped users and API access.' } },
    ],
    entryPaid: { amount: 44, currency: 'USD', text: 'USD 44/mes' },
    priceCheck: { url: 'https://vigiamonitor.uy/', prices: ['USD 44', 'USD 145', 'USD 450'] },
    features: { aiPliego: 'si', emailAlerts: 'si', whatsappTelegram: 'desconocido', savedSearches: 'desconocido', bidTooling: 'desconocido', api: 'si', legalAdvisory: 'no', intendencias: 'desconocido', outsideArce: 'desconocido' },
    coverage: { es: 'Declara ARCE, SICE y RUPE, con actualización diaria.', en: 'States that it covers ARCE, SICE and RUPE, updated daily.' },
    legalValidation: { es: 'Ninguna.', en: 'None.' },
    ux: { es: 'Historial de adjudicaciones de cualquier empresa, historial de precios por producto o servicio y resúmenes con IA. Exporta en CSV, PNG y PDF.', en: 'Award history of any company, price history by product or service, and AI summaries. Exports to CSV, PNG and PDF.' },
    sources: ['https://vigiamonitor.uy/'],
    confidence: 'alta',
    caveats: [
      { es: 'Cobra por consumo de créditos. Si te pasás del cupo, pagás el excedente con tu confirmación previa.', en: 'It charges by credits used. If you exceed the quota, you pay the excess after confirming it.' },
      { es: 'La API figura en el plan de USD 450.', en: 'The API is listed in the USD 450 plan.' },
    ],
  },
  // ─── Uruguayos sin precio público ───────────────────────────────────────────
  {
    id: 'licitacionesuy',
    name: 'Licitaciones.uy',
    url: 'https://licitaciones.uy/',
    group: 'opaque',
    tagline: { es: 'Licitaciones de Uruguay, ultrapersonalizadas para tu empresa.', en: 'Uruguayan tenders, highly tailored to your company.' },
    countryFocus: { es: 'Uruguay · ARCE (de F5 Inteligencia Comercial)', en: 'Uruguay · ARCE (by F5 Inteligencia Comercial)' },
    reachable: true,
    hasFreeTier: false,
    freeTrial: { es: 'No publica una prueba gratis.', en: 'It does not publish a free trial.' },
    plans: [
      { name: 'Básico, Lite y Premium', priceText: 'Consultar', amount: 0, currency: 'UNKNOWN', period: 'desconocido', note: { es: 'El sitio detalla qué trae cada plan, sin el precio.', en: 'The site details what each plan includes, without the price.' } },
    ],
    entryPaid: null,
    features: { aiPliego: 'si', emailAlerts: 'si', whatsappTelegram: 'desconocido', savedSearches: 'si', bidTooling: 'si', api: 'desconocido', legalAdvisory: 'no', intendencias: 'desconocido', outsideArce: 'desconocido' },
    coverage: { es: 'Datos abiertos de ARCE, con avisos de aclaraciones. Monitorea competidores.', en: 'ARCE open data, with clarification notices. Monitors competitors.' },
    legalValidation: { es: 'Ninguna.', en: 'None.' },
    ux: { es: 'Resume pliegos con IA, arma la oferta en Word o Excel y ordena los negocios en un tablero. Suma soporte telefónico y capacitación en ventas.', en: 'Summarizes documents with AI, drafts the offer in Word or Excel and keeps deals on a board. Adds phone support and sales training.' },
    sources: ['https://licitaciones.uy/', 'https://licitaciones.uy/servicios/'],
    confidence: 'alta',
  },
  {
    id: 'trexia',
    name: 'Trexia',
    url: 'https://trexia.ai/',
    group: 'opaque',
    tagline: { es: 'IA que anticipa compras estatales antes de su publicación.', en: 'AI that anticipates state purchases before publication.' },
    countryFocus: { es: 'Uruguay (y Paraguay) · organismos estatales, paraestatales y multilaterales', en: 'Uruguay (and Paraguay) · state, para-state and multilateral bodies' },
    reachable: true,
    hasFreeTier: false,
    freeTrial: { es: 'No publica una prueba gratis.', en: 'It does not publish a free trial.' },
    plans: [
      { name: 'Suscripción', priceText: 'Consultar', amount: 0, currency: 'UNKNOWN', period: 'desconocido', note: { es: 'El sitio pide agendar una conversación.', en: 'The site asks you to book a call.' } },
    ],
    entryPaid: null,
    features: { aiPliego: 'si', emailAlerts: 'desconocido', whatsappTelegram: 'desconocido', savedSearches: 'si', bidTooling: 'si', api: 'desconocido', legalAdvisory: 'no', intendencias: 'desconocido', outsideArce: 'si' },
    coverage: { es: 'Su módulo «Compras Futuro» busca oportunidades hasta 6 meses antes de la publicación oficial.', en: 'Its “Compras Futuro” module looks for opportunities up to 6 months before official publication.' },
    legalValidation: { es: 'Ninguna.', en: 'None.' },
    ux: { es: 'Venta con reunión previa, sin registro. Analiza el pliego con la fuente citada y avisa las modificaciones.', en: 'Sold through a prior meeting, with no signup. Analyzes the document with cited sources and reports amendments.' },
    sources: ['https://trexia.ai/'],
    confidence: 'media',
    caveats: [
      { es: 'Una nota de InfoNegocios habló de un precio desde US$ 50 por mes. El sitio oficial no lo confirma.', en: 'An InfoNegocios article mentioned a price from US$ 50 a month. The official site does not confirm it.' },
    ],
  },
  // ─── Regionales: Uruguay es 1 de muchos países ──────────────────────────────
  {
    id: 'trendcontrax',
    name: 'TrendContrax',
    url: 'https://trendcontrax.uy/',
    group: 'opaque',
    tagline: { es: 'Contratos públicos, con IA especializada en la normativa uruguaya.', en: 'Public contracts, with AI specialized in Uruguayan regulations.' },
    countryFocus: { es: 'Uruguay · ARCE y Plan Ceibal (de Trending Soft S.A.S.)', en: 'Uruguay · ARCE and Plan Ceibal (by Trending Soft S.A.S.)' },
    reachable: true,
    hasFreeTier: false,
    freeTrial: { es: 'No publica una prueba gratis. Ofrece una demo de 30 minutos.', en: 'It does not publish a free trial. It offers a 30-minute demo.' },
    plans: [{ name: 'Suscripción', priceText: 'Consultar', amount: 0, currency: 'UNKNOWN', period: 'desconocido', note: { es: 'No publica planes ni precios.', en: 'It publishes neither plans nor prices.' } }],
    entryPaid: null,
    features: { aiPliego: 'si', emailAlerts: 'si', whatsappTelegram: 'desconocido', savedSearches: 'desconocido', bidTooling: 'si', api: 'desconocido', legalAdvisory: 'no', intendencias: 'desconocido', outsideArce: 'si' },
    coverage: { es: 'Declara más de 660.000 llamados de ARCE y Plan Ceibal, y más de 620.000 adjudicaciones desde 2012.', en: 'States over 660,000 calls from ARCE and Plan Ceibal, and over 620,000 awards since 2012.' },
    legalValidation: { es: 'Ninguna. Lee el Diario Oficial y avisa qué contratos toca cada cambio.', en: 'None. It reads the Diario Oficial and reports which contracts each change affects.' },
    ux: { es: 'Compara la oferta que cargás con el pliego y las aclaraciones, y devuelve una lista de control. Los llamados nuevos llegan por correo el mismo día.', en: 'Compares the bid you upload with the document and its clarifications, and returns a checklist. New calls arrive by email the same day.' },
    sources: ['https://trendcontrax.uy/'],
    confidence: 'media',
  },
  {
    id: 'licitam',
    name: 'Licitam',
    url: 'https://licitam.com/',
    group: 'opaque',
    tagline: { es: 'Encontrá tu próxima oportunidad.', en: 'Find your next opportunity.' },
    countryFocus: { es: 'Uruguay y Paraguay (de NexTechOne) · no nombra la fuente', en: 'Uruguay and Paraguay (by NexTechOne) · source unnamed' },
    reachable: true,
    hasFreeTier: false,
    freeTrial: { es: 'No publica una prueba gratis.', en: 'It does not publish a free trial.' },
    plans: [{ name: 'Suscripción', priceText: 'Consultar', amount: 0, currency: 'UNKNOWN', period: 'desconocido', note: { es: 'La página del producto no muestra el precio.', en: 'The product page does not show the price.' } }],
    entryPaid: null,
    features: { aiPliego: 'si', emailAlerts: 'desconocido', whatsappTelegram: 'desconocido', savedSearches: 'desconocido', bidTooling: 'desconocido', api: 'desconocido', legalAdvisory: 'no', intendencias: 'desconocido', outsideArce: 'desconocido' },
    coverage: { es: 'Licitaciones públicas de Uruguay o de Paraguay. No nombra la fuente.', en: 'Public tenders from Uruguay or Paraguay. It does not name its source.' },
    legalValidation: { es: 'Ninguna.', en: 'None.' },
    ux: { es: 'Buscás, guardás y le preguntás a una IA sobre cada licitación. La página no menciona alertas.', en: 'You search, save and ask an AI about each tender. The page does not mention alerts.' },
    sources: ['https://www.nextechone.com/licitam-inteligencia-artificial-para-encontrar-analizar-y-hacer-seguimiento-de-licitaciones/', 'https://licitam.com/', 'https://rdap.verisign.com/com/v1/domain/licitam.com'],
    confidence: 'media',
  },
  {
    id: 'ialicitaciones',
    name: 'iaLicitaciones',
    url: 'https://ialicitaciones.com/licitaciones-uruguay/',
    group: 'regional',
    tagline: { es: 'Plataforma de IA para licitaciones, de origen español.', en: 'AI tender platform of Spanish origin.' },
    countryFocus: { es: 'España, Colombia, México y Uruguay (ARCE)', en: 'Spain, Colombia, Mexico and Uruguay (ARCE)' },
    reachable: true,
    hasFreeTier: true,
    freeTrial: { es: '7 días de prueba, con tarjeta.', en: '7-day trial, card required.' },
    plans: [
      { name: 'Starter', priceText: 'USD 29 / mes', amount: 29, currency: 'USD', period: 'mes' },
      { name: 'Pro', priceText: 'USD 99 / mes', amount: 99, currency: 'USD', period: 'mes' },
    ],
    entryPaid: { amount: 29, currency: 'USD', text: 'USD 29/mes' },
    priceCheck: { url: 'https://ialicitaciones.com/uy/software-licitaciones/', prices: ['$29', '$99'] },
    features: { aiPliego: 'si', emailAlerts: 'si', whatsappTelegram: 'desconocido', savedSearches: 'si', bidTooling: 'si', api: 'si', legalAdvisory: 'no', intendencias: 'si', outsideArce: 'desconocido' },
    coverage: { es: 'Compras que publican los organismos uruguayos en ARCE, además de otros países.', en: 'Purchases that Uruguayan bodies publish on ARCE, plus other countries.' },
    legalValidation: { es: 'Ninguna.', en: 'None.' },
    ux: { es: 'Suma Uruguay a una plataforma española. Avisa por correo, analiza el pliego con IA y redacta un borrador de propuesta.', en: 'Adds Uruguay to a Spanish platform. Sends email notices, analyzes the document with AI and drafts a proposal.' },
    sources: ['https://ialicitaciones.com/licitaciones-uruguay/', 'https://ialicitaciones.com/uy/software-licitaciones/'],
    confidence: 'alta',
  },
  {
    id: 'latamcompra',
    name: 'LatamCompra',
    url: 'https://www.latamcompra.com/',
    group: 'regional',
    tagline: { es: 'Centraliza licitaciones de Latinoamérica (17 países).', en: 'Centralizes Latin American tenders (17 countries).' },
    countryFocus: { es: '17 países LATAM (Uruguay es uno) · fuente UY no nombrada', en: '17 LATAM countries (Uruguay is one) · UY source unnamed' },
    reachable: true,
    hasFreeTier: true,
    freeTrial: { es: 'Prueba gratis, sin pago.', en: 'Free trial, no payment.' },
    plans: [{ name: 'Suscripción', priceText: 'Consultar (sin precio público)', amount: 0, currency: 'UNKNOWN', period: 'desconocido', note: { es: 'El precio aparece sólo después del registro.', en: 'The price appears only after signing up.' } }],
    entryPaid: null,
    features: { aiPliego: 'si', emailAlerts: 'si', whatsappTelegram: 'no', savedSearches: 'si', bidTooling: 'desconocido', api: 'si', legalAdvisory: 'no', intendencias: 'desconocido', outsideArce: 'desconocido' },
    coverage: { es: '+14M licitaciones en 17 países + Europa. Para UY no nombra la fuente oficial.', en: '+14M tenders across 17 countries + Europe. Does not name the official UY source.' },
    legalValidation: { es: 'Ninguna (la "asesoría jurídica" es un rubro que rastrea, no un respaldo propio).', en: 'None (its "legal advice" is a tracked sector, not its own backing).' },
    ux: { es: 'De origen colombiano. Su asistente con IA resume y contesta preguntas sobre los documentos.', en: 'Of Colombian origin. Its AI assistant summarizes and answers questions about the documents.' },
    sources: ['https://www.latamcompra.com/region/uruguay'],
    confidence: 'media',
  },
  {
    id: 'b2btenders',
    name: 'B2BTenders',
    url: 'https://software-srm.b2btenders.com/',
    group: 'regional',
    tagline: { es: 'Software SRM con alertas de licitaciones en +12 países.', en: 'SRM software with tender alerts across 12+ countries.' },
    countryFocus: { es: 'Uruguay (ARCE/ACCE) + 12 países · Uruguay secundario', en: 'Uruguay (ARCE/ACCE) + 12 countries · Uruguay secondary' },
    reachable: true,
    hasFreeTier: true,
    freeTrial: { es: 'Plan BRONCE gratis permanente + DEMO de 30 días.', en: 'Permanent free BRONCE plan + 30-day DEMO.' },
    plans: [
      { name: 'PLATA', priceText: '$ 5 USD / mes', amount: 5, currency: 'USD', period: 'mes', note: { es: '500 alertas, cobertura internacional.', en: '500 alerts, international coverage.' } },
      { name: 'ORO', priceText: '$ 13 USD / mes', amount: 13, currency: 'USD', period: 'mes', note: { es: 'Alertas ilimitadas.', en: 'Unlimited alerts.' } },
      { name: 'ORO PLUS', priceText: '$ 17 USD / mes', amount: 17, currency: 'USD', period: 'mes', note: { es: 'Usuarios ilimitados.', en: 'Unlimited users.' } },
    ],
    entryPaid: { amount: 5, currency: 'USD', text: '$ 5 USD/mes' },
    features: { aiPliego: 'no', emailAlerts: 'si', whatsappTelegram: 'no', savedSearches: 'si', bidTooling: 'si', api: 'desconocido', legalAdvisory: 'no', intendencias: 'desconocido', outsideArce: 'desconocido' },
    coverage: { es: 'Uruguay ARCE/ACCE + 12 países. Sus listados UY vistos estaban fechados en 2023 pese al "tiempo real".', en: 'Uruguay ARCE/ACCE + 12 countries. Its UY listings seen were dated 2023 despite "real time".' },
    legalValidation: { es: 'Ninguna.', en: 'None.' },
    ux: { es: 'Herramienta de gestión de proveedores con alertas como módulo. Los llamados uruguayos que vimos en julio eran de 2023.', en: 'Supplier-management tool with alerts as a module. The Uruguayan calls we saw in July dated from 2023.' },
    sources: ['https://software-srm.b2btenders.com/planes-de-licitacion-publica-y-privada'],
    confidence: 'baja',
    caveats: [
      { es: 'El 29-12-2026 su página de planes no mostró contenido. Los precios son los que leímos en julio de 2026.', en: 'On 2026-12-29 its pricing page showed no content. The prices are the ones we read in July 2026.' },
    ],
  },
  {
    id: 'licitacionespublica',
    name: 'Licitaciones Pública',
    url: 'https://www.licitacionespublica.com/pais/uruguay',
    group: 'regional',
    tagline: { es: 'Alertas gratis de licitaciones por email (13 países).', en: 'Free tender alerts by email (13 countries).' },
    countryFocus: { es: '13 países, foco Colombia · Uruguay cobertura genérica', en: '13 countries, Colombia focus · Uruguay generic coverage' },
    reachable: true,
    hasFreeTier: true,
    freeTrial: { es: 'Servicio gratuito y permanente ("Crear alertas gratis").', en: 'Free, permanent service ("Create free alerts").' },
    plans: [{ name: 'Alertas', priceText: 'Gratis', amount: 0, currency: 'UNKNOWN', period: 'desconocido', note: { es: 'Sin plan de pago visible; sin páginas institucionales.', en: 'No visible paid plan; no institutional pages.' } }],
    entryPaid: null,
    features: { aiPliego: 'no', emailAlerts: 'si', whatsappTelegram: 'no', savedSearches: 'si', bidTooling: 'no', api: 'desconocido', legalAdvisory: 'no', intendencias: 'desconocido', outsideArce: 'desconocido' },
    coverage: { es: 'Agregador multi-país centrado en Colombia; para Uruguay no declara fuente ni frescura.', en: 'Multi-country aggregator centered on Colombia; for Uruguay it declares no source or freshness.' },
    legalValidation: { es: 'Ninguna.', en: 'None.' },
    ux: { es: 'Gratis. No dice quién lo opera ni de dónde saca los datos de Uruguay.', en: 'Free. It does not say who runs it or where its Uruguayan data comes from.' },
    sources: ['https://www.licitacionespublica.com/pais/uruguay'],
    confidence: 'alta',
  },
  {
    id: 'tendios',
    name: 'Tendios',
    url: 'https://tendios.com/bidders',
    group: 'regional',
    tagline: { es: 'Software para licitar, con un observatorio de compras de Uruguay.', en: 'Bidding software, with an observatory of Uruguayan purchases.' },
    countryFocus: { es: 'España y otros países · observatorio de Uruguay con datos de ARCE', en: 'Spain and other countries · Uruguay observatory with ARCE data' },
    reachable: true,
    hasFreeTier: true,
    freeTrial: { es: 'Plan Gratis sin tarjeta, con 1 alerta.', en: 'Free plan, no card, with 1 alert.' },
    plans: [
      { name: 'Gratis', priceText: '0 €', amount: 0, currency: 'EUR', period: 'mes', note: { es: '1 usuario y 1 alerta.', en: '1 user and 1 alert.' } },
      { name: 'Pro', priceText: '37 € + IVA / mes', amount: 37, currency: 'EUR', period: 'mes', ivaExcluded: true, note: { es: '31 € por mes con el pago anual.', en: '31 € a month with yearly payment.' } },
      { name: 'Business', priceText: 'desde 168 € + IVA / mes', amount: 168, currency: 'EUR', period: 'mes', ivaExcluded: true, note: { es: '3 usuarios, 500 créditos de IA y 3 alertas a medida.', en: '3 users, 500 AI credits and 3 custom alerts.' } },
      { name: 'Advanced', priceText: 'desde 345 € + IVA / mes', amount: 345, currency: 'EUR', period: 'mes', ivaExcluded: true, note: { es: '4 usuarios y 1.000 créditos de IA.', en: '4 users and 1,000 AI credits.' } },
      { name: 'Enterprise', priceText: 'Consultar', amount: 0, currency: 'UNKNOWN', period: 'desconocido', note: { es: 'Incluye acceso por API.', en: 'Includes API access.' } },
    ],
    entryPaid: { amount: 37, currency: 'EUR', text: '37 € + IVA/mes' },
    priceCheck: { url: 'https://tendios.com/bidders/pricing', prices: ['37 €', '168 €', '345 €'] },
    features: { aiPliego: 'si', emailAlerts: 'si', whatsappTelegram: 'desconocido', savedSearches: 'desconocido', bidTooling: 'si', api: 'si', legalAdvisory: 'no', intendencias: 'desconocido', outsideArce: 'desconocido' },
    coverage: { es: 'Su observatorio cuenta 101.158 adjudicaciones de Uruguay en un año. El software pago declara más de 140 fuentes, sin nombrar los países.', en: 'Its observatory counts 101,158 Uruguayan awards in one year. The paid software states over 140 sources, without naming the countries.' },
    legalValidation: { es: 'Ninguna.', en: 'None.' },
    ux: { es: 'La IA contesta sobre el pliego y muestra el párrafo de donde sale cada dato. El observatorio lista los contratos que vencen por mes.', en: 'The AI answers about the document and shows the paragraph behind each fact. The observatory lists the contracts that expire each month.' },
    sources: ['https://tendios.com/observatory/uruguay', 'https://tendios.com/bidders', 'https://tendios.com/bidders/pricing', 'https://rdap.verisign.com/com/v1/domain/tendios.com'],
    confidence: 'media',
    caveats: [
      { es: 'No dice si el software pago avisa llamados de Uruguay. Preguntalo antes de contratar.', en: 'It does not say whether the paid software reports Uruguayan calls. Ask before you subscribe.' },
    ],
  },
  // ─── No respondieron ────────────────────────────────────────────────────────
  {
    id: 'proveedoruy',
    name: 'ProveedorUY',
    url: 'https://proveedoruy.com/',
    group: 'unverified',
    tagline: { es: 'Todo lo que necesitás para ganar licitaciones.', en: 'Everything you need to win tenders.' },
    countryFocus: { es: 'Uruguay · Compras Estatales', en: 'Uruguay · Compras Estatales' },
    reachable: false,
    hasFreeTier: false,
    freeTrial: { es: 'El sitio no responde.', en: 'The site does not respond.' },
    plans: [],
    entryPaid: null,
    features: { aiPliego: 'desconocido', emailAlerts: 'desconocido', whatsappTelegram: 'desconocido', savedSearches: 'desconocido', bidTooling: 'desconocido', api: 'desconocido', legalAdvisory: 'desconocido', intendencias: 'desconocido', outsideArce: 'desconocido' },
    coverage: { es: 'El sitio no responde.', en: 'The site does not respond.' },
    legalValidation: { es: 'El sitio no responde.', en: 'The site does not respond.' },
    ux: { es: 'En julio de 2026 publicaba planes desde $ 990 + IVA por mes.', en: 'In July 2026 it listed plans from $ 990 + VAT a month.' },
    sources: ['https://proveedoruy.com/', 'https://rdap.org/domain/proveedoruy.com'],
    confidence: 'baja',
    caveats: [
      { es: 'Su dominio no resuelve desde el 20-12-2026, por lo menos. En julio de 2026 publicaba planes desde $ 990 + IVA por mes.', en: 'Its domain has not resolved since at least 2026-12-20. In July 2026 it listed plans from $ 990 + VAT a month.' },
    ],
  },
  {
    id: 'licitaia',
    name: 'LICITAIA',
    url: 'https://licitaia.com.uy/',
    group: 'unverified',
    tagline: { es: 'Análisis de licitaciones con IA (Uruguay) — sitio no accesible.', en: 'AI tender analysis (Uruguay) — site unreachable.' },
    countryFocus: { es: 'Uruguay (según caché) · no verificable', en: 'Uruguay (per cache) · unverifiable' },
    reachable: false,
    hasFreeTier: false,
    freeTrial: { es: 'Desconocido — el sitio no carga.', en: 'Unknown — the site does not load.' },
    plans: [],
    entryPaid: null,
    features: { aiPliego: 'si', emailAlerts: 'si', whatsappTelegram: 'desconocido', savedSearches: 'desconocido', bidTooling: 'desconocido', api: 'desconocido', legalAdvisory: 'no', intendencias: 'desconocido', outsideArce: 'desconocido' },
    coverage: { es: 'No verificable (sitio caído / geo-bloqueado).', en: 'Unverifiable (site down / geo-blocked).' },
    legalValidation: { es: 'No verificable.', en: 'Unverifiable.' },
    ux: { es: 'No se pudo evaluar: el sitio no responde. Todo dato proviene de fragmentos en caché.', en: 'Could not be assessed: the site does not respond. All data comes from cached snippets.' },
    sources: ['https://licitaia.com.uy/', 'https://nic.com.uy/consulta-whois'],
    confidence: 'baja',
    caveats: [
      { es: 'Su sitio no contestó en julio ni el 29-12-2026.', en: 'Its site did not answer in July or on 2026-12-29.' },
    ],
  },
]

/**
 * Antigüedad corroborada de cada dominio. Fuentes: WHOIS de Dominios UY/ANTEL,
 * RDAP (dominios genéricos) y Wayback Machine (primer archivo web). Verificado
 * 2026-07-21; los agregados el 2026-12-29 y los .uy del 2026-12-30 no dieron fecha. La consulta de ANTEL entrega fecha para los .com.uy que administra;
 * para varios .uy directos responde que no están en su sistema y remite al agente
 * registrador. "s/d" no implica antigüedad: sólo que la consulta no dio una fecha.
 */
export const ESTABLISHED: Record<string, { year: number | null, basis: Bi }> = {
  gubly: { year: 2026, basis: { es: 'alta 2026-05-14 (WHOIS Dominios UY/ANTEL)', en: 'registered 2026-05-14 (Dominios UY/ANTEL WHOIS)' } },
  proveedoruy: { year: 2026, basis: { es: 'dominio registrado el 2026-05-17 (RDAP)', en: 'domain registered 2026-05-17 (RDAP)' } },
  clearbid: { year: null, basis: { es: 'WHOIS ANTEL no lo encuentra en su sistema; fecha no disponible', en: 'ANTEL WHOIS does not find it in its system; date unavailable' } },
  tenderis: { year: 2026, basis: { es: 'dominio registrado el 2026-01-16 (RDAP)', en: 'domain registered 2026-01-16 (RDAP)' } },
  licitapro: { year: null, basis: { es: 'WHOIS ANTEL no lo encuentra en su sistema; fecha no disponible', en: 'ANTEL WHOIS does not find it in its system; date unavailable' } },
  licitaya: { year: null, basis: { es: 'WHOIS ANTEL no lo encuentra en su sistema; fecha no disponible', en: 'ANTEL WHOIS does not find it in its system; date unavailable' } },
  dsoluciones: { year: 2024, basis: { es: 'alta 2024-03-07 (WHOIS Dominios UY/ANTEL)', en: 'registered 2024-03-07 (Dominios UY/ANTEL WHOIS)' } },
  alertasuy: { year: null, basis: { es: 'el registro .uy no entregó una fecha', en: 'the .uy registry returned no date' } },
  licitauy: { year: null, basis: { es: 'el registro .uy no entregó una fecha', en: 'the .uy registry returned no date' } },
  licitacionesuy: { year: null, basis: { es: 'el registro .uy no entregó una fecha', en: 'the .uy registry returned no date' } },
  trexia: { year: 2025, basis: { es: 'dominio registrado en 2025 (RDAP)', en: 'domain registered 2025 (RDAP)' } },
  latamcompra: { year: 2015, basis: { es: 'dominio registrado en 2015 (RDAP)', en: 'domain registered 2015 (RDAP)' } },
  b2btenders: { year: 2001, basis: { es: 'dominio activo desde 2001 (Wayback); registro actual 2021', en: 'domain active since 2001 (Wayback); current registration 2021' } },
  licitacionespublica: { year: 2021, basis: { es: 'primer archivo web 2021 (Wayback)', en: 'first web archive 2021 (Wayback)' } },
  ialicitaciones: { year: 2025, basis: { es: 'dominio registrado en 2025 (RDAP)', en: 'domain registered 2025 (RDAP)' } },
  simplecompras: { year: 2026, basis: { es: 'dominio registrado el 2026-02-13 (RDAP)', en: 'domain registered 2026-02-13 (RDAP)' } },
  vigia: { year: null, basis: { es: 'el registro .uy no entregó una fecha', en: 'the .uy registry returned no date' } },
  trendcontrax: { year: null, basis: { es: 'el registro .uy no entregó una fecha', en: 'the .uy registry returned no date' } },
  licitam: { year: 2026, basis: { es: 'dominio registrado el 2026-07-14 (RDAP)', en: 'domain registered 2026-07-14 (RDAP)' } },
  tendios: { year: 2022, basis: { es: 'dominio registrado el 2022-07-18 (RDAP)', en: 'domain registered 2022-07-18 (RDAP)' } },
  licitaia: { year: 2026, basis: { es: 'alta 2026-03-21 (WHOIS Dominios UY/ANTEL)', en: 'registered 2026-03-21 (Dominios UY/ANTEL WHOIS)' } },
}

/** Filas de la matriz objetiva, en orden. */
export interface Dimension { key: string, label: Bi, help?: Bi }
export const DIMENSIONS: Dimension[] = [
  { key: 'entryPaid', label: { es: 'Precio de entrada', en: 'Entry price' }, help: { es: 'Plan pago más barato, en su moneda.', en: 'Cheapest paid plan, in its own currency.' } },
  { key: 'freeTier', label: { es: 'Gratis o prueba', en: 'Free or trial' } },
  { key: 'aiPliego', label: { es: 'IA que lee el pliego', en: 'AI that reads the document' } },
  { key: 'intendencias', label: { es: 'Intendencias', en: 'Departmental governments' }, help: { es: 'El servicio declara que las cubre.', en: 'The service states that it covers them.' } },
  { key: 'outsideArce', label: { es: 'Organismos fuera de ARCE', en: 'Bodies outside ARCE' }, help: { es: 'CND, LATU, MEVIR, Salto Grande y otros que publican sólo en su sitio.', en: 'CND, LATU, MEVIR, Salto Grande and others that publish only on their own site.' } },
  { key: 'emailAlerts', label: { es: 'Alertas por correo', en: 'Email alerts' } },
  { key: 'bidTooling', label: { es: 'Ayuda para armar la oferta', en: 'Help preparing the bid' } },
  { key: 'api', label: { es: 'API', en: 'API' } },
  { key: 'legalAdvisory', label: { es: 'Asesoría jurídica', en: 'Legal advisory' } },
  { key: 'established', label: { es: 'En línea desde', en: 'Online since' }, help: { es: 'Alta del dominio. «s/d»: el registro no dio la fecha.', en: 'Domain registration. “n/a”: the registry gave no date.' } },
]

/** «Qué servicio conviene según lo que necesitás». Cada motivo es un hecho de la ficha, no una opinión. */
export interface GuideNeed { id: string, need: Bi, picks: { providerId: string, why: Bi }[] }
export const GUIDE: GuideNeed[] = [
  {
    id: 'precio',
    need: { es: 'Sólo un aviso por correo, al menor precio', en: 'Just an email notice, at the lowest price' },
    picks: [
      { providerId: 'dsoluciones', why: { es: '$ 250 por mes. Gratis para 1 organismo.', en: '$ 250 a month. Free for 1 agency.' } },
      { providerId: 'alertasuy', why: { es: '$ 300 por mes, con filtro por palabras clave.', en: '$ 300 a month, with keyword filters.' } },
    ],
  },
  {
    id: 'pliego',
    need: { es: 'Que una IA lea el pliego', en: 'AI that reads the tender document' },
    picks: [
      { providerId: 'licitapro', why: { es: 'Desde USD 7 por mes, con créditos.', en: 'From USD 7 a month, with credits.' } },
      { providerId: 'gubly', why: { es: '3 análisis gratis por mes. Sin tope por USD 25 + IVA.', en: '3 free analyses a month. Uncapped for USD 25 + VAT.' } },
      { providerId: 'tenderis', why: { es: 'Análisis sin tope desde USD 35 por mes, para 2 usuarios.', en: 'Uncapped analysis from USD 35 a month, for 2 users.' } },
    ],
  },
  {
    id: 'cobertura',
    need: { es: 'Llamados que no están en Compras Estatales', en: 'Calls that are not on Compras Estatales' },
    picks: [
      { providerId: 'clearbid', why: { es: 'Lee 9 organismos que publican sólo en su página.', en: 'Reads 9 bodies that publish only on their own page.' } },
      { providerId: 'gubly', why: { es: 'Declara CND, MEVIR y convenios marco.', en: 'States CND, MEVIR and framework agreements.' } },
      { providerId: 'tenderis', why: { es: 'CND, LATU, Salto Grande y AFISA, en el plan de USD 119.', en: 'CND, LATU, Salto Grande and AFISA, in the USD 119 plan.' } },
    ],
  },
  {
    id: 'oferta',
    need: { es: 'Que otro arme y presente la oferta', en: 'Someone else to prepare and submit the bid' },
    picks: [
      { providerId: 'licitauy', why: { es: 'Desde USD 100 + IVA por mes, más 1 % a 5 % si te adjudican.', en: 'From USD 100 + VAT a month, plus 1% to 5% if you win.' } },
    ],
  },
  {
    id: 'mercado',
    need: { es: 'Saber a qué precio se adjudica y quién compite', en: 'Awarded prices and who competes' },
    picks: [
      { providerId: 'clearbid', why: { es: 'Sigue competidores. El consejero de precios va en Premium.', en: 'Tracks competitors. The price advisor is in Premium.' } },
      { providerId: 'tenderis', why: { es: 'Muestra a qué precio se viene adjudicando.', en: 'Shows the prices being awarded.' } },
      { providerId: 'simplecompras', why: { es: 'Precios de referencia en cada aviso, por USD 30 por mes.', en: 'Reference prices in every notice, for USD 30 a month.' } },
      { providerId: 'licitacionesuy', why: { es: 'Monitorea competidores. No publica el precio.', en: 'Monitors competitors. It does not publish its price.' } },
    ],
  },
  {
    id: 'paises',
    need: { es: 'Licitar en varios países', en: 'Bidding in several countries' },
    picks: [
      { providerId: 'ialicitaciones', why: { es: 'España, Colombia, México y Uruguay, desde USD 29 por mes.', en: 'Spain, Colombia, Mexico and Uruguay, from USD 29 a month.' } },
      { providerId: 'latamcompra', why: { es: '17 países de América Latina. No publica el precio.', en: '17 Latin American countries. It does not publish its price.' } },
    ],
  },
]

export const METHODOLOGY: Bi = {
  es: `Leímos el sitio oficial de cada servicio el ${VERIFIED_ON.split('-').reverse().join('-')}, con ayuda de un modelo de IA. Simple Compras Públicas, VIGÍA, TrendContrax, Licitam y Tendios se agregaron el 30-12-2026. Lo que un servicio declara sobre su cobertura es su palabra: no la comprobamos. Los precios van en su moneda. Algunos suman IVA y otros cobran por créditos, así que no se comparan peso a peso. Lo no publicado figura como «Consultar». La fecha de alta sale del registro de Dominios UY, de RDAP o de la Wayback Machine. Todos los días un programa abre cada sitio y revisa si responde y si el precio de la ficha sigue publicado. También busca servicios nuevos en Google. Los que encuentra aparecen aparte, con una frase textual de su sitio, hasta que tienen su ficha.`,
  en: `We read each service's official site on ${VERIFIED_ON}, with help from an AI model. Simple Compras Públicas, VIGÍA, TrendContrax, Licitam and Tendios were added on 2026-12-30. What a service states about its coverage is its own word: we did not verify it. Prices are in their own currency. Some add VAT and others charge by credits, so they do not compare one to one. Unpublished prices read “Contact”. The registration date comes from the Dominios UY registry, RDAP or the Wayback Machine. Every day a program opens each site and checks that it responds and that the listed price is still published. It also searches Google for new services. The ones it finds appear separately, with a literal sentence from their site, until they have an entry.`,
}

export const NEUTRALITY: Bi = {
  es: 'No tenemos vínculo comercial ni patrocinio con ninguno de los servicios. Este sitio también publica los llamados abiertos y manda alertas gratis: por eso no está en la tabla. Cada empresa puede pedir una corrección.',
  en: 'We have no commercial ties to or sponsorship from any of the services. This site also publishes open calls and sends free alerts: that is why it is not in the table. Any company may request a correction.',
}
