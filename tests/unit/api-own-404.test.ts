/**
 * Un endpoint que lanza un 404 dentro de su `try` tiene que dejarlo salir por el `catch`.
 *
 * `/api/analytics/top-suppliers?year=1990` contestaba 500 y abría un issue en Sentry (GASTOS-GUB-R):
 * el `catch` convertía su propio «no hay datos» en una falla del servidor.
 *
 * Corré con: npx tsx tests/unit/api-own-404.test.ts
 */
import { strict as assert } from 'node:assert'
import { globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const API = join(__dirname, '../../app/server/api')

/** Endpoints cuyo «no hay datos» es una falla del servidor, y por qué. */
const ALLOWED: Record<string, string> = {
  'dashboard/metrics.get.ts': 'no recibe parámetros: si no hay métricas, el cálculo no corrió',
}

/** Los `catch` que terminan en 500 y se tragan un 4xx lanzado en su `try`. */
function swallowsOwn4xx(source: string): boolean {
  for (const m of source.matchAll(/\n( *)(?:\} )?catch\s*(?:\([^)]*\))?\s*\{([\s\S]*?)\n\1\}/g)) {
    const before = source.slice(0, m.index)
    const tried = before.slice(before.lastIndexOf(`\n${m[1]}try {`))
    const rethrows = /\.statusCode\b/.test(m[2]!)
    if (/statusCode: [^\n]*\b500\b/.test(m[2]!) && /statusCode: [^\n]*\b4\d\d\b/.test(tried) && !rethrows) return true
    // `numberParam` y los filtros que lo usan lanzan un 400: un catch que sólo deja pasar el 404 lo convierte en un 500.
    if (/statusCode: [^\n]*\b500\b/.test(m[2]!) && /\b(?:numberParam|buildProcurementFilter|buildContractFilters)\(/.test(tried) && (!rethrows || /statusCode === 404/.test(m[2]!))) return true
  }
  return false
}

const files = globSync('**/*.ts', { cwd: API }).map(f => f.replaceAll('\\', '/'))
assert.ok(files.length > 100, 'el patrón encuentra los endpoints')
const found = files.filter(f => swallowsOwn4xx(readFileSync(join(API, f), 'utf8')))
assert.deepEqual(found.sort(), Object.keys(ALLOWED).sort(), 'el catch tiene que relanzar el 4xx propio')

console.log(`api-own-404 OK (${files.length} endpoints)`)
