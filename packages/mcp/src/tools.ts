import type { GastosClient } from './client.js'

export interface ToolDef {
  name: string
  description: string
  inputSchema: {
    type: 'object'
    properties: Record<string, unknown>
    required?: string[]
  }
  run: (client: GastosClient, args: Record<string, any>) => Promise<unknown>
}

const str = { type: 'string' }
const num = { type: 'number' }
const int = { type: 'integer' }
const strArr = { type: 'array', items: { type: 'string' } }

/** The first required argument the caller left out, or undefined when all are present. */
export function missingArgument(tool: ToolDef, args: Record<string, unknown>): string | undefined {
  return tool.inputSchema.required?.find(name => args[name] === undefined || args[name] === null || args[name] === '')
}

/** The source writes local time with a `Z` suffix. A model that trusts the `Z` announces the deadline 3 hours early. */
const LOCAL_TIME = 'Dates of the source (date, publishDate, tenderPeriod) are Uruguay local time even though they end in Z: 10:00:00.000Z means 10:00 in Montevideo. Do not convert them.'

// Read tools work with any key (or none); account tools need a write-scoped key.
export const tools: ToolDef[] = [
  {
    name: 'search_tenders',
    description: 'Search live government tenders (llamados / open calls) currently receiving offers. Filter by keyword, SICE category id, buyer id and status. ' + LOCAL_TIME,
    inputSchema: {
      type: 'object',
      properties: {
        q: { ...str, description: 'Free-text keyword.' },
        category: { ...strArr, description: 'SICE/OCDS classification ids.' },
        buyer: { ...strArr, description: 'Buyer ids.' },
        status: { ...strArr, description: 'open | clarification | amended | all.' },
        limit: { ...int, description: '1–50, default 24.' },
        sort: { type: 'string', enum: ['deadline', 'newest'] },
      },
    },
    run: (c, a) => c.get('/api/open-calls', a),
  },
  {
    name: 'get_tender',
    description: 'Get one open tender by its compraId. ' + LOCAL_TIME,
    inputSchema: { type: 'object', properties: { compraId: str }, required: ['compraId'] },
    run: (c, a) => c.get(`/api/open-calls/${encodeURIComponent(a.compraId)}`),
  },
  {
    name: 'get_tender_summary',
    description: 'Get the AI summary of a tender pliego (objeto, requirements, deadlines, guarantees). Advisory only.',
    inputSchema: { type: 'object', properties: { compraId: str }, required: ['compraId'] },
    run: (c, a) => c.get(`/api/open-calls/${encodeURIComponent(a.compraId)}/summary`),
  },
  {
    name: 'get_tender_benchmarks',
    description: 'Get historical award-price percentiles per rubro for the items in a tender.',
    inputSchema: { type: 'object', properties: { compraId: str }, required: ['compraId'] },
    run: (c, a) => c.get(`/api/open-calls/${encodeURIComponent(a.compraId)}/benchmarks`),
  },
  {
    name: 'list_contracts',
    description: 'List/search contracts (OCDS releases). By default it leaves out amendments, because an amendment repeats the amount of its award. Filter by text, year, buyer, supplier, amount range (UYU), currency and procedure. Prefer the id filters: they are exact.',
    inputSchema: {
      type: 'object',
      properties: {
        search: str,
        year: int,
        buyerIds: { ...strArr, description: 'Buyer ids, e.g. 3-33.' },
        buyers: { ...strArr, description: 'Buyer names, exactly as published. Use buyerIds when you have the id.' },
        supplierIds: { ...strArr, description: 'Suppliers by 12-digit RUT, e.g. 210002980010. The RUT covers every spelling of the id; a full id such as R/210002980010 returns only the records with that spelling.' },
        procurementMethodDetails: { ...strArr, description: 'Procedure name, exact: Compra Directa, Compra por Excepción, Licitación Abreviada, Licitación Pública, Concurso de Precios.' },
        currency: strArr,
        tag: { ...strArr, description: 'Stage: award, tender, awardUpdate (amendment). Default: award and tender.' },
        amountFrom: num,
        amountTo: num,
        limit: { ...int, description: '1–50, default 25.' },
        sortBy: { type: 'string', enum: ['date', 'amount', 'relevance'] },
      },
    },
    run: (c, a) => c.get('/api/contracts', { tag: ['award', 'tender'], ...a }),
  },
  {
    name: 'get_contract',
    description: 'Get one contract by its OCDS release id, ocid or Mongo _id.',
    inputSchema: { type: 'object', properties: { id: str }, required: ['id'] },
    run: (c, a) => c.get(`/api/contracts/${encodeURIComponent(a.id)}`),
  },
  {
    name: 'get_supplier',
    description: 'Get a supplier profile (RUT-based id) plus recent contracts.',
    inputSchema: { type: 'object', properties: { id: str }, required: ['id'] },
    run: (c, a) => c.get(`/api/suppliers/${encodeURIComponent(a.id)}`),
  },
  {
    name: 'get_buyer',
    description: 'Get a buyer (government entity) profile: total spending, number of awards and suppliers, years and the first and last award dates.',
    inputSchema: { type: 'object', properties: { id: str }, required: ['id'] },
    run: (c, a) => c.get(`/api/buyers/${encodeURIComponent(a.id)}`),
  },
  {
    name: 'list_anomalies',
    description: 'List detected price/supplier anomalies. Filter by type and severity.',
    inputSchema: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: ['price_spike', 'unusual_supplier', 'high_frequency', 'suspicious_amount', 'outlier_quantity'] },
        severity: { type: 'string', enum: ['low', 'medium', 'high', 'critical'] },
        limit: int,
      },
    },
    run: (c, a) => c.get('/api/analytics/anomalies', a),
  },
  {
    name: 'get_provider_anomalies',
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
    description: 'Government spending distribution by category.',
    inputSchema: { type: 'object', properties: { year: int, limit: int } },
    run: (c, a) => c.get('/api/analytics/category-distribution', a),
  },
  {
    name: 'list_my_watches',
    description: 'List the alerts (watches) on the authenticated account. Requires a write-scoped API key.',
    inputSchema: { type: 'object', properties: {} },
    run: c => c.get('/api/watches'),
  },
  {
    name: 'create_watch',
    description: 'Create an alert (watch) on the authenticated account. Requires a write-scoped API key. categories (SICE ids) and keywords are OR-triggers; buyers and value range are AND-refinements.',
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
    description: 'List the bookmarked calls on the authenticated account. Requires a write-scoped API key.',
    inputSchema: { type: 'object', properties: {} },
    run: c => c.get('/api/saved-calls'),
  },
  {
    name: 'get_calendar',
    description: 'Upcoming tender deadlines for the authenticated account (saved calls + calls matching active alerts). Requires a write-scoped API key. ' + LOCAL_TIME,
    inputSchema: { type: 'object', properties: {} },
    run: c => c.get('/api/calendar'),
  },
]
