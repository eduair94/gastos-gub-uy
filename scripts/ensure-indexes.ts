#!/usr/bin/env tsx

/**
 * Idempotent, resumable index migration for the advanced-filter work.
 *
 * This runs against a LIVE ~2.1M-document `releases` collection, so:
 *   - every build is issued with `{ background: true }`;
 *   - anything that already exists is skipped, making the script safe to
 *     re-run after a crash, a timeout, or a partial run;
 *   - nothing is ever dropped. Redundant indexes are only *reported*.
 *
 * Usage:
 *   npx tsx scripts/ensure-indexes.ts --dry-run   # print the plan, touch nothing
 *   npx tsx scripts/ensure-indexes.ts             # actually build
 */

import { config } from 'dotenv'
import { MongoClient } from 'mongodb'
import type { Db, IndexDirection } from 'mongodb'
import { TenderForecastModel } from '../shared/models'

config({ quiet: true })

const MONGO_URI = process.env.MONGODB_URI || process.env.MONGO_URI
const DB_NAME = 'gastos_gub'
const COLLECTION = 'releases'

/** A compound index key, kept as ordered entries because field order is
 *  load-bearing in MongoDB compound indexes. */
type IndexKey = Record<string, IndexDirection>

interface IndexSpec {
  name: string
  key: IndexKey
  /** Why this index exists — printed in the plan so a reviewer can judge it. */
  rationale: string
  unique?: true
}

/**
 * The advanced filters combine year + buyer + supplier + amount + status +
 * method + currency, and always sort by `date` desc or `amount.primaryAmount`
 * desc. Each spec below puts the equality-filtered field first and the sort
 * field last, which is what lets MongoDB satisfy the sort from the index
 * instead of doing an in-memory SORT stage.
 */
export const INDEX_SPECS: IndexSpec[] = [
  // CUIDADO: estos cuatro existían sólo en producción, creados a mano. En una base nueva
  // `/api/contracts` pasa `hint: { date: -1 }` y Mongo responde error si el índice falta.
  {
    name: 'date_-1',
    key: { date: -1 },
    rationale: 'Lista sin filtros: el endpoint lo exige con `hint`',
  },
  {
    name: 'id_1',
    key: { id: 1 },
    unique: true,
    rationale: 'Ficha por id, y evita que el ingestor duplique un release',
  },
  {
    name: 'ocid_1',
    key: { ocid: 1 },
    rationale: 'Cruces por ocid (reiteración, oferentes, enmiendas)',
  },
  {
    name: 'sourceYear_1_date_-1',
    key: { sourceYear: 1, date: -1 },
    rationale: 'Filtro por año + orden por fecha',
  },
  // `tag` is the lifecycle stage (award / tender / tenderUpdate / …). The
  // explorer defaults to `tag: 'award'` because only award releases carry a
  // supplier and an amount, so this is now on the hot path for the landing
  // view — and it was previously unindexed, which timed the stats facet out.
  {
    name: 'tag_1_date_-1',
    key: { tag: 1, date: -1 },
    rationale: 'Stage filter + default date sort (explorer landing view)',
  },
  {
    name: 'tag_1_amount.primaryAmount_-1',
    key: { 'tag': 1, 'amount.primaryAmount': -1 },
    rationale: 'Stage filter + amount sort, and the index-seek median',
  },
  {
    name: 'tag_1_sourceYear_1',
    key: { tag: 1, sourceYear: 1 },
    rationale: 'Stage filter + per-year histogram in the stats facet',
  },
  {
    name: 'sourceYear_1_amount.primaryAmount_-1',
    key: { 'sourceYear': 1, 'amount.primaryAmount': -1 },
    rationale: 'Year filter + amount sort',
  },
  {
    name: 'buyer.name_1_amount.primaryAmount_-1',
    key: { 'buyer.name': 1, 'amount.primaryAmount': -1 },
    rationale: 'Buyer filter + amount sort',
  },
  // La ficha de organismo filtra por `buyer.id`, no por nombre: el id sortea a
  // los organismos que se escriben distinto en cada colección. Sin estos dos
  // índices esa consulta escanea los 2,17M documentos. Medido: 13 s contra un
  // presupuesto de 9 s por endpoint. Ver app/server/context.md.
  {
    name: 'buyer.id_1_amount.primaryAmount_-1',
    key: { 'buyer.id': 1, 'amount.primaryAmount': -1 },
    rationale: 'Buyer-id filter + amount sort (ficha de organismo, lista y $facet)',
  },
  // «Ver todas las compras» de una ficha ordena por fecha. Sin este índice, Montevideo (98-1) tardaba
  // 10,3 s, más que el tope de la lista. Medido el 24-12-2026. Por nombre son 3 ms, pero ocho
  // ministerios comparten nombre.
  {
    name: 'buyer.id_1_date_-1',
    key: { 'buyer.id': 1, 'date': -1 },
    rationale: 'Buyer-id filter + date sort (default explorer order)',
  },
  {
    name: 'buyer.id_1_sourceYear_1',
    key: { 'buyer.id': 1, 'sourceYear': 1 },
    rationale: 'Buyer-id filter + per-year histogram in the stats facet',
  },
  {
    name: 'awards.suppliers.name_1_date_-1',
    key: { 'awards.suppliers.name': 1, 'date': -1 },
    rationale: 'Supplier-name filter + date sort',
  },
  {
    name: 'awards.suppliers.id_1_date_-1',
    key: { 'awards.suppliers.id': 1, 'date': -1 },
    rationale: 'Supplier-id filter + date sort',
  },
  {
    name: 'tender.procurementMethod_1_date_-1',
    key: { 'tender.procurementMethod': 1, 'date': -1 },
    rationale: 'Procurement-method filter + date sort',
  },
  {
    name: 'amount.primaryAmount_-1_date_-1',
    key: { 'amount.primaryAmount': -1, 'date': -1 },
    rationale: 'Amount range/sort + date tiebreak',
  },
  {
    name: 'amount.hasAmounts_1_date_-1',
    key: { 'amount.hasAmounts': 1, 'date': -1 },
    rationale: 'Has-amounts filter + date sort',
  },
  {
    name: 'amount.currencies_1_date_-1',
    key: { 'amount.currencies': 1, 'date': -1 },
    rationale: 'Currency filter + date sort',
  },
  {
    name: 'sourceYear_1_buyer.name_1',
    key: { 'sourceYear': 1, 'buyer.name': 1 },
    rationale: 'Year + buyer combined filter',
  },

  // `tender.procurementMethodDetails` carries the human-meaningful Uruguayan
  // procedure names the UI actually filters on ("Compra Directa" 484,778 /
  // "Licitación Abreviada" 103,429 / "Concurso de Precios" 38,908 / …), whereas
  // `tender.procurementMethod` only holds the English OCDS enum. It had no
  // index at all before this migration.
  //
  // These lead with a field that is null in 69.31% of documents (1,505,391 of
  // 2,171,928). That is deliberately NOT a partialFilterExpression — see the
  // note above `reportRedundant` for the measurements behind that call.
  {
    name: 'tender.procurementMethodDetails_1_date_-1',
    key: { 'tender.procurementMethodDetails': 1, 'date': -1 },
    rationale: 'Procedure-name filter + date sort (primary UI filter)',
  },
  {
    name: 'tender.procurementMethodDetails_1_amount.primaryAmount_-1',
    key: { 'tender.procurementMethodDetails': 1, 'amount.primaryAmount': -1 },
    rationale: 'Procedure-name filter + amount sort',
  },
  {
    name: 'sourceYear_1_tender.procurementMethodDetails_1',
    key: { 'sourceYear': 1, 'tender.procurementMethodDetails': 1 },
    rationale: 'Year + procedure-name combined filter',
  },

  // «Licitación Pública 5/2021» es como el pliego, la prensa y el Tribunal de Cuentas nombran una
  // compra. Sin índice, el título exacto recorre la colección: 4,3 s medidos el 25-12-2026.
  {
    name: 'tender.title_1',
    key: { 'tender.title': 1 },
    rationale: 'Búsqueda por número de procedimiento (app/server/utils/procedure-search.ts)',
  },

  // Catalogue code (classification.id). Multikey over the awards.items array.
  // Backs the product pages and the price-reference "comparables" link, which
  // filter `awards.items.classification.id` exactly and sort by date/amount.
  // Without it, a categoryId filter degrades to the same unindexed full-range
  // walk that timed out the description-keyed `category` filter (15s aggregate
  // / 4s count), surfacing as a 500 on the comparables link.
  {
    name: 'awards.items.classification.id_1_date_-1',
    key: { 'awards.items.classification.id': 1, 'date': -1 },
    rationale: 'Catalogue-code filter + date sort (product pages, comparables link)',
  },
  {
    name: 'awards.items.classification.id_1_amount.primaryAmount_-1',
    key: { 'awards.items.classification.id': 1, 'amount.primaryAmount': -1 },
    rationale: 'Catalogue-code filter + amount sort',
  },
  // Artículo + organismo: así enlazan la ficha de artículo y la de un llamado a sus compras. Sin este
  // índice Mongo leía todas las compras del artículo y descartaba las de otros organismos: 139 MB por
  // consulta (mediana) y 471 GB de disco en 17 h el 27-12-2026. En los picos vencía el tiempo y la
  // lista contestaba 500. Los enlaces nuevos usan el id. Los buscadores todavía recorren los de nombre.
  // Artículo + proveedor no puede tenerlo: son dos listas dentro de `awards` y Mongo no las combina.
  {
    name: 'awards.items.classification.id_1_buyer.id_1_date_-1',
    key: { 'awards.items.classification.id': 1, 'buyer.id': 1, 'date': -1 },
    rationale: 'Artículo + organismo por id + orden por fecha (enlaces de /products y /llamados)',
  },
  {
    name: 'awards.items.classification.id_1_buyer.name_1_date_-1',
    key: { 'awards.items.classification.id': 1, 'buyer.name': 1, 'date': -1 },
    rationale: 'Artículo + organismo por nombre + orden por fecha (enlaces anteriores al id)',
  },
  // El nombre del artículo, tal como lo filtra `category`: así enlaza la ficha de organismo a sus
  // rubros. Sin este índice Mongo leía todas las compras del organismo. El 25-12-2026 fueron 1.022
  // consultas lentas en 16 h (p90 4,2 s) y sin organismo la página tardaba 19 s y no daba cifras.
  {
    name: 'awards.items.classification.description_1_date_-1',
    key: { 'awards.items.classification.description': 1, 'date': -1 },
    rationale: 'Filtro por nombre de artículo + orden por fecha (`category` en /api/contracts y su resumen)',
  },
]

