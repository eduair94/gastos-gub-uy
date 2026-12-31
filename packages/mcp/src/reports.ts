/**
 * Los informes ya calculados del sitio: una dirección de la API para cada uno.
 *
 * Van juntos en la herramienta `get_report`. Con una herramienta por informe, la lista ocupa más
 * contexto que la respuesta.
 */
export interface ReportDef {
  path: string
  about: string
  /** Los filtros que esa dirección acepta. */
  params?: string[]
}

export const REPORTS: Record<string, ReportDef> = {
  headline_metrics: { path: '/api/dashboard/metrics', about: 'headline counts of the site' },
  today: { path: '/api/agenda', about: 'what was registered today, exchange rate and press of the day' },
  spending_by_group: { path: '/api/analytics/organism-groups', about: 'spending by group of public bodies: ministries, state companies, departmental governments' },
  spending_by_department: { path: '/api/analytics/intendencias', about: 'the 19 departmental governments compared' },
  spending_by_party: { path: '/api/analytics/party-comparison', about: 'departmental spending by governing party; read the coverage next to each figure' },
  spending_by_supplier_type: { path: '/api/analytics/supplier-types', about: 'spending by type of supplier' },
  public_accounts: { path: '/api/analytics/public-accounts', about: 'income and total expense of the State since 1999 (Ministry of Economy) and the share this site sees' },
  court_rulings: { path: '/api/analytics/sentencias', about: 'what the State pays for lost lawsuits', params: ['year', 'category', 'organismo', 'sortBy', 'page', 'limit'] },
  competition: { path: '/api/analytics/competencia', about: 'bidders per purchase and share with a single bidder, by public body', params: ['search', 'sortBy', 'page', 'limit'] },
  integrity_signals: { path: '/api/analytics/integrity-signals', about: 'five management indicators per public body' },
  audit_court: { path: '/api/analytics/tribunal-cuentas', about: 'resolutions of the Tribunal de Cuentas; the site cannot say the outcome, only the PDF does', params: ['search', 'page', 'limit'] },
  consumer_sanctions: { path: '/api/analytics/sanciones', about: 'suppliers sanctioned by the consumer protection agency (UDECO) that sell to the State', params: ['search', 'rut', 'tipo', 'sortBy', 'page', 'limit'] },
  undeclared_officials: { path: '/api/analytics/omisos', about: 'officials listed by JUTEP for not filing their sworn declaration', params: ['search', 'organismo', 'sinceYear', 'page', 'limit'] },
  load_errors: { path: '/api/analytics/provider-load-errors', about: 'suppliers with official records that carry impossible data', params: ['page', 'limit'] },
  state_messages: { path: '/api/analytics/mensajes', about: 'spending on messages and mailings' },
  advertising: { path: '/api/pauta', about: 'official advertising: outlets, buyers and formats' },
  industrial_registry: { path: '/api/analytics/dei-signals', about: 'suppliers crossed with the industrial registry (DEI): micro firms with big contracts' },
  portal_coverage: { path: '/api/analytics/portal-coverage', about: 'from when each kind of record is complete' },
  exchange_rates: { path: '/api/rates', about: 'monthly US dollar and UI values used to convert amounts' },
  youtube_channels: { path: '/api/canales-youtube', about: 'latest videos of the Uruguayan channels in the directory' },
}

export const PUBLICATIONS = {
  cases: { list: '/api/casos', one: '/api/casos', params: ['q', 'theme', 'page', 'limit'], rename: { limit: 'perPage' } as Record<string, string>, about: 'case files on questioned public spending, by theme' },
  curros: { list: '/api/curros', one: '/api/curros', params: [], rename: {}, about: 'cases with a court or press record, crossed with official data' },
  compilations: { list: '/api/recopilatorios', one: '/api/recopilatorios', params: [], rename: {}, about: 'spending grouped by event' },
  daily_notes: { list: '/api/investigaciones/diario', one: '/api/investigaciones/diario', params: ['page', 'limit'], rename: {}, about: 'one measured finding per day' },
  newsletter: { list: '/api/blog', one: '/api/blog', params: ['page', 'limit'], rename: {}, about: 'weekly and daily summaries of new spending' },
  parliament: { list: '/api/parlamento', one: '/api/parlamento', params: ['chamber', 'page', 'limit'], rename: {}, about: 'each session of Parliament: topics, votes and video' },
  trackings: { list: '/api/seguimientos', one: '/api/seguimientos', params: ['page', 'limit'], rename: {}, about: 'political topics the site follows: the official text, a dated timeline of votes and headlines, and what is still unknown' },
  unanswered_requests: { list: '/api/info-requests/notes', one: '/api/info-requests/notes', params: [], rename: {}, about: 'information requests that a public body did not answer in time' },
} as const satisfies Record<string, { list: string, one: string, params: readonly string[], rename: Record<string, string>, about: string }>

export type PublicationKind = keyof typeof PUBLICATIONS
