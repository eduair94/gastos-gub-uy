/**
 * Structural regression test for dashboard availability controls.
 *
 * Run: npx tsx tests/unit/test-dashboard-resilience.ts
 */
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '../..')
const require = createRequire(import.meta.url)

const ecosystem = require(join(root, 'ecosystem.config.js'))
const dashboard = ecosystem.apps.find((app: { name?: string }) => app.name === 'gastos-gub-dashboard')

assert.ok(dashboard, 'dashboard pm2 definition must exist')
assert.equal(dashboard.instances, 2, 'dashboard must retain two redundant workers')

const deploy = readFileSync(join(root, 'scripts/deploy-dashboard.mjs'), 'utf8')
// Recargá desde el ECOSYSTEM FILE, no por nombre. Recargar por nombre reusa la definición que
// pm2 ya tiene guardada, así que un `node_args` nuevo nunca llega a producción. Ver el comentario
// de pm2RollingReload() en scripts/deploy-dashboard.mjs.
assert.match(
  deploy,
  /pm2\(\['reload', ECOSYSTEM, '--only', PM2_APP\]\)/,
  'deploy must use pm2 rolling reload from the ecosystem file',
)
assert.doesNotMatch(deploy, /pm2\(\['stop', PM2_APP\]/, 'deploy must never stop every dashboard worker')
assert.match(
  deploy,
  /failed rolling reload must trigger rollback/,
  'a failed rolling reload must not fall through to a blind restart',
)
assert.match(deploy, /mergePreviousBuildFallbacks\(\)/, 'deploy must preserve old hashed chunks during overlap')
// cpSync con force:false igual lanza ERR_FS_CP_SYMLINK_TO_SUBDIRECTORY si los dos builds tienen el
// mismo symlink de Nitro. El merge tiene que saltar el symlink que ya existe (run 50167383100).
assert.match(deploy, /filter: keepStagedSymlink/, 'the chunk merge must skip a symlink the new build already has')
assert.match(deploy, /__deploy_health=/, 'deploy health probes must bypass old Redis entries')

const nuxt = readFileSync(join(root, 'app/nuxt.config.ts'), 'utf8')
assert.match(nuxt, /driver: 'redis'/, 'production Nitro cache must use Redis')
assert.match(nuxt, /driver: 'memory'/, 'development cache must retain a dependency-free fallback')
assert.match(nuxt, /base: 'apiCache'/, 'cached routes must use the Redis-backed mount')
assert.match(nuxt, /'\/api\/contacts': apiCache\(2 \* 60\)/, 'supplier contacts list must use Redis SWR')
assert.match(nuxt, /'\/api\/contacts\/rubros': apiCache\(10 \* 60\)/, 'contact facets must use Redis SWR')
assert.doesNotMatch(nuxt, /'\/api\/contacts\/\*\*'/, 'large contact exports must never enter Redis')
assert.match(
  nuxt,
  /'\/api\/analytics\/anomalies': listCache\(2 \* 60, \['cookie', 'authorization', 'x-api-key'\]\)/,
  'personalized anomaly responses must vary by every auth input',
)
// Una dirección por filtro o por ficha: miles de entradas que nadie repite. En `apiCache` (24 h) llenaban
// Redis y borraban las cifras guardadas de las fichas de caso.
for (const route of ['/api/contracts', '/api/suppliers', '/api/suppliers/**', '/api/buyers/**', '/api/analytics/anomalies']) {
  assert.ok(nuxt.includes(`'${route}': listCache(`), `${route} va en la caché corta`)
}
const mount = nuxt.slice(nuxt.indexOf('listCache: {'))
assert.match(mount, /^listCache: \{\s+driver: 'redis',[^}]+base: 'gastos-gub:list-cache',\s+ttl: LIST_CACHE_SECONDS,/, 'la caché corta tiene su espacio y su vencimiento')
assert.ok(Number(/LIST_CACHE_SECONDS = (\d+) \* 60/.exec(nuxt)?.[1]) <= 30, 'media hora como máximo')
assert.equal(
  existsSync(join(root, 'app/server/middleware/cache.ts')),
  false,
  'the incomplete unbounded in-process cache must not return',
)

console.log('dashboard resilience config: OK')