/**
 * El índice de texto de `releases`. Sin él la búsqueda del explorador responde 500.
 * Los pesos y `default_language: 'none'` son los de producción: con otros, Mongo rechaza la creación.
 */
const RELEASES_TEXT_INDEX = {
  name: 'comprehensive_text_search_exact',
  default_language: 'none',
  weights: {
    'awards.items.classification.description': 6,
    'awards.items.description': 8,
    'awards.suppliers.name': 4,
    'awards.title': 10,
    'buyer.name': 4,
    'ocid': 2,
    'parties.name': 4,
    'tender.description': 10,
    'tender.items.classification.description': 6,
    'tender.items.description': 8,
    'tender.procuringEntity.name': 4,
    'tender.title': 10,
  },
}

/**
 * Índices de las colecciones derivadas que ningún otro bloque crea. Producción los tiene desde que
 * `autoIndex` estaba prendido. Una base restaurada o de desarrollo no los tenía.
 */
const DERIVED_INDEXES: Array<[collection: string, key: IndexKey, unique?: true]> = [
  ['supplier_patterns', { supplierId: 1 }, true],
  ['buyer_patterns', { buyerId: 1 }, true],
  ['buyer_patterns', { name: 1 }],
  ['buyer_patterns', { totalSpending: -1 }],
  ['buyer_patterns', { totalContracts: -1 }],
  ['anomalies', { releaseId: 1 }],
  ['anomalies', { sourceYear: 1, severityRank: -1 }],
  ['anomalies', { 'metadata.supplierName': 1 }],
  ['category_distribution', { year: 1, rank: 1 }],
  ['top_entities', { entityType: 1, year: 1, rank: 1 }],
  ['spending_trends', { groupBy: 1, year: 1, month: 1 }],
  ['dept_indicators', { buyerId: 1, year: 1 }, true],
  ['item_price_baselines', { classificationId: 1, currency: 1, unitName: 1 }, true],
  ['exchange_rates', { month: 1 }, true],
  ['filter_data', { type: 1 }, true],
  ['dei_companies', { rut: 1 }, true],
]

/** Ordered [field, direction] pairs. Order matters for compound indexes. */
function keyEntries(key: Record<string, unknown>): Array<[string, string]> {
  return Object.entries(key).map(([field, dir]) => [field, String(dir)])
}

/** Two index keys are the same iff the field order AND directions match. */
function sameKeyShape(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  const ea = keyEntries(a)
  const eb = keyEntries(b)
  if (ea.length !== eb.length) return false
  return ea.every(([field, dir], i) => eb[i]![0] === field && eb[i]![1] === dir)
}

/**
 * True when `candidate` is a strict prefix of `full` and therefore redundant:
 * MongoDB can use any prefix of a compound index on its own.
 *
 * Directions must either match exactly or be *fully* inverted — an index and
 * its complete mirror image ({a:1,b:-1} vs {a:-1,b:1}) are interchangeable,
 * since the engine can walk an index backwards.
 */
function isStrictPrefix(candidate: Record<string, unknown>, full: Record<string, unknown>): boolean {
  const ec = keyEntries(candidate)
  const ef = keyEntries(full)
  if (ec.length === 0 || ec.length >= ef.length) return false
  // Field names must line up positionally.
  if (!ec.every(([field], i) => ef[i]![0] === field)) return false

  const numeric = (d: string) => (d === '-1' ? -1 : d === '1' ? 1 : NaN)
  const exact = ec.every(([, dir], i) => dir === ef[i]![1])
  const inverted = ec.every(([, dir], i) => {
    const c = numeric(dir)
    const f = numeric(ef[i]![1])
    return !Number.isNaN(c) && !Number.isNaN(f) && c === -f
  })
  return exact || inverted
}

/** Indexes we must never flag or touch: the _id index and any text index. */
function isProtected(idx: { name?: string, key: Record<string, unknown> }): boolean {
  if (idx.name === '_id_') return true
  return Object.values(idx.key).includes('text')
}

async function ensureIndexes(db: Db, dryRun: boolean): Promise<number> {
  const collection = db.collection(COLLECTION)

  const existing = await collection.indexes()
  console.log(`\n📋 Collection "${COLLECTION}" currently has ${existing.length} index(es):`)
  for (const idx of existing) {
    console.log(`   - ${idx.name}: ${JSON.stringify(idx.key)}`)
  }

  console.log(`\n${dryRun ? '📝 PLAN (dry run — nothing will be created)' : '🔨 APPLYING'}`)
  console.log('─'.repeat(72))

  let created = 0
  let skipped = 0
  let failed = 0

  for (const spec of INDEX_SPECS) {
    const match = existing.find(idx => sameKeyShape(idx.key, spec.key))
    const keyJson = JSON.stringify(spec.key)

    if (match) {
      console.log(`⏭️  skip (exists)  ${keyJson}`)
      console.log(`                  └─ already present as "${match.name}"`)
      skipped++
      continue
    }

    if (dryRun) {
      console.log(`➕ would create   ${keyJson}`)
      console.log(`                  └─ ${spec.rationale} (name: ${spec.name})`)
      created++
      continue
    }

    const startedAt = Date.now()
    try {
      console.log(`🔨 creating       ${keyJson} …`)
      // `background` is a no-op on MongoDB >= 4.2 (all builds use the hybrid
      // builder, which does not hold an exclusive lock) but is kept explicit:
      // it is required on older servers and harmless on newer ones.
      const result = await collection.createIndex(spec.key, {
        name: spec.name,
        background: true,
        ...(spec.unique ? { unique: true } : {}),
      })
      console.log(`✅ created        ${result} in ${Date.now() - startedAt}ms`)
      created++
    }
    catch (error) {
      console.error(`❌ failed         ${keyJson} after ${Date.now() - startedAt}ms`)
      console.error(`                  └─ ${error instanceof Error ? error.message : String(error)}`)
      failed++
    }
  }

  console.log('─'.repeat(72))
  console.log(
    dryRun
      ? `📝 Dry run summary: ${created} to create, ${skipped} already present, 0 changed.`
      : `📊 Summary: ${created} created, ${skipped} skipped, ${failed} failed.`,
  )

  reportRedundant(existing)

  return failed
}

