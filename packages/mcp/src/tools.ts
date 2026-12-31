import type { SiteApi } from './api.js'
import { apiReads, matchRead } from './endpoints.js'
import { PUBLICATIONS, type PublicationKind, REPORTS } from './reports.js'

export interface ToolDef {
  name: string
  /** Qué se ve en el paso del chat mientras corre. */
  title: string
  description: string
  inputSchema: {
    type: 'object'
    properties: Record<string, unknown>
    required?: string[]
  }
  /** `account` lee la cuenta de quien pregunta. `write` la cambia y exige una clave con ese permiso. */
  access?: 'account' | 'write'
  /** Entra en la lista corta, la que recibe un modelo con poco contexto. */
  core?: true
  run: (api: SiteApi, args: Record<string, any>) => Promise<unknown>
}

const str = { type: 'string' }
const num = { type: 'number' }
const int = { type: 'integer' }
const strArr = { type: 'array', items: { type: 'string' } }

/** The first required argument the caller left out, or undefined when all are present. */
export function missingArgument(tool: ToolDef, args: Record<string, unknown>): string | undefined {
  return tool.inputSchema.required?.find(name => args[name] === undefined || args[name] === null || args[name] === '')
}

/** Los nombres con que se pide un texto a buscar. Un modelo los confunde entre herramientas. */
const SEARCH_NAMES = ['q', 'search', 'query']

/**
 * Los argumentos con el nombre que usa esta herramienta, y los que no existen.
 * La API ignora un filtro desconocido: el total de TODO parecería el del filtro.
 */
export function readArguments(tool: ToolDef, args: Record<string, unknown>): { input: Record<string, unknown>, unknown: string[] } {
  const known = Object.keys(tool.inputSchema.properties)
  const text = known.find(name => SEARCH_NAMES.includes(name))
  const input: Record<string, unknown> = {}
  const unknown: string[] = []
  for (const [name, value] of Object.entries(args)) {
    if (known.includes(name)) input[name] = value
    else if (text && SEARCH_NAMES.includes(name) && args[text] === undefined) input[text] = value
    else if (value !== undefined && value !== null && value !== '') unknown.push(name)
  }
  return { input, unknown }
}

/** The source writes local time with a `Z` suffix. A model that trusts the `Z` announces the deadline 3 hours early. */
const LOCAL_TIME = 'Dates of the source (date, publishDate, tenderPeriod) are Uruguay local time even though they end in Z: 10:00:00.000Z means 10:00 in Montevideo. Do not convert them.'

const page = { ...int, description: 'Page number, from 1.' }
const limit = { ...int, description: 'Items per page.' }

/** Los argumentos que esa dirección acepta. Uno que no existe se avisa: la API lo ignoraría en silencio. */
function pick(name: string, args: Record<string, unknown>, accepted: readonly string[], rename: Record<string, string> = {}): Record<string, unknown> {
  const sent = Object.entries(args).filter(([, value]) => value !== undefined && value !== null && value !== '')
  const extra = sent.map(([key]) => key).filter(key => !accepted.includes(key))
  if (extra.length) {
    throw new Error(`"${name}" does not accept ${extra.join(', ')}. It accepts: ${accepted.join(', ') || 'no filters'}.`)
  }
  return Object.fromEntries(sent.map(([key, value]) => [rename[key] ?? key, value]))
}

function known<T>(map: Record<string, T>, key: unknown, what: string): T {
  const found = Object.hasOwn(map, String(key)) ? map[String(key)] : undefined
  if (!found) throw new Error(`Unknown ${what} "${key}". Use one of: ${Object.keys(map).join(', ')}.`)
  return found
}

const menu = (map: Record<string, { about: string, params?: readonly string[] | undefined }>) => Object.entries(map)
  .map(([key, { about, params }]) => `${key}: ${about}${params?.length ? ` [${params.join(', ')}]` : ''}`).join('; ')