/**
 * Why none of these are partial indexes
 * ─────────────────────────────────────
 * Indexes 10 and 11 lead with `tender.procurementMethodDetails`, which is null
 * in 69.31% of documents, so a
 * `partialFilterExpression: { 'tender.procurementMethodDetails': { $exists: true } }`
 * looks tempting. Measured against the live collection, it is not worth it:
 *
 *   - A null-heavy leading field costs essentially nothing. The live
 *     `tender.status_1_date_-1` index leads with a field that is null in 91%
 *     of documents and occupies 27.3 MB; `sourceYear_1_date_-1`, whose leading
 *     field is populated in ~100% of documents, occupies 27.1 MB. Same size.
 *     WiredTiger prefix-compresses the 1.5M repeated nulls down to near zero,
 *     so the premise that the nulls bloat the index does not hold here.
 *   - The saving is therefore only the ~666k indexed entries vs 2.17M, i.e.
 *     roughly 19 MB per index — about 1.6% of the ~1.15 GB this collection
 *     already spends on indexes (753.8 MB of which is the text index alone).
 *   - The cost is a silent cliff. A partial index is only used when the planner
 *     can *prove* the query predicate is a subset of the filter expression. Any
 *     query that fails that proof falls back to a COLLSCAN over 2.17M documents
 *     with no error and no warning. A faceted UI emits `$in` predicates and
 *     "no method" / null searches, which is exactly where that proof gets
 *     brittle — and it would permanently couple the API to emitting a matching
 *     `$exists: true` on every method query, forever, in every new call site.
 *
 * 19 MB is not worth buying a silent full-collection-scan footgun. Plain
 * indexes it is. Revisit only if index size becomes an actual constraint, and
 * then start with the 753.8 MB text index, not these.
 */

/**
 * Reports — but never drops — existing indexes that a planned index makes
 * redundant. Dropping an index on a live collection is a judgement call about
 * traffic that this script has no business making, so a human decides.
 */
function reportRedundant(existing: Array<{ name?: string, key: Record<string, unknown> }>): void {
  const findings: Array<{ name: string, key: string, coveredBy: string }> = []

  for (const idx of existing) {
    if (isProtected(idx)) continue
    // Something we are about to create ourselves is not "existing cruft".
    if (INDEX_SPECS.some(spec => sameKeyShape(idx.key, spec.key))) continue

    const cover = INDEX_SPECS.find(spec => isStrictPrefix(idx.key, spec.key))
    if (cover) {
      findings.push({
        name: idx.name ?? '(unnamed)',
        key: JSON.stringify(idx.key),
        coveredBy: JSON.stringify(cover.key),
      })
    }
  }

  console.log('\n⚠️  Redundant-index report (informational — nothing is dropped)')
  console.log('─'.repeat(72))
  if (findings.length === 0) {
    console.log('   None. No existing index is a strict prefix of a planned index.')
    return
  }
  console.log(`   ${findings.length} existing index(es) are a strict prefix of a planned index.`)
  console.log('   MongoDB can serve prefix queries from the longer index, so these are')
  console.log('   candidates for dropping. Verify with $indexStats before removing any:\n')
  for (const f of findings) {
    console.log(`   • ${f.name}`)
    console.log(`       key:        ${f.key}`)
    console.log(`       covered by: ${f.coveredBy}`)
  }
  console.log('\n   Check real usage first:')
  console.log(`     db.${COLLECTION}.aggregate([{ $indexStats: {} }])`)
  console.log('   An index with a low `accesses.ops` count that is listed above is a safe drop.')
}