// Read tools work with any key (or none); account tools need the web session or a key.
export const tools: ToolDef[] = [
  {
    name: 'search',
    title: 'Search contracts, suppliers and public bodies',
    core: true,
    description: 'Start here when you have a name. Searches contracts, suppliers and public bodies (buyers) at the same time and returns their ids. A supplier can be searched by its 12-digit RUT.',
    inputSchema: {
      type: 'object',
      properties: {
        q: { ...str, description: 'Name, RUT, product or procedure number, e.g. "Licitación Pública 5/2021".' },
        type: { type: 'string', enum: ['all', 'contracts', 'suppliers', 'buyers'] },
        limit,
      },
      required: ['q'],
    },
    run: (c, a) => c.get('/api/search', a),
  },
  {
    name: 'search_site',
    title: 'Search the written pages',
    core: true,
    description: 'Searches everything the site has written: pages, investigations, case files, daily notes, compilations and Parliament sessions. Returns the title, a summary and the path. Read a page with read_page, and a publication with get_publication.',
    inputSchema: {
      type: 'object',
      properties: { q: { ...str, description: 'Words in Spanish.' }, limit },
      required: ['q'],
    },
    run: (c, a) => c.get('/api/site/search', a),
  },
  {
    name: 'read_page',
    title: 'Read a page of the site',
    core: true,
    description: 'Reads one written page of the site as text: method, investigations, comparisons, about, privacy. Take the path from search_site. A long page comes in parts.',
    inputSchema: {
      type: 'object',
      properties: { path: { ...str, description: 'e.g. /investigaciones/sunca' }, part: { ...int, description: 'From 1.' } },
      required: ['path'],
    },
    run: (c, a) => c.get('/api/site/page', a),
  },
  {
    name: 'contract_stats',
    title: 'Add up contracts',
    core: true,
    description: 'Count, total, median, spending per year, top buyers and top suppliers for a set of contracts. Use it for every "how much" question: never add up list_contracts yourself. Also for "who sells most to this body" (buyerIds) and "who buys most from this supplier" (supplierIds). Every amount is already converted to UYU, whatever the original currency; `currencies` only counts contracts by original currency.',
    inputSchema: {
      type: 'object',
      properties: {
        search: { ...str, description: 'Words in the contract, e.g. ambulancia.' },
        year: { ...int, description: 'One year of publication.' },
        yearFrom: int,
        yearTo: int,
        buyerIds: { ...strArr, description: 'Buyer ids, e.g. 3-33.' },
        supplierIds: { ...strArr, description: 'Suppliers by 12-digit RUT.' },
        categoryId: { ...strArr, description: 'SICE article codes, from list_products.' },
        amountFrom: num,
        amountTo: num,
      },
    },
    run: (c, a) => c.get('/api/contracts/stats', a),
  },
  {
    name: 'search_tenders',
    title: 'Search open calls',
    core: true,
    description: 'Search live government tenders (llamados / open calls) currently receiving offers. Filter by keyword, SICE category id, buyer id and status. ' + LOCAL_TIME,
    inputSchema: {
      type: 'object',
      properties: {
        q: { ...str, description: 'Free-text keyword.' },
        category: { ...strArr, description: 'SICE/OCDS classification ids.' },
        buyer: { ...strArr, description: 'Buyer ids.' },
        status: { ...strArr, description: 'open | clarification | amended | all.' },
        page,
        limit: { ...int, description: '1–50, default 24.' },
        sort: { type: 'string', enum: ['deadline', 'newest'] },
      },
    },
    run: (c, a) => c.get('/api/open-calls', a),
  },
  {
    name: 'get_tender',
    title: 'Read an open call',
    description: 'Get one open tender by its compraId. ' + LOCAL_TIME,
    inputSchema: { type: 'object', properties: { compraId: str }, required: ['compraId'] },
    run: (c, a) => c.get(`/api/open-calls/${encodeURIComponent(a.compraId)}`),
  },
  {
    name: 'get_tender_summary',
    title: 'Read the summary of a call',
    description: 'Get the AI summary of a tender pliego (objeto, requirements, deadlines, guarantees). Advisory only.',
    inputSchema: { type: 'object', properties: { compraId: str }, required: ['compraId'] },
    run: (c, a) => c.get(`/api/open-calls/${encodeURIComponent(a.compraId)}/summary`),
  },
  {
    name: 'get_tender_benchmarks',
    title: 'Compare the prices of a call',
    description: 'Get historical award-price percentiles per rubro for the items in a tender.',
    inputSchema: { type: 'object', properties: { compraId: str }, required: ['compraId'] },
    run: (c, a) => c.get(`/api/open-calls/${encodeURIComponent(a.compraId)}/benchmarks`),
  },
  {
    name: 'list_contracts',
    title: 'Search contracts',
    core: true,
    description: 'List/search contracts (OCDS releases). By default it leaves out amendments, because an amendment repeats the amount of its award. Filter by text, year, buyer, supplier, amount range (UYU), currency and procedure. Prefer the id filters: they are exact.',
    inputSchema: {
      type: 'object',
      properties: {
        search: str,
        year: int,
        yearFrom: int,
        yearTo: int,
        buyerIds: { ...strArr, description: 'Buyer ids, e.g. 3-33.' },
        buyers: { ...strArr, description: 'Buyer names, exactly as published. Use buyerIds when you have the id.' },
        supplierIds: { ...strArr, description: 'Suppliers by 12-digit RUT, e.g. 210002980010. The RUT covers every spelling of the id; a full id such as R/210002980010 returns only the records with that spelling.' },
        procurementMethodDetails: { ...strArr, description: 'Procedure name, exact: Compra Directa, Compra por Excepción, Licitación Abreviada, Licitación Pública, Concurso de Precios.' },
        currency: strArr,
        categoryId: { ...strArr, description: 'SICE article codes, from list_products.' },
        tag: { ...strArr, description: 'Stage: award, tender, awardUpdate (amendment). Default: award and tender.' },
        amountFrom: num,
        amountTo: num,
        page,
        limit: { ...int, description: '1–50, default 25.' },
        sortBy: { type: 'string', enum: ['date', 'amount', 'relevance'] },
        sortOrder: { type: 'string', enum: ['desc', 'asc'] },
      },
    },
    run: (c, a) => c.get('/api/contracts', { tag: ['award', 'tender'], ...a }),
  },
  {
    name: 'get_contract',
    title: 'Read a contract',
    core: true,
    description: 'Get one contract by its OCDS release id, ocid or Mongo _id.',
    inputSchema: { type: 'object', properties: { id: str }, required: ['id'] },
    run: (c, a) => c.get(`/api/contracts/${encodeURIComponent(a.id)}`),
  },
  {
    name: 'get_supplier',
    title: 'Read a supplier',
    core: true,
    description: 'Get a supplier profile (RUT-based id) plus recent contracts.',
    inputSchema: { type: 'object', properties: { id: str }, required: ['id'] },
    run: (c, a) => c.get(`/api/suppliers/${encodeURIComponent(a.id)}`),
  },
  {
    name: 'get_buyer',
    title: 'Read a public body',
    core: true,
    description: 'Get a buyer (government entity) profile: total spending, number of awards and suppliers, years and the first and last award dates.',
    inputSchema: { type: 'object', properties: { id: str }, required: ['id'] },
    run: (c, a) => c.get(`/api/buyers/${encodeURIComponent(a.id)}`),
  },
  {
    name: 'list_anomalies',
    title: 'Search price alerts',
    core: true,
    description: 'Contracts that depart from the usual price, supplier or quantity. An alert is not an accusation: say what an official explanation would be, when aiVerdict gives one.',
    inputSchema: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: ['price_spike', 'unusual_supplier', 'high_frequency', 'suspicious_amount', 'outlier_quantity'] },
        severity: { type: 'string', enum: ['low', 'medium', 'high', 'critical'] },
        year: int,
        buyer: { ...str, description: 'Buyer name.' },
        supplier: { ...str, description: 'Supplier name.' },
        product: { ...str, description: 'Words of the article.' },
        page,
        limit,
      },
    },
    run: (c, a) => c.get('/api/analytics/anomalies', a),
  },
  {
    name: 'get_provider_anomalies',
    title: 'Rank suppliers by alerts',
    description: 'Providers ranked by concentration of unexplained anomaly flags (overprice, captive-buyer signal).',
    inputSchema: {
      type: 'object',
      properties: {
        limit: int,
        sortBy: { type: 'string', enum: ['flagCount', 'overprice', 'worstZ'] },
      },
    },
    run: (c, a) => c.get('/api/analytics/provider-anomalies', a),
  },
  {
    name: 'get_category_distribution',
    title: 'Spending by category',
    description: 'Government spending distribution by category.',
    inputSchema: { type: 'object', properties: { year: int, limit: int } },
    run: (c, a) => c.get('/api/analytics/category-distribution', a),
  },
  {
    name: 'get_tender_estimate',
    title: 'Estimate the price of a call',
    description: 'Estimated total for an open tender, from past award prices of the same articles.',
    inputSchema: { type: 'object', properties: { compraId: str }, required: ['compraId'] },
    run: (c, a) => c.get(`/api/open-calls/${encodeURIComponent(a.compraId)}/estimate`),
  },
  {
    name: 'get_tender_recent_awards',
    title: 'See who won this before',
    description: 'Who won recent purchases of the same articles as an open tender, and at what price.',
    inputSchema: { type: 'object', properties: { compraId: str }, required: ['compraId'] },
    run: (c, a) => c.get(`/api/open-calls/${encodeURIComponent(a.compraId)}/recent-awards`),
  },
  {
    name: 'list_expected_purchases',
    title: 'Look at the purchases that are coming',
    description: 'Purchases that a public body is expected to call soon, from its annual plan and from recurrence.',
    inputSchema: {
      type: 'object',
      properties: {
        buyer: { ...str, description: 'Buyer id.' },
        buyerText: { ...str, description: 'Words of the buyer name.' },
        rubroText: { ...str, description: 'Words of the article category.' },
        before: { ...str, description: 'Expected before this date, YYYY-MM-DD.' },
        limit,
      },
    },
    run: (c, a) => c.get('/api/analytics/anticipacion', a),
  },
  {
    name: 'list_suppliers',
    title: 'Rank suppliers',
    description: 'Suppliers of the State with their total and number of contracts. The totals add every year at nominal pesos.',
    inputSchema: {
      type: 'object',
      properties: { search: str, sortBy: { type: 'string', enum: ['totalValue', 'totalContracts', 'name'] }, sortOrder: { type: 'string', enum: ['desc', 'asc'] }, page, limit },
    },
    run: (c, a) => c.get('/api/suppliers', a),
  },
  {
    name: 'get_supplier_competition',
    title: 'See who a supplier competes with',
    description: 'How many bidders a supplier faced, its win rate and its usual rivals.',
    inputSchema: { type: 'object', properties: { id: { ...str, description: 'Supplier id or 12-digit RUT.' } }, required: ['id'] },
    run: (c, a) => c.get(`/api/suppliers/${encodeURIComponent(a.id)}/competencia`),
  },
  {
    name: 'list_buyers',
    title: 'Rank public bodies',
    description: 'Public bodies with their spending, contracts and suppliers.',
    inputSchema: {
      type: 'object',
      properties: { search: str, sortBy: { type: 'string', enum: ['totalSpending', 'totalContracts', 'name'] }, sortOrder: { type: 'string', enum: ['desc', 'asc'] }, page, limit },
    },
    run: (c, a) => c.get('/api/buyers', a),
  },
  {
    name: 'get_buyer_news',
    title: 'Read the press on a public body',
    description: 'Recent press and official news about a public body.',
    inputSchema: { type: 'object', properties: { id: { ...str, description: 'Buyer id.' } }, required: ['id'] },
    run: (c, a) => c.get(`/api/buyers/${encodeURIComponent(a.id)}/news`),
  },
  {
    name: 'get_buyer_audits',
    title: 'Read the audit resolutions on a public body',
    description: 'Resolutions of the Tribunal de Cuentas about a public body. The outcome is only in the linked PDF: never say that the court objected.',
    inputSchema: { type: 'object', properties: { id: { ...str, description: 'Buyer id.' } }, required: ['id'] },
    run: (c, a) => c.get(`/api/buyers/${encodeURIComponent(a.id)}/tcr`),
  },
  {
    name: 'get_anomaly',
    title: 'Read a price alert',
    description: 'One alert with its context: the usual price range, the contract and the reason.',
    inputSchema: { type: 'object', properties: { id: { ...str, description: 'The id from list_anomalies.' } }, required: ['id'] },
    run: (c, a) => c.get(`/api/analytics/anomalies/${encodeURIComponent(a.id)}`),
  },
  {
    name: 'top_buyers',
    title: 'Who spends most',
    description: 'Public bodies that spend most, in one year or in all. For the buyers of one supplier or one subject use contract_stats.',
    inputSchema: { type: 'object', properties: { year: int, limit } },
    run: (c, a) => c.get('/api/analytics/top-buyers', a),
  },
  {
    name: 'top_suppliers',
    title: 'Who is paid most',
    description: 'Suppliers that are paid most by the whole State, in one year or in all. For the suppliers of one public body or one subject use contract_stats.',
    inputSchema: { type: 'object', properties: { year: int, limit } },
    run: (c, a) => c.get('/api/analytics/top-suppliers', a),
  },
  {
    name: 'get_spending_trend',
    title: 'Look at spending over the years',
    core: true,
    description: 'Spending per year since 2002: nominal, real (UI) and US dollars, coverage and share of GDP. With a year, its detail: what changed, top buyers and categories. Use realUyu to compare years.',
    inputSchema: { type: 'object', properties: { year: int } },
    run: (c, a) => c.get(a.year ? `/api/analytics/spending-trend/${encodeURIComponent(a.year)}` : '/api/analytics/spending-trend'),
  },
  {
    name: 'list_products',
    title: 'Search what the State buys',
    description: 'Articles and services the State buys, by SICE code: spending, contracts, buyers and suppliers.',
    inputSchema: {
      type: 'object',
      properties: { search: { ...str, description: 'Words of the article.' }, codes: { ...strArr, description: 'SICE codes.' }, page, limit },
    },
    run: (c, a) => c.get('/api/analytics/products', a),
  },
  {
    name: 'get_product',
    title: 'Read the prices of an article',
    description: 'One article by its SICE code: usual price, range, top buyers and suppliers.',
    inputSchema: { type: 'object', properties: { code: str }, required: ['code'] },
    run: (c, a) => c.get(`/api/analytics/products/${encodeURIComponent(a.code)}`),
  },
  {
    name: 'find_supplier_contacts',
    title: 'Look for supplier contacts',
    description: 'Business contact data of State suppliers: email, phone, website, address and activity.',
    inputSchema: {
      type: 'object',
      properties: { search: { ...str, description: 'Name or RUT.' }, page, limit },
    },
    run: (c, a) => c.get('/api/contacts', a),
  },
  {
    name: 'find_buyer_contacts',
    title: 'Look for contacts in public bodies',
    description: 'Purchasing office contacts of the public bodies, as published in their calls.',
    inputSchema: {
      type: 'object',
      properties: { search: { ...str, description: 'Name of the public body.' }, page, limit },
    },
    run: (c, a) => c.get('/api/contactos', a),
  },
  {
    name: 'get_topic_spending',
    title: 'Look at spending on a topic',
    description: 'Spending on a topic defined by a public list of terms: total, bodies, suppliers, parties and the method. Topic available: genero.',
    inputSchema: { type: 'object', properties: { topic: { ...str, description: 'e.g. genero' } }, required: ['topic'] },
    run: (c, a) => c.get(`/api/analytics/topics/${encodeURIComponent(a.topic)}`),
  },
  {
    name: 'get_report',
    title: 'Read a report',
    core: true,
    description: `Reads one precomputed report. The filters a report accepts are in brackets. ${menu(REPORTS)}.`,
    inputSchema: {
      type: 'object',
      properties: {
        report: { type: 'string', enum: Object.keys(REPORTS) },
        search: str,
        year: int,
        category: str,
        organismo: str,
        rut: str,
        tipo: str,
        sinceYear: int,
        sortBy: str,
        page,
        limit,
      },
      required: ['report'],
    },
    run: (c, { report, ...args }) => {
      const def = known(REPORTS, report, 'report')
      return c.get(def.path, pick(report, args, def.params ?? []))
    },
  },
  {
    name: 'list_publications',
    title: 'Look through the publications',
    description: `Lists what the site publishes. The filters are in brackets. ${menu(PUBLICATIONS)}.`,
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: Object.keys(PUBLICATIONS) },
        q: { ...str, description: 'Only for cases.' },
        theme: { ...str, description: 'Only for cases: theme key from the answer.' },
        chamber: { type: 'string', enum: ['senadores', 'representantes', 'asamblea'], description: 'Only for parliament.' },
        page,
        limit,
      },
      required: ['kind'],
    },
    run: (c, { kind, ...args }) => {
      const def = known(PUBLICATIONS, kind, 'kind')
      return c.get(def.list, pick(kind, args, def.params, def.rename))
    },
  },
  {
    name: 'get_publication',
    title: 'Read a publication',
    core: true,
    description: 'Reads one publication in full: a case file, a curro, a compilation, a daily note, a newsletter issue, a session of Parliament or an unanswered request.',
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: Object.keys(PUBLICATIONS) },
        id: { ...str, description: 'The slug. For parliament, the videoId.' },
      },
      required: ['kind', 'id'],
    },
    run: (c, a) => c.get(`${known(PUBLICATIONS, a.kind as PublicationKind, 'kind').one}/${encodeURIComponent(a.id)}`),
  },
  {
    name: 'search_transcript',
    title: 'Search what was said in a session',
    description: 'Finds words in the automatic transcript of one session of Parliament and returns each passage with its second in the video. The transcript mishears names and figures: quote it with the link to the video.',
    inputSchema: {
      type: 'object',
      properties: { videoId: { ...str, description: 'From list_publications, kind parliament.' }, q: { ...str, description: 'One or a few words in Spanish.' } },
      required: ['videoId', 'q'],
    },
    run: (c, a) => c.get(`/api/parlamento/${encodeURIComponent(a.videoId)}/transcripcion`, { q: a.q }),
  },
  {
    name: 'search_press',
    title: 'Search Uruguayan headlines',
    description: 'Searches headlines of 13 Uruguayan outlets and of the Presidency, newest first: outlet, date and link, never the article. Nobody verified them: attribute each one to its outlet and link it. The archive starts on 2026-12-31. For what Parliament voted use list_publications, kind parliament.',
    inputSchema: {
      type: 'object',
      properties: {
        q: { ...str, description: 'Words of the headline in Spanish. All of them must appear, so send two or three.' },
        medio: { ...str, description: 'Outlet ids joined by commas: el-pais, el-observador, la-diaria, montevideo-portal, busqueda, brecha, caras-y-caretas, subrayado, telenoche, telemundo, el-telegrafo, el-pueblo, en-perspectiva, presidencia.' },
        tipo: { type: 'string', enum: ['prensa', 'oficial'], description: 'oficial: the Presidency about itself.' },
        politica: { type: 'string', enum: ['1'], description: '1: only Uruguayan politics.' },
        desde: { ...str, description: 'YYYY-MM-DD' },
        hasta: { ...str, description: 'YYYY-MM-DD, included.' },
        page,
        limit,
      },
    },
    run: (c, a) => c.get('/api/prensa', a),
  },
  {
    name: 'list_endpoints',
    title: 'Look at the public API',
    description: 'Lists every public read of the API with its parameters. Use it when no other tool answers, then call_endpoint.',
    inputSchema: {
      type: 'object',
      properties: { q: { ...str, description: 'Word in the path or in the summary, in English or Spanish.' } },
    },
    run: async (c, a) => apiReads(await c.get('/openapi.json'), a.q),
  },
  {
    name: 'call_endpoint',
    title: 'Read the public API',
    core: true,
    description: 'Reads any public endpoint listed by list_endpoints. Only GET, only public data.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { ...str, description: 'With its values in place, e.g. /api/buyers/3-33/news' },
        params: { type: 'object', description: 'Query parameters by name.', additionalProperties: true },
      },
      required: ['path'],
    },
    run: async (c, a) => {
      const read = matchRead(await c.get('/openapi.json'), String(a.path))
      return c.get(read.path, pick(read.path, { ...read.query, ...(a.params ?? {}) }, read.params))
    },
  },
  {
    name: 'list_my_watches',
    title: 'Read your alerts',
    access: 'account',
    description: 'List the alerts (watches) on the authenticated account. Needs the web session or an API key.',
    inputSchema: { type: 'object', properties: {} },
    run: c => c.get('/api/watches'),
  },
  {
    name: 'create_watch',
    title: 'Create an alert',
    access: 'write',
    description: 'Create an alert (watch) on the authenticated account. Requires an API key with the write scope. categories (SICE ids) and keywords are OR-triggers; buyers and value range are AND-refinements.',
    inputSchema: {
      type: 'object',
      properties: {
        name: str,
        categories: strArr,
        keywords: strArr,
        keywordMode: { type: 'string', enum: ['any', 'all'] },
        buyers: strArr,
        minValue: num,
        maxValue: num,
      },
      required: ['name'],
    },
    run: (c, a) => c.post('/api/watches', a),
  },
  {
    name: 'list_saved_calls',
    title: 'Read your saved calls',
    access: 'account',
    description: 'List the bookmarked calls on the authenticated account. Needs the web session or an API key.',
    inputSchema: { type: 'object', properties: {} },
    run: c => c.get('/api/saved-calls'),
  },
  {
    name: 'get_calendar',
    title: 'Read your deadlines',
    access: 'account',
    description: 'Upcoming tender deadlines for the authenticated account (saved calls + calls matching active alerts). Needs the web session or an API key. ' + LOCAL_TIME,
    inputSchema: { type: 'object', properties: {} },
    run: c => c.get('/api/calendar'),
  },
]