async function main(): Promise<void> {
  const dryRun = process.argv.includes('--dry-run')

  if (!MONGO_URI) {
    console.error('❌ MONGODB_URI (or MONGO_URI) is not set. Add it to your .env file.')
    process.exit(1)
  }

  console.log('🗂️  ensure-indexes')
  console.log(`   database:   ${DB_NAME}`)
  console.log(`   collection: ${COLLECTION}`)
  console.log(`   mode:       ${dryRun ? 'DRY RUN (no writes)' : 'LIVE (indexes will be built in background)'}`)

  const client = new MongoClient(MONGO_URI)
  try {
    await client.connect()
    console.log('✅ Connected')

    const failed = await ensureIndexes(client.db(DB_NAME), dryRun)

    // Side collections. Mongoose `autoIndex` is off globally (replaying
    // schema indexes against the live 2.1M `releases` collection on every
    // boot is what it protects against), so schema-declared indexes on the
    // small side collections must be ensured here instead.
    //
    // `contract_item_features` is the per-compra cache of scraped item
    // características (see server/api/contracts/[id]/features.get.ts); the
    // unique key is what makes its upsert idempotent.
    if (!dryRun) {
      const releases = client.db(DB_NAME).collection(COLLECTION)
      if (!(await releases.indexes()).some(idx => idx.weights)) {
        const { weights, ...options } = RELEASES_TEXT_INDEX
        const key = Object.fromEntries(Object.keys(weights).map(field => [field, 'text' as const]))
        await releases.createIndex(key, { ...options, weights, background: true })
      }
      console.log('✅ releases text index ensured (búsqueda del explorador)')

      for (const [name, key, unique] of DERIVED_INDEXES) {
        await client.db(DB_NAME).collection(name).createIndex(key, { background: true, ...(unique ? { unique } : {}) })
      }
      console.log(`✅ ${DERIVED_INDEXES.length} índices de colecciones derivadas ensured`)

      await client.db(DB_NAME)
        .collection('contract_item_features')
        .createIndex({ compraId: 1 }, { unique: true, background: true })
      console.log('✅ contract_item_features.compraId_1 (unique) ensured')

      // product_analytics is rebuilt (compute-then-swap) by
      // src/jobs/refresh-product-analytics.ts. `code` is the point-lookup key
      // the detail API uses; the rank indexes back the list page's sort.
      const products = client.db(DB_NAME).collection('product_analytics')
      await products.createIndex({ code: 1 }, { unique: true, background: true })
      await products.createIndex({ rankBySpend: 1 }, { background: true })
      await products.createIndex({ rankByLines: 1 }, { background: true })
      // rubroPath backs the SICE rubro filter on the products list (prefix regex).
      await products.createIndex({ rubroPath: 1 }, { background: true })
      console.log('✅ product_analytics indexes ensured (code unique, rankBySpend, rankByLines, rubroPath)')

      // product_variants is rebuilt (compute-then-swap) by
      // src/jobs/refresh-product-variants.ts; the product API reads one doc per
      // code, and the swap deletes older dataVersions.
      const variants = client.db(DB_NAME).collection('product_variants')
      await variants.createIndex({ code: 1 }, { unique: true, background: true })
      await variants.createIndex({ dataVersion: 1 }, { background: true })
      console.log('✅ product_variants indexes ensured (code unique, dataVersion)')

      // anomalies: the AI-triage view filters on aiVerdict.explainable and sorts
      // worst-first by severityRank (see src/jobs/score-anomalies-ai.ts + the
      // /api/analytics/anomalies `ai` filter). Declared on AnomalySchema, but
      // autoIndex is off so it is ensured here.
      const anomaliesCol = client.db(DB_NAME).collection('anomalies')
      await anomaliesCol.createIndex({ 'aiVerdict.explainable': 1, severityRank: -1 }, { background: true })
      // Keyset pagination for /api/v1/anomalies/changes (newest-first by first-seen, _id tiebreak).
      await anomaliesCol.createIndex({ firstDetectedAt: -1, _id: -1 }, { background: true })
      console.log('✅ anomalies indexes ensured (aiVerdict.explainable+severityRank, firstDetectedAt+_id)')

      // provider_anomaly_stats: the unexplained-flags-by-provider cross-reference, rebuilt
      // (compute-then-swap) by src/jobs/cross-provider-anomalies.ts. `supplierName` unique is the
      // upsert key; the rest back the /api/analytics/provider-anomalies sorts. The summary rollup
      // is read by calculatedAt desc.
      const provStats = client.db(DB_NAME).collection('provider_anomaly_stats')
      await provStats.createIndex({ supplierName: 1 }, { unique: true, background: true })
      await provStats.createIndex({ flagCount: -1 }, { background: true })
      await provStats.createIndex({ primaryOverprice: -1 }, { background: true })
      await provStats.createIndex({ overpriceUyuToday: -1 }, { background: true })
      await provStats.createIndex({ worstZ: -1 }, { background: true })
      await client.db(DB_NAME)
        .collection('provider_anomaly_summary')
        .createIndex({ calculatedAt: -1 }, { background: true })
      console.log('✅ provider_anomaly_stats indexes ensured (supplierName unique, flagCount, primaryOverprice, worstZ) + summary.calculatedAt')

      // integrity_signals: señales de gestión, one doc per buying organism, rebuilt
      // (compute-then-swap) by src/jobs/refresh-integrity-signals.ts. `buyerId` unique is the
      // upsert key AND the lookup for the buyer-profile panel; weight+totalUyu is the page's
      // default ordering; dataVersion backs the `$lt` stale sweep.
      const integrity = client.db(DB_NAME).collection('integrity_signals')
      await integrity.createIndex({ buyerId: 1 }, { unique: true, background: true })
      await integrity.createIndex({ weight: -1, totalUyu: -1 }, { background: true })
      await integrity.createIndex({ dataVersion: 1 }, { background: true })
      console.log('✅ integrity_signals indexes ensured (buyerId unique, weight+totalUyu, dataVersion)')

      // jutep_omisos: JUTEP's public roster of officials declared delinquent on their sworn asset
      // declaration, loaded by src/jobs/load-jutep-omisos.ts. `omisoKey` unique is the upsert key;
      // incisoCode backs the organism panel, fechaOmision the newest-first list, organismo the filter.
      const omisos = client.db(DB_NAME).collection('jutep_omisos')
      await omisos.createIndex({ omisoKey: 1 }, { unique: true, background: true })
      await omisos.createIndex({ incisoCode: 1 }, { background: true })
      await omisos.createIndex({ fechaOmision: -1 }, { background: true })
      await omisos.createIndex({ organismo: 1 }, { background: true })
      console.log('✅ jutep_omisos indexes ensured (omisoKey unique, incisoCode, fechaOmision, organismo)')

      // acta_bidders: who else bid, recovered from the acta de adjudicación by
      // src/jobs/extract-acta-bidders.ts.  unique is BOTH the upsert key and the contract-page
      // lookup; found+probedAt backs the resumable scan and the "already looked at" skip.
      const actaBidders = client.db(DB_NAME).collection('acta_bidders')
      await actaBidders.createIndex({ ocid: 1 }, { unique: true, background: true })
      await actaBidders.createIndex({ found: 1, probedAt: -1 }, { background: true })
      console.log('✅ acta_bidders indexes ensured (ocid unique, found+probedAt)')

      // call_bidders: who else bid, read from the gov HTML detail page by
      // src/jobs/scrape-call-bidders.ts. Same ocid-unique upsert key as acta_bidders, but this
      // one also backs aggregates: buyerId+sourceYear+count is the single-bidder indicator per
      // body, and bidders.rut is the reverse question ("which calls did this firm show up to,
      // and which did it lose?").
      const callBidders = client.db(DB_NAME).collection('call_bidders')
      await callBidders.createIndex({ ocid: 1 }, { unique: true, background: true })
      await callBidders.createIndex({ found: 1, probedAt: -1 }, { background: true })
      await callBidders.createIndex({ buyerId: 1, sourceYear: -1, count: 1 }, { background: true })
      await callBidders.createIndex({ 'bidders.rut': 1 }, { background: true })
      console.log('✅ call_bidders indexes ensured (ocid unique, found+probedAt, buyer+year+count, bidders.rut)')

      // bidder_competition: per-organism single-bidder rollup over call_bidders, written by
      // src/jobs/refresh-bidder-competition.ts. buyerId unique is the upsert key;
      // conclusive+soleRate is the page's default sort; dataVersion backs the $lt sweep.
      const bidderCompetition = client.db(DB_NAME).collection('bidder_competition')
      await bidderCompetition.createIndex({ buyerId: 1 }, { unique: true, background: true })
      await bidderCompetition.createIndex({ conclusive: 1, soleRate: -1 }, { background: true })
      await bidderCompetition.createIndex({ dataVersion: 1 }, { background: true })
      console.log('✅ bidder_competition indexes ensured (buyerId unique, conclusive+soleRate, dataVersion)')

      // tcr_resolutions: Court of Accounts rulings tied to the purchase they name, written by
      // src/jobs/scrape-tcr-resolutions.ts. tcrId unique is both the upsert key and the
      // resumable id walk; matchedOcid backs the contract-page panel; isProcurement+resolvedAt
      // backs the public listing.
      const tcrResolutions = client.db(DB_NAME).collection('tcr_resolutions')
      await tcrResolutions.createIndex({ tcrId: 1 }, { unique: true, background: true })
      await tcrResolutions.createIndex({ matchedOcid: 1 }, { background: true })
      await tcrResolutions.createIndex({ isProcurement: 1, resolvedAt: -1 }, { background: true })
      // Panel de la ficha del organismo: consulta exacta por clave normalizada.
      await tcrResolutions.createIndex({ organismKey: 1, resolvedAt: -1 }, { background: true })
      console.log('✅ tcr_resolutions indexes ensured (tcrId unique, matchedOcid, isProcurement+resolvedAt)')

      // reiteracion_docs: el documento que declara la observación del Tribunal de Cuentas,
      // escrito por src/jobs/fetch-reiteracion-docs.ts. `ocid` único es la clave del upsert
      // y la que hace resumible el recorrido; observed+reason agrupa las causales; buyerId
      // arma la ficha por organismo.
      const reiteracionDocs = client.db(DB_NAME).collection('reiteracion_docs')
      await reiteracionDocs.createIndex({ ocid: 1 }, { unique: true, background: true })
      await reiteracionDocs.createIndex({ observed: 1, reason: 1 }, { background: true })
      await reiteracionDocs.createIndex({ buyerId: 1 }, { background: true })
      console.log('✅ reiteracion_docs indexes ensured (ocid unique, observed+reason, buyerId)')

      // derived_casos: fichas armadas por src/jobs/build-derived-casos.ts. `slug` único es la
      // clave del upsert y la de la página de detalle; los otros dos ordenan el índice y la
      // página de tema sin traer el `def` entero.
      const derivedCasos = client.db(DB_NAME).collection('derived_casos')
      await derivedCasos.createIndex({ slug: 1 }, { unique: true, background: true })
      await derivedCasos.createIndex({ origin: 1, rank: 1 }, { background: true })
      await derivedCasos.createIndex({ 'def.theme': 1, rank: 1 }, { background: true })
      console.log('✅ derived_casos indexes ensured (slug unique, origin+rank, def.theme+rank)')

      // releases: el filtro `hasReiteracion` del explorador y de toda ficha del tema
      // «gasto observado».
      //
      // POR QUÉ ES PARCIAL. `awards.documents` es un array grande: indexarlo entero mete más
      // de dos millones de entradas, casi todas `awardNotice`, que a nadie le sirven. El
      // filtro parcial deja SÓLO las 5.825 compras con documento de reiteración. El índice
      // queda chico y la consulta pasa a ser un acierto directo.
      //
      // SIN ESTO LA PÁGINA TIRA 500. Sin índice, el planificador de Mongo no llega a elegir
      // plan y devuelve «multiplanner encountered a failure while selecting best plan»
      // después de nueve segundos, que es justo el presupuesto del endpoint.
      const releasesCol = client.db(DB_NAME).collection('releases')
      await releasesCol.createIndex(
        { 'awards.documents.documentType': 1 },
        {
          name: 'reiteracion_partial',
          background: true,
          partialFilterExpression: { 'awards.documents.documentType': 'reiteracionGasto' },
        },
      )
      console.log('✅ releases.reiteracion_partial ensured (parcial: sólo reiteracionGasto)')

      // organism_news: press coverage of each organism procurement, written by
      // src/jobs/refresh-organism-news.ts. buyerId unique is the upsert key and the
      // panel lookup; fetchedAt ascending drives "refresh the stalest first".
      const organismNews = client.db(DB_NAME).collection('organism_news')
      await organismNews.createIndex({ buyerId: 1 }, { unique: true, background: true })
      await organismNews.createIndex({ fetchedAt: 1 }, { background: true })
      console.log('✅ organism_news indexes ensured (buyerId unique, fetchedAt)')

      // press_items: el archivo de titulares de src/jobs/press/refresh-press.ts. `url` es la clave.
      // Los compuestos sirven los filtros de /api/prensa en orden de fecha, y firstSeenAt el feed de cambios.
      const pressItems = client.db(DB_NAME).collection('press_items')
      await pressItems.createIndex({ url: 1 }, { unique: true, background: true })
      await pressItems.createIndex({ publishedAt: -1, _id: -1 }, { background: true })
      await pressItems.createIndex({ outletId: 1, publishedAt: -1 }, { background: true })
      await pressItems.createIndex({ political: 1, publishedAt: -1 }, { background: true })
      await pressItems.createIndex({ terms: 1, publishedAt: -1 }, { background: true })
      await pressItems.createIndex({ firstSeenAt: 1, _id: 1 }, { background: true })
      await client.db(DB_NAME).collection('press_outlets').createIndex({ outletId: 1 }, { unique: true, background: true })
      console.log('✅ press_items + press_outlets indexes ensured')

      // trackings: los seguimientos de /seguimientos. `officialKey` es único: dos corridas a la vez no
      // abren dos veces el mismo hecho oficial. Los curados no lo tienen, y por eso el índice es parcial.
      const trackings = client.db(DB_NAME).collection('trackings')
      await trackings.createIndex({ slug: 1 }, { unique: true, background: true })
      await trackings.createIndex({ status: 1, lastEventAt: -1 }, { background: true })
      await trackings.createIndex({ officialKey: 1 }, { unique: true, partialFilterExpression: { officialKey: { $type: 'string' } }, background: true })
      console.log('✅ trackings indexes ensured')

      // parl_sessions / parl_transcripts: sesiones del Parlamento resumidas en lenguaje
      // llano, escritas por src/jobs/parlamento/refresh-sessions.ts. videoId unique es la
      // clave del upsert; sessionDate descendente es el orden de la página; el compuesto
      // summarizedAt+publishedAt es la cola del job (primero lo que no tiene resumen).
      const parlSessions = client.db(DB_NAME).collection('parl_sessions')
      await parlSessions.createIndex({ videoId: 1 }, { unique: true, background: true })
      await parlSessions.createIndex({ sessionDate: -1 }, { background: true })
      await parlSessions.createIndex({ chamber: 1, sessionDate: -1 }, { background: true })
      await parlSessions.createIndex({ summarizedAt: 1, publishedAt: -1 }, { background: true })
      const parlTranscripts = client.db(DB_NAME).collection('parl_transcripts')
      await parlTranscripts.createIndex({ videoId: 1 }, { unique: true, background: true })
      console.log('✅ parl_sessions + parl_transcripts indexes ensured')

      // youtube_channel_stats: cifras vivas de los canales de /canales-youtube,
      // escritas por src/jobs/refresh-youtube-channels.ts. channelId unique es la
      // clave del upsert; checkedAt ordena "lo más viejo primero" si algún día el
      // job pasa a trabajar por tandas.
      const ytStats = client.db(DB_NAME).collection('youtube_channel_stats')
      await ytStats.createIndex({ channelId: 1 }, { unique: true, background: true })
      await ytStats.createIndex({ checkedAt: 1 }, { background: true })
      console.log('✅ youtube_channel_stats indexes ensured')

      // tender_services: el control diario de los servicios de /comparativa. `key` es la clave del
      // upsert de src/jobs/check-tender-services.ts. Son decenas de documentos: no hace falta otro.
      await client.db(DB_NAME).collection('tender_services').createIndex({ key: 1 }, { unique: true, background: true })
      console.log('✅ tender_services indexes ensured')

      // framework_agreements y agreement_follows: los convenios marco de /convenios-marco y quién pidió
      // aviso. `compraId` es la clave del upsert de src/jobs/refresh-framework-agreements.ts.
      await client.db(DB_NAME).collection('framework_agreements').createIndex({ compraId: 1 }, { unique: true, background: true })
      await client.db(DB_NAME).collection('agreement_follows').createIndex({ userId: 1, compraId: 1 }, { unique: true, background: true })
      console.log('✅ framework_agreements indexes ensured')

      // topic_contracts: per-contract classification behind a spending topic
      // (shared/spending-topics.ts), written by src/jobs/refresh-topic-spending.ts.
      // topicKey+ocid unique is the upsert key; the inTopic-prefixed compounds serve
      // the listing endpoint's sorts/filters, which only ever look at kept contracts.
      const topicContracts = client.db(DB_NAME).collection('topic_contracts')
      await topicContracts.createIndex({ topicKey: 1, ocid: 1 }, { unique: true, background: true })
      await topicContracts.createIndex({ topicKey: 1, inTopic: 1, amount: -1 }, { background: true })
      await topicContracts.createIndex({ topicKey: 1, inTopic: 1, firstSeenAt: -1 }, { background: true })
      await topicContracts.createIndex({ topicKey: 1, inTopic: 1, sourceYear: -1 }, { background: true })
      await topicContracts.createIndex({ topicKey: 1, inTopic: 1, category: 1 }, { background: true })
      await topicContracts.createIndex({ topicKey: 1, inTopic: 1, buyerId: 1 }, { background: true })
      await topicContracts.createIndex({ topicKey: 1, rulesVersion: 1 }, { background: true })
      console.log('✅ topic_contracts indexes ensured (topicKey+ocid unique, +amount/firstSeenAt/sourceYear/category/buyerId, rulesVersion)')

      // topic_spending: the per-topic rollup the read endpoints findOne(). Not unique on
      // topicKey — compute-then-swap briefly holds two generations.
      const topicSpending = client.db(DB_NAME).collection('topic_spending')
      await topicSpending.createIndex({ topicKey: 1, dataVersion: 1 }, { background: true })
      await topicSpending.createIndex({ slug: 1 }, { background: true })
      console.log('✅ topic_spending indexes ensured (topicKey+dataVersion, slug)')

      // udeco_sanctions: consumer-protection sanctions, loaded by src/jobs/load-udeco-sanctions.ts.
      // sanctionKey unique is the upsert key; rut backs the supplier-profile join and the
      // /analytics/sanciones cross-reference; fechaResolucion the newest-first list.
      const udeco = client.db(DB_NAME).collection('udeco_sanctions')
      await udeco.createIndex({ sanctionKey: 1 }, { unique: true, background: true })
      await udeco.createIndex({ rut: 1 }, { background: true })
      await udeco.createIndex({ fechaResolucion: -1 }, { background: true })
      await udeco.createIndex({ tipo: 1 }, { background: true })
      console.log('✅ udeco_sanctions indexes ensured (sanctionKey unique, rut, fechaResolucion, tipo)')

      // udeco_supplier_stats: the sanctioned-state-supplier cross-reference, rebuilt
      // (compute-then-swap) by src/jobs/refresh-udeco-crossref.ts. rut unique is the upsert key;
      // totalUyu/sanctions back the page sorts; dataVersion backs the $lt stale sweep.
      const udecoXref = client.db(DB_NAME).collection('udeco_supplier_stats')
      await udecoXref.createIndex({ rut: 1 }, { unique: true, background: true })
      await udecoXref.createIndex({ totalUyu: -1 }, { background: true })
      await udecoXref.createIndex({ sanctions: -1 }, { background: true })
      await udecoXref.createIndex({ dataVersion: 1 }, { background: true })
      console.log('✅ udeco_supplier_stats indexes ensured (rut unique, totalUyu, sanctions, dataVersion)')

      // judicial_spending: OPP budget lines the State pays for losing a lawsuit, loaded by
      // src/jobs/load-judicial-spending.ts. rowKey unique is the upsert key and the per-year sweep
      // filter; year+creditoVigente backs the ranking, judicial+year the headline series, and
      // organismo/category the page filters.
      const judicial = client.db(DB_NAME).collection('judicial_spending')
      await judicial.createIndex({ rowKey: 1 }, { unique: true, background: true })
      await judicial.createIndex({ year: -1, creditoVigente: -1 }, { background: true })
      await judicial.createIndex({ judicial: 1, year: -1 }, { background: true })
      await judicial.createIndex({ organismo: 1, year: -1 }, { background: true })
      await judicial.createIndex({ category: 1, year: -1 }, { background: true })
      console.log('✅ judicial_spending indexes ensured (rowKey unique, year+creditoVigente, judicial+year, organismo, category)')

      // judicial_spending_years: one document per year with the MEASURED coverage of the OPP file.
      // Tiny (11 rows) but always read next to the series, so the year lookup stays indexed.
      const judicialYears = client.db(DB_NAME).collection('judicial_spending_years')
      await judicialYears.createIndex({ year: 1 }, { unique: true, background: true })
      console.log('✅ judicial_spending_years indexes ensured (year unique)')

      // provider_load_error_stats: the load-errors-by-provider cross-reference, rebuilt
      // (compute-then-swap) by src/jobs/cross-provider-load-errors.ts. Same shape as
      // provider_anomaly_stats but scoped to the load-error bucket; `supplierName` unique is the
      // upsert key; the rest back the /api/analytics/provider-load-errors sorts. The summary rollup
      // is read by calculatedAt desc.
      const loadErrStats = client.db(DB_NAME).collection('provider_load_error_stats')
      await loadErrStats.createIndex({ supplierName: 1 }, { unique: true, background: true })
      await loadErrStats.createIndex({ flagCount: -1 }, { background: true })
      await loadErrStats.createIndex({ primaryOverprice: -1 }, { background: true })
      await loadErrStats.createIndex({ overpriceUyuToday: -1 }, { background: true })
      await loadErrStats.createIndex({ worstZ: -1 }, { background: true })
      await client.db(DB_NAME)
        .collection('provider_load_error_summary')
        .createIndex({ calculatedAt: -1 }, { background: true })
      console.log('✅ provider_load_error_stats indexes ensured (supplierName unique, flagCount, primaryOverprice, worstZ) + summary.calculatedAt')

      // organism_group_stats: precomputed spending rollups per organism group (Intendencias,
      // Ministerios, Salud, Entes, Educación), rebuilt monthly (compute-then-swap by dataVersion)
      // by src/jobs/refresh-organism-groups.ts. `groupKey` unique is the upsert/read key.
      const organismStats = client.db(DB_NAME).collection('organism_group_stats')
      await organismStats.createIndex({ groupKey: 1 }, { unique: true, background: true })
      await organismStats.createIndex({ dataVersion: 1 }, { background: true })
      console.log('✅ organism_group_stats indexes ensured (groupKey unique, dataVersion)')

      // spending_trend: one document per calendar year with the deflated series and
      // the year-over-year decomposition, rebuilt by src/jobs/refresh-spending-trend.ts.
      // `year` unique is the upsert key; the read endpoint sorts on it.
      const spendingTrend = client.db(DB_NAME).collection('spending_trend')
      await spendingTrend.createIndex({ year: 1 }, { unique: true, background: true })
      await spendingTrend.createIndex({ dataVersion: 1 }, { background: true })
      console.log('✅ spending_trend indexes ensured (year unique, dataVersion)')

      // ---- Monitor de Llamados + auth collections ----
      // These are small, hot collections whose schema-declared indexes must be
      // ensured here (autoIndex off). Unique keys enforce idempotent upserts and
      // one-notification-per-(type,user,call).
      const db = client.db(DB_NAME)

      const users = db.collection('users')
      await users.createIndex({ uid: 1 }, { unique: true, background: true })
      await users.createIndex({ email: 1 }, { unique: true, background: true })
      await users.createIndex({ unsubscribeToken: 1 }, { unique: true, background: true })
      await users.createIndex({ 'newsletter.subscribed': 1, status: 1 }, { background: true })
      await users.createIndex({ 'emailVerification.token': 1 }, { sparse: true, background: true })
      console.log('✅ users indexes ensured (uid, email, unsubscribeToken unique; newsletter subscription)')

      const newsletterIssues = db.collection('newsletter_issues')
      await newsletterIssues.createIndex({ weekKey: 1 }, { unique: true, background: true })
      await newsletterIssues.createIndex({ slug: 1 }, { unique: true, background: true })
      await newsletterIssues.createIndex({ status: 1, publishedAt: -1 }, { background: true })
      console.log('✅ newsletter_issues indexes ensured (weekKey, slug unique; published archive)')

      const dailyIssues = db.collection('newsletter_daily_issues')
      await dailyIssues.createIndex({ dayKey: 1 }, { unique: true, background: true })
      await dailyIssues.createIndex({ slug: 1 }, { unique: true, background: true })
      await dailyIssues.createIndex({ status: 1, publishedAt: -1 }, { background: true })
      console.log('✅ newsletter_daily_issues indexes ensured (dayKey, slug unique; published archive)')

      const dailyInvestigations = db.collection('daily_investigations')
      await dailyInvestigations.createIndex({ slug: 1 }, { unique: true, background: true })
      await dailyInvestigations.createIndex({ status: 1, publishedAt: -1 }, { background: true })
      await dailyInvestigations.createIndex({ dayKey: -1 }, { background: true })
      // La consulta que corre en CADA corrida del motor: «¿este sujeto ya salió?».
      await dailyInvestigations.createIndex({ subjectKey: 1, publishedAt: -1 }, { background: true })
      await dailyInvestigations.createIndex({ lane: 1, publishedAt: -1 }, { background: true })
      console.log('✅ daily_investigations indexes ensured (slug unique; dedupe by subject; archive)')

      const newsletterDeliveries = db.collection('newsletter_deliveries')
      await newsletterDeliveries.createIndex({ issueId: 1, userId: 1, channel: 1 }, { unique: true, background: true })
      await newsletterDeliveries.createIndex({ issueId: 1, status: 1, channel: 1 }, { background: true })
      console.log('✅ newsletter_deliveries indexes ensured (idempotent recipient/channel, delivery drain)')

      const watches = db.collection('watches')
      await watches.createIndex({ userId: 1 }, { background: true })
      await watches.createIndex({ active: 1, categories: 1 }, { background: true })
      await watches.createIndex({ active: 1 }, { background: true })
      console.log('✅ watches indexes ensured (userId, active+categories, active)')

      const openCalls = db.collection('open_calls')
      await openCalls.createIndex({ compraId: 1 }, { unique: true, background: true })
      await openCalls.createIndex({ classificationSet: 1 }, { background: true })
      await openCalls.createIndex({ 'tenderPeriod.endDate': 1 }, { background: true })
      await openCalls.createIndex({ 'buyer.id': 1 }, { background: true })
      await openCalls.createIndex({ status: 1, 'tenderPeriod.endDate': 1 }, { background: true })
      await openCalls.createIndex({ firstSeenAt: -1 }, { background: true })
      // Keyset pagination for /api/v1/tenders/changes (newest-first, _id tiebreak).
      await openCalls.createIndex({ firstSeenAt: -1, _id: -1 }, { background: true })
      // Keyword search over the normalized concat. `default_language: 'none'`
      // disables stemming for exact/substring phrase matching, mirroring the
      // releases exact-search index. One text index per collection — this is it.
      await openCalls.createIndex(
        { searchText: 'text' },
        { name: 'open_calls_text', default_language: 'none', background: true },
      )
      console.log('✅ open_calls indexes ensured (compraId unique, classificationSet, endDate, buyer.id, status+endDate, firstSeenAt, text)')

      const notifications = db.collection('notifications')
      await notifications.createIndex({ dedupeKey: 1 }, { unique: true, background: true })
      await notifications.createIndex({ status: 1, type: 1 }, { background: true })
      await notifications.createIndex({ userId: 1, createdAt: -1 }, { background: true })
      await notifications.createIndex({ status: 1, scheduledFor: 1 }, { background: true })
      // Inbox list + unread badge (a user's rows for one channel, newest first).
      await notifications.createIndex({ userId: 1, channel: 1, createdAt: -1 }, { background: true })
      // Per-channel drain query for the push/telegram dispatchers.
      await notifications.createIndex({ status: 1, channel: 1 }, { background: true })
      console.log('✅ notifications indexes ensured (dedupeKey unique, status+type, userId+createdAt, status+scheduledFor, userId+channel+createdAt, status+channel)')

      // push_subscriptions: one Web Push endpoint per browser/device. endpoint
      // unique makes re-subscribe an idempotent upsert; userId backs the fan-out.
      const pushSubs = db.collection('push_subscriptions')
      await pushSubs.createIndex({ endpoint: 1 }, { unique: true, background: true })
      await pushSubs.createIndex({ userId: 1 }, { background: true })
      console.log('✅ push_subscriptions indexes ensured (endpoint unique, userId)')

      // Un archivo de MEVIR sirve mientras el llamado está abierto. Si falta, el sitio lo vuelve a pedir.
      const mevirFiles = db.collection('mevir_files')
      await mevirFiles.createIndex({ uuid: 1 }, { unique: true, background: true })
      await mevirFiles.createIndex({ receivedAt: 1 }, { expireAfterSeconds: 180 * 86_400, background: true })
      await db.collection('mevir_readings').createIndex({ key: 1 }, { unique: true, background: true })
      console.log('✅ mevir_files + mevir_readings indexes ensured (uuid unique, receivedAt TTL 180 días, key unique)')

      const savedCalls = db.collection('saved_calls')
      await savedCalls.createIndex({ userId: 1, compraId: 1 }, { unique: true, background: true })
      await savedCalls.createIndex({ userId: 1, createdAt: -1 }, { background: true })
      console.log('✅ saved_calls indexes ensured (userId+compraId unique, userId+createdAt)')

      // assistant_chats / assistant_images: las charlas de quien las guarda en su cuenta.
      // `expiresAt` las borra a los 180 días sin uso.
      const assistantChats = db.collection('assistant_chats')
      await assistantChats.createIndex({ userId: 1, chatId: 1 }, { unique: true, background: true })
      await assistantChats.createIndex({ userId: 1, activityAt: -1 }, { background: true })
      await assistantChats.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0, background: true })
      const assistantImages = db.collection('assistant_images')
      await assistantImages.createIndex({ userId: 1, imageId: 1 }, { unique: true, background: true })
      await assistantImages.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0, background: true })
      console.log('✅ assistant_chats + assistant_images indexes ensured (userId+id unique, expiresAt TTL)')

      // anomaly_feedback: a user's up/down verdict (+ optional comment) on one anomaly
      // flag. userId+anomalyId unique makes re-voting an idempotent upsert; anomalyId
      // backs the public count aggregate; userId+createdAt backs the "my feedback" list.
      const anomalyFeedback = db.collection('anomaly_feedback')
      await anomalyFeedback.createIndex({ userId: 1, anomalyId: 1 }, { unique: true, background: true })
      // Compound so the up/down count aggregate ($match anomalyId, $group by vote) is
      // covered by the index — no per-vote document fetch. The {anomalyId} prefix still
      // serves plain by-anomaly lookups.
      await anomalyFeedback.createIndex({ anomalyId: 1, vote: 1 }, { background: true })
      await anomalyFeedback.createIndex({ userId: 1, createdAt: -1 }, { background: true })
      console.log('✅ anomaly_feedback indexes ensured (userId+anomalyId unique, anomalyId+vote, userId+createdAt)')

      // site_feedback: el buzón del sitio (sugerencias y errores del sitio). ticketId único respalda
      // el número de seguimiento que ve la persona; status+createdAt sirve la lista de abiertos.
      const siteFeedback = db.collection('site_feedback')
      await siteFeedback.createIndex({ ticketId: 1 }, { unique: true, background: true })
      await siteFeedback.createIndex({ status: 1, createdAt: -1 }, { background: true })
      console.log('✅ site_feedback indexes ensured (ticketId unique, status+createdAt)')

      // donations: el job de cada 15 minutos lee los aportes sin confirmar de los últimos 10 días.
      await db.collection('donations').createIndex({ status: 1, createdAt: -1 }, { background: true })
      console.log('✅ donations indexes ensured (status+createdAt)')

      // info_requests: los pedidos de información que hace el sitio. El único sobre la compra impide
      // pedir dos veces el mismo caso, aunque corran dos jobs a la vez.
      const infoRequests = db.collection('info_requests')
      await infoRequests.createIndex({ 'purchases.compraId': 1 }, { unique: true, background: true })
      await infoRequests.createIndex({ status: 1, sendAfter: 1 }, { background: true })
      await infoRequests.createIndex({ authorityKey: 1, createdAt: -1 }, { background: true })
      console.log('✅ info_requests indexes ensured (purchases.compraId unique, status+sendAfter, authorityKey+createdAt)')

      // api_keys: user-issued API credentials. `prefix` unique is the O(1) lookup
      // key the apiAuth middleware resolves the bearer/x-api-key header against.
      const apiKeys = db.collection('api_keys')
      await apiKeys.createIndex({ prefix: 1 }, { unique: true, background: true })
      await apiKeys.createIndex({ userId: 1, createdAt: -1 }, { background: true })
      console.log('✅ api_keys indexes ensured (prefix unique, userId+createdAt)')

      // webhook_subscriptions: REST-Hook targets. active+events drives the producer
      // fan-out; userId+createdAt backs the management list.
      const webhookSubs = db.collection('webhook_subscriptions')
      await webhookSubs.createIndex({ userId: 1, createdAt: -1 }, { background: true })
      await webhookSubs.createIndex({ active: 1, events: 1 }, { background: true })
      console.log('✅ webhook_subscriptions indexes ensured (userId+createdAt, active+events)')

      // webhook_deliveries: idempotent outbox. dedupeKey unique makes enqueue safe
      // to re-run; status+nextAttemptAt is the dispatcher's drain query.
      const webhookDeliveries = db.collection('webhook_deliveries')
      await webhookDeliveries.createIndex({ dedupeKey: 1 }, { unique: true, background: true })
      await webhookDeliveries.createIndex({ status: 1, nextAttemptAt: 1 }, { background: true })
      console.log('✅ webhook_deliveries indexes ensured (dedupeKey unique, status+nextAttemptAt)')

      // ---- SICE / CUBS article catalog ----
      // sice_catalog: per-article, keyed by `code` (== classification.id). The text
      // index backs the alerts picker search over canonical name + synonyms.
      const siceCatalog = db.collection('sice_catalog')
      await siceCatalog.createIndex({ code: 1 }, { unique: true, background: true })
      await siceCatalog.createIndex({ rubroPath: 1 }, { background: true })
      await siceCatalog.createIndex({ rubroTokens: 1 }, { background: true })
      await siceCatalog.createIndex({ dataVersion: 1 }, { background: true })
      await siceCatalog.createIndex(
        { canonicalName: 'text', synonyms: 'text' },
        { name: 'sice_catalog_text', default_language: 'none', background: true },
      )
      console.log('✅ sice_catalog indexes ensured (code unique, rubroPath, rubroTokens, dataVersion, text)')

      // sice_rubro: the tree nodes for the picker/breadcrumbs.
      const siceRubro = db.collection('sice_rubro')
      await siceRubro.createIndex({ token: 1 }, { unique: true, background: true })
      await siceRubro.createIndex({ parentToken: 1 }, { background: true })
      await siceRubro.createIndex({ level: 1 }, { background: true })
      await siceRubro.createIndex({ dataVersion: 1 }, { background: true })
      await siceRubro.createIndex(
        { name: 'text' },
        { name: 'sice_rubro_text', default_language: 'none', background: true },
      )
      console.log('✅ sice_rubro indexes ensured (token unique, parentToken, level, dataVersion, text)')

      // --- supplier_contacts (Phase A enrichment) ---
      const sc = db.collection('supplier_contacts')
      await sc.createIndex({ supplierId: 1 }, { unique: true, background: true, name: 'supplierId_1' })
      await sc.createIndex({ rut: 1 }, { background: true, name: 'rut_1' })
      await sc.createIndex({ status: 1, priorityScore: -1 }, { background: true, name: 'status_1_priorityScore_-1' })
      await sc.createIndex({ name: 1 }, { background: true, name: 'name_1' })
      await sc.createIndex({ 'rubros.classificationId': 1 }, { background: true, name: 'rubros.classificationId_1' })
      await sc.createIndex({ placeSource: 1 }, { background: true, name: 'placeSource_1' })
      await sc.createIndex({ locality: 1 }, { background: true, name: 'locality_1' })
      await sc.createIndex({ neverAwarded: 1, priorityScore: -1 }, { background: true, name: 'neverAwarded_1_priorityScore_-1' })
      await sc.createIndex({ neverAwarded: 1, enrichedAt: 1 }, { background: true, name: 'neverAwarded_1_enrichedAt_1' })
      await sc.createIndex(
        { neverAwarded: 1, mapsEnrichmentVersion: 1, mapsEnrichedAt: 1 },
        { background: true, name: 'neverAwarded_1_mapsEnrichmentVersion_1_mapsEnrichedAt_1' },
      )
      // Nearest/viewport reads for /api/contacts/map. Coordinates are
      // materialized as GeoJSON by sync-contact-locations and every writer.
      await sc.createIndex({ location: '2dsphere' }, { background: true, name: 'location_2dsphere' })
      console.log('✅ supplier_contacts indexes ensured')

      // --- rupe_registry (RUPE supplier registry + geocode cache) ---
      const rr = db.collection('rupe_registry')
      await rr.createIndex({ rut: 1 }, { unique: true, background: true, name: 'rut_1' })
      await rr.createIndex({ normalizedName: 1 }, { background: true, name: 'normalizedName_1' })
      await rr.createIndex({ estado: 1 }, { background: true, name: 'estado_1' })
      await rr.createIndex({ geocodeStatus: 1 }, { background: true, name: 'geocodeStatus_1' })
      await rr.createIndex({ departamento: 1 }, { background: true, name: 'departamento_1' })
      console.log('✅ rupe_registry indexes ensured (rut unique, normalizedName, estado, geocodeStatus, departamento)')

      // --- procurement_contacts (organism purchasing contacts directory) ---
      const pc = db.collection('procurement_contacts')
      await pc.createIndex({ organismId: 1 }, { unique: true, background: true, name: 'organismId_1' })
      await pc.createIndex({ llamadosCount: -1 }, { background: true, name: 'llamadosCount_-1' })
      await pc.createIndex({ dataVersion: 1 }, { background: true, name: 'dataVersion_1' })
      await pc.createIndex(
        { searchText: 'text' },
        { name: 'procurement_contacts_text', default_language: 'none', background: true },
      )
      console.log('✅ procurement_contacts indexes ensured (organismId unique, llamadosCount, dataVersion, text)')

      // --- supplier_patterns (the /suppliers directory: search + sortable columns) ---
      const sp = db.collection('supplier_patterns')
      await sp.createIndex({ name: 1 }, { background: true, name: 'name_1' })
      await sp.createIndex({ totalContracts: -1 }, { background: true, name: 'totalContracts_-1' })
      await sp.createIndex({ totalValue: -1 }, { background: true, name: 'totalValue_-1' })
      await sp.createIndex({ buyerCount: -1 }, { background: true, name: 'buyerCount_-1' })
      await sp.createIndex({ avgContractValue: -1 }, { background: true, name: 'avgContractValue_-1' })
      await sp.createIndex({ onlyDirectAward: 1, supplierId: 1 }, { background: true, name: 'onlyDirectAward_1_supplierId_1' })
      console.log('✅ supplier_patterns indexes ensured (name, totalContracts, totalValue, buyerCount, avgContractValue, onlyDirectAward+supplierId)')

      // --- campaign collections (Phase B) ---
      const sup = db.collection('email_suppressions')
      await sup.createIndex({ email: 1 }, { unique: true, background: true, name: 'email_1' })
      const camp = db.collection('email_campaigns')
      await camp.createIndex({ key: 1 }, { unique: true, background: true, name: 'key_1' })
      const csend = db.collection('campaign_sends')
      await csend.createIndex({ campaignId: 1, email: 1 }, { unique: true, background: true, name: 'campaignId_1_email_1' })
      await csend.createIndex({ token: 1 }, { unique: true, background: true, name: 'token_1' })
      await csend.createIndex({ status: 1, campaignId: 1 }, { background: true, name: 'status_1_campaignId_1' })
      await csend.createIndex({ providerMessageId: 1 }, { background: true, name: 'providerMessageId_1' })
      console.log('✅ campaign collections indexes ensured')

      // tender_forecast: precomputed recurrence forecast per (buyer.id × SICE rubro node),
      // rebuilt monthly (compute-then-swap by dataVersion) by
      // src/jobs/refresh-tender-forecast.ts. buyerId+rubroNodeId unique is the upsert/read
      // key; the rest back the read endpoint's sorts/filters. Collection name sourced from
      // the schema (shared/models/tender_forecast.ts) to avoid string drift.
      const forecast = db.collection(TenderForecastModel.collection.collectionName)
      await forecast.createIndex({ buyerId: 1, rubroNodeId: 1 }, { unique: true, background: true, name: 'buyerId_1_rubroNodeId_1' })
      await forecast.createIndex({ dataVersion: 1 }, { background: true, name: 'dataVersion_1' })
      await forecast.createIndex({ 'expectedWindow.start': 1 }, { background: true, name: 'expectedWindow.start_1' })
      // Backs the read endpoint's default filter (expectedWindow.end >= now); without it
      // that query walks expectedWindow.start and fetches ~2/3 of the collection before paging.
      await forecast.createIndex({ 'expectedWindow.end': 1 }, { background: true, name: 'expectedWindow.end_1' })
      await forecast.createIndex({ rubroAncestors: 1 }, { background: true, name: 'rubroAncestors_1' })
      await forecast.createIndex({ confidence: -1 }, { background: true, name: 'confidence_-1' })
      console.log('✅ tender_forecast indexes ensured (buyerId+rubroNodeId unique, dataVersion, expectedWindow.start, expectedWindow.end, rubroAncestors, confidence)')
    }
    else {
      console.log('   plan: contract_item_features.compraId_1 (unique)')
      console.log('   plan: product_analytics.code_1 (unique), rankBySpend_1, rankByLines_1')
      console.log('   plan: anomalies.aiVerdict.explainable_1_severityRank_-1')
      console.log('   plan: provider_anomaly_stats.{supplierName unique, flagCount, primaryOverprice, worstZ} + summary.calculatedAt')
      console.log('   plan: provider_load_error_stats.{supplierName unique, flagCount, primaryOverprice, worstZ} + summary.calculatedAt')
      console.log('   plan: integrity_signals.{buyerId unique, weight+totalUyu, dataVersion}')
      console.log('   plan: jutep_omisos.{omisoKey unique, incisoCode, fechaOmision, organismo}')
      console.log('   plan: acta_bidders.{ocid unique, found+probedAt}')
      console.log('   plan: udeco_sanctions.{sanctionKey unique, rut, fechaResolucion, tipo}')
      console.log('   plan: judicial_spending.{rowKey unique, year+creditoVigente, judicial+year, organismo, category}')
      console.log('   plan: judicial_spending_years.{year unique}')
      console.log('   plan: topic_contracts.{topicKey+ocid unique, +amount/firstSeenAt/sourceYear/category/buyerId, rulesVersion}')
      console.log('   plan: topic_spending.{topicKey+dataVersion, slug}')
      console.log('   plan: organism_group_stats.{groupKey unique, dataVersion}')
      console.log('   plan: spending_trend.{year unique, dataVersion}')
      console.log('   plan: users.{uid,email,unsubscribeToken} (unique)')
      console.log('   plan: watches.{userId, active+categories, active}')
      console.log('   plan: open_calls.{compraId unique, classificationSet, tenderPeriod.endDate, buyer.id, status+endDate, firstSeenAt, text}')
      console.log('   plan: notifications.{dedupeKey unique, status+type, userId+createdAt, status+scheduledFor, userId+channel+createdAt, status+channel}')
      console.log('   plan: push_subscriptions.{endpoint unique, userId}')
      console.log('   plan: saved_calls.{userId+compraId unique, userId+createdAt}')
      console.log('   plan: assistant_chats.{userId+chatId unique, userId+activityAt, expiresAt TTL}, assistant_images.{userId+imageId unique, expiresAt TTL}')
      console.log('   plan: anomaly_feedback.{userId+anomalyId unique, anomalyId+vote, userId+createdAt}')
      console.log('   plan: site_feedback.{ticketId unique, status+createdAt}')
      console.log('   plan: donations.{status+createdAt}')
      console.log('   plan: info_requests.{purchases.compraId unique, status+sendAfter, authorityKey+createdAt}')
      console.log('   plan: api_keys.{prefix unique, userId+createdAt}')
      console.log('   plan: webhook_subscriptions.{userId+createdAt, active+events}')
      console.log('   plan: webhook_deliveries.{dedupeKey unique, status+nextAttemptAt}')
      console.log('   plan: sice_catalog.{code unique, rubroPath, rubroTokens, dataVersion, text}')
      console.log('   plan: sice_rubro.{token unique, parentToken, level, dataVersion, text}')
      console.log('   plan: supplier_contacts.{supplierId unique, rut, status+priorityScore, rubros.classificationId, placeSource, locality, neverAwarded+priorityScore, neverAwarded+enrichedAt, neverAwarded+mapsEnrichmentVersion+mapsEnrichedAt, location 2dsphere}')
      console.log('   plan: rupe_registry.{rut unique, normalizedName, estado, geocodeStatus, departamento}')
      console.log('   plan: procurement_contacts.{organismId unique, llamadosCount, dataVersion, searchText text}')
      console.log('   plan: supplier_patterns.{name, totalContracts, totalValue, buyerCount, avgContractValue, onlyDirectAward+supplierId}')
      console.log('   plan: tender_forecast.{buyerId+rubroNodeId unique, dataVersion, expectedWindow.start, expectedWindow.end, rubroAncestors, confidence}')
    }

    if (failed > 0) {
      console.error(`\n❌ ${failed} index build(s) failed. Re-run to retry — completed indexes are skipped.`)
      process.exitCode = 1
      return
    }

    console.log(dryRun ? '\n✅ Dry run complete. Re-run without --dry-run to apply.' : '\n🎉 All indexes ensured.')
  }
  catch (error) {
    console.error('❌ ensure-indexes failed:', error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
  finally {
    await client.close()
    console.log('🔌 Connection closed')
  }
}

if (require.main === module) main()
