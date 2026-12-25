#!/usr/bin/env node
// Safe, atomic, self-rolling-back deploy for the Nuxt dashboard.
// Cross-platform: runs identically on the Linux prod box (167) and Windows.
// Design: docs/superpowers/specs/2026-07-18-safe-cicd-dashboard-deploy-design.md
//
// Guarantees:
//  - Single-flight: a lockfile mutex stops two deploys/builds overlapping and
//    corrupting .output (the incident's ↺20 crash storm).
//  - The build runs on a Nuxt-supported LTS Node (node-support.mjs); it relocates
//    off any other version (the original outage trigger).
//  - A failed or broken build NEVER touches the live .output — the site stays up.
//  - The old cluster workers keep serving during the atomic swap + rolling reload.
//  - Every swap/rollback restores a serving .output if any single step fails.
//  - After the swap the site is health-checked; a bad deploy auto-rolls-back.
//
// Usage:
//   node scripts/deploy-dashboard.mjs            # full deploy
//   node scripts/deploy-dashboard.mjs --dry-run  # build+verify+smoke only

import { spawnSync, spawn } from 'node:child_process'
import { brokenPages } from './lib/check-pages.mjs'
import { listPageRoutes } from './lib/page-routes.mjs'
import { isDeployBuildNode, supportsNuxt } from './node-support.mjs'
import {
  existsSync, openSync, closeSync, writeSync, readFileSync,
  cpSync, rmSync, renameSync, unlinkSync, readdirSync, statSync, lstatSync,
} from 'node:fs'
import { resolve, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { platform, homedir, hostname, totalmem } from 'node:os'

const __dirname = dirname(fileURLToPath(import.meta.url))
const REPO = resolve(__dirname, '..')
const APP = join(REPO, 'app')
const OUTPUT = join(APP, '.output')
const NEXT = join(APP, '.output-next')
const PREV = join(APP, '.output-prev')
const FAILED = join(APP, '.output-failed')
const NUXT_CACHE = join(APP, '.nuxt')
const LOCK = join(APP, '.deploy.lock')
const ENV_FILE = join(APP, '.env')
const NUXT_BIN = join(APP, 'node_modules', 'nuxt', 'bin', 'nuxt.mjs')
const ECOSYSTEM = join(REPO, 'ecosystem.config.js')

const PM2_APP = 'gastos-gub-dashboard'
const PORT = Number(process.env.DASHBOARD_PORT || 3600)
const SMOKE_PORT = Number(process.env.SMOKE_PORT || 3799)
const HEALTH_PATH = '/api/contracts?limit=1&hasAmount=true'
const HEALTH_NONCE = `${Date.now()}-${process.pid}`
const BUILD_RETRIES = 5

/**
 * PACIENCIA DEL CHEQUEO DE SALUD. Estos tres números tumbaron producción el 2026-08-13.
 *
 * Qué pasó: el build salió bien, el bundle en staging sirvió datos, se hizo el swap, y el
 * chequeo posterior falló con `not healthy within 30s (last: The operation was aborted due to
 * timeout)`. Ese "aborted" NO es la ventana de 30s: es el corte por request, que estaba en
 * 5s. Después el rollback al build anterior —código que ya había funcionado— falló igual, y
 * el sitio quedó caído hasta que se volvió a disparar el workflow a mano.
 *
 * Por qué 5s no alcanzaba: el primer request contra un worker recién recargado tiene que
 * cargar 33 MB de bundle, abrir Mongo y calentar el JIT. Medido en el deploy exitoso de esa
 * misma noche, el chequeo tardó 12,0s en pasar (22:09:44 → 22:09:56). Con un corte de 5s por
 * sonda, un arranque que tarda más que eso NO PUEDE pasar nunca: cada intento se aborta antes
 * de que el servidor conteste, y las diez sondas de la ventana fallan por la misma razón.
 *
 * Por eso el corte por request tiene que ser mayor que un arranque en frío, no menor. Y la
 * verificación del ROLLBACK es la última línea de defensa: se le da más tiempo que al deploy,
 * porque si ésa se declara enferma no queda nada atrás.
 */
// 06-09-2026: dos deploys seguidos fallaron acá con 120s, y el rollback con 180s, sin que el
// build tuviera nada malo. La causa era congestión: los workers arrancaban en frío mientras les
// entraban cientos de pedidos encolados, y tardaban más que la ventana en contestar la primera
// sonda. Con el limitador de renders (app/server/middleware/ssrConcurrency.ts) el arranque deja
// de competir contra la avalancha, pero la ventana igual tiene que tolerar un arranque lento:
// si se declara enfermo un build sano, el rollback tampoco levanta y el sitio queda caído.
const HEALTH_PROBE_TIMEOUT_MS = 20_000
const HEALTH_TIMEOUT_MS = 180_000
const ROLLBACK_TIMEOUT_MS = 240_000
const SMOKE_TIMEOUT_MS = 60_000
// El índice lee las tres listas grandes de la base. Medido en producción: 0,6 s, 1,8 s y 1,9 s.
const SITEMAP_TIMEOUT_MS = 60_000
// Uno por forma de armado: sin partir (`buyers`, `cases`) y partido en trozos (los tres `-0`).
const REQUIRED_SITEMAPS = ['es-UY-pages', 'buyers', 'cases', 'suppliers-0', 'products-0', 'contracts-0']
const STALE_LOCK_MS = 30 * 60 * 1000

const IS_WIN = platform() === 'win32'
const DRY_RUN = process.argv.includes('--dry-run')

function log(m) { console.log(`[deploy] ${m}`) }
function warn(m) { console.warn(`[deploy] WARN: ${m}`) }
function die(m, code = 1) { console.error(`[deploy] ERROR: ${m}`); process.exit(code) }

// Synchronous sleep (no deps). Only used on synchronous swap/lock paths where no
// async work is pending — never inside an async loop (that would stall fetch).
function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

function mtimeOf(p) { try { return statSync(p).mtimeMs } catch { return 0 } }
function rmrf(dir) { try { rmSync(dir, { recursive: true, force: true }) } catch (e) { warn(`rm ${dir}: ${e.message}`) } }

// ---------------------------------------------------------------- lock (mutex)
function pidAlive(pid) {
  if (!pid || Number.isNaN(pid)) return false
  try { process.kill(pid, 0); return true }
  catch (e) { return e.code === 'EPERM' } // exists but not ours
}

function readLock() {
  try {
    const txt = readFileSync(LOCK, 'utf8')
    if (!txt.trim()) return null
    return JSON.parse(txt)
  }
  catch { return null }
}

function lockIsStale(info) {
  if (!info) return true
  const age = Date.now() - (info.startedAt || 0)
  // Only a same-host pid can be validated locally; a dead holder → steal now.
  if (info.host === hostname() && !pidAlive(info.pid)) return true
  // Backstop: a lock older than STALE is assumed hung (deploys take ~minutes).
  return age > STALE_LOCK_MS
}

function acquireLock() {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const fd = openSync(LOCK, 'wx') // atomic create-if-absent
      try { writeSync(fd, JSON.stringify({ pid: process.pid, host: hostname(), startedAt: Date.now() })) }
      finally { closeSync(fd) }
      return
    }
    catch (e) {
      if (e.code !== 'EEXIST') throw e
    }
    // Lock present. A just-created lock can be momentarily empty (writer hasn't
    // written the JSON yet) — grace + re-read so we never steal a lock that is
    // being legitimately acquired.
    let info = readLock()
    if (info === null) { sleep(200); info = readLock() }
    if (info !== null && !lockIsStale(info)) {
      die(`another deploy is in progress (pid ${info.pid} on ${info.host}, started ${new Date(info.startedAt).toISOString()}). Aborting.`)
    }
    warn(`stealing ${info ? `stale lock (pid ${info.pid}, host ${info.host})` : 'corrupt lock'}`)
    try { unlinkSync(LOCK) } catch { /* raced with another stealer */ }
    // loop retries openSync('wx') — atomic, so only one stealer wins the re-create
  }
  die('could not acquire deploy lock after retries')
}

function releaseLock() {
  // Never delete a lock we do not own (ours may have been stolen after a hang).
  const info = readLock()
  if (info && info.pid === process.pid && info.host === hostname()) {
    try { unlinkSync(LOCK) } catch { /* already gone */ }
  }
}

// --------------------------------------------------------------- node resolver
function resolveBuildNode() {
  if (isDeployBuildNode(process.versions.node)) return process.execPath

  warn(`the build does not run on Node ${process.versions.node}. Locating a supported Node 22…`)
  if (process.env.DEPLOY_NODE && existsSync(process.env.DEPLOY_NODE)) {
    log(`using DEPLOY_NODE=${process.env.DEPLOY_NODE}`)
    return process.env.DEPLOY_NODE
  }
  const found = findNvmNode22()
  if (found) { log(`using Node 22 at ${found}`); return found }
  die('no supported Node 22 found (>= 22.22.3). Install it (nvm install 22) or set DEPLOY_NODE to its binary.')
}

// Scan known version-manager stores for the highest v22.x node binary Nuxt supports.
function findNvmNode22() {
  const roots = []
  if (process.env.NVM_HOME) roots.push(process.env.NVM_HOME)                       // nvm-windows (custom path)
  if (process.env.NVM_DIR) roots.push(join(process.env.NVM_DIR, 'versions', 'node')) // nvm (posix, custom)
  if (IS_WIN) roots.push(join(homedir(), 'AppData', 'Roaming', 'nvm'))
  else roots.push(join(homedir(), '.nvm', 'versions', 'node'), '/usr/local/n/versions/node')

  const hits = []
  for (const root of roots) {
    if (!root || !existsSync(root)) continue
    let entries
    try { entries = readdirSync(root) } catch { continue }
    for (const name of entries) {
      const m = /^v?(22)\.(\d+)\.(\d+)$/.exec(name)
      if (!m || !supportsNuxt(name)) continue
      const bin = IS_WIN ? join(root, name, 'node.exe') : join(root, name, 'bin', 'node')
      if (existsSync(bin)) hits.push({ minor: Number(m[2]), patch: Number(m[3]), bin })
    }
  }
  hits.sort((a, b) => (b.minor - a.minor) || (b.patch - a.patch))
  return hits[0]?.bin || null
}

// ----------------------------------------------------------------------- pm2
function pm2(args, { check = false } = {}) {
  const bin = IS_WIN ? 'pm2.cmd' : 'pm2'
  const r = spawnSync(bin, args, { cwd: REPO, encoding: 'utf8', shell: IS_WIN })
  if (check && r.status !== 0) warn(`pm2 ${args.join(' ')} exited ${r.status}: ${(r.stderr || '').trim()}`)
  return r
}

function pm2RollingReload() {
  // Cluster reload starts replacement workers before retiring the old ones.
  //
  // Reload from the ECOSYSTEM FILE, not from the app name. Reloading by name
  // reuses the process definition pm2 already has stored, so any change to
  // ecosystem.config.js — a new `node_args`, a changed instance count — never
  // reaches production. That is how the dashboard ran for a day with no heap
  // cap after the cap had already been committed and deployed (2026-09-04).
  // Verified on the 167 host: editing `node_args` and reloading from the file
  // moves what `pm2 describe` reports; reloading by name does not.
  //
  // Do NOT add --update-env. That flag is a different thing: it re-reads the
  // SHELL environment, and reusing the launch env is what preserves app/.env
  // values. Reloading from the file re-reads the config, not the shell.
  const r = pm2(['reload', ECOSYSTEM, '--only', PM2_APP])
  if (r.status === 0) return

  // Starting a genuinely missing app is safe. If the app exists, however, a
  // failed rolling reload must trigger rollback — a blind restart would turn a
  // deploy problem into the exact full-site interruption this script prevents.
  const described = pm2(['describe', PM2_APP])
  if (described.status === 0) {
    throw new Error(`pm2 rolling reload failed: ${(r.stderr || r.stdout || 'unknown error').trim()}`)
  }
  const started = pm2(['start', ECOSYSTEM, '--only', PM2_APP])
  if (started.status !== 0) {
    throw new Error(`pm2 start failed: ${(started.stderr || started.stdout || 'unknown error').trim()}`)
  }
}

function pm2RestartForRecovery() {
  // Recovery-only fallback after files have already been restored.
  const restarted = pm2(['restart', PM2_APP])
  if (restarted.status === 0) return
  const started = pm2(['start', ECOSYSTEM, '--only', PM2_APP], { check: true })
  if (started.status !== 0) {
    throw new Error(`pm2 recovery start failed: ${(started.stderr || started.stdout || 'unknown error').trim()}`)
  }
}

// --------------------------------------------------------------- env for smoke
function parseEnvFile(file) {
  const out = {}
  if (!existsSync(file)) return out
  for (const raw of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const eq = line.indexOf('=')
    if (eq === -1) continue
    let val = line.slice(eq + 1).trim()
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1)
    out[line.slice(0, eq).trim()] = val
  }
  return out
}

// ---------------------------------------------------------------------- http
async function probe(port, path) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, { signal: AbortSignal.timeout(HEALTH_PROBE_TIMEOUT_MS) })
    if (res.status !== 200) return { ok: false, reason: `HTTP ${res.status}` }
    const json = await res.json().catch(() => null)
    const contracts = json?.data?.contracts
    if (!Array.isArray(contracts) || contracts.length < 1) return { ok: false, reason: 'no data rows' }
    return { ok: true }
  }
  catch (e) { return { ok: false, reason: e.message } }
}

/**
 * Pide el índice y los sitemaps que salen de la base. Un sitemap roto contesta 200 con cero URLs:
 * ningún chequeo de estado lo ve. El 24-12-2026 salieron vacíos y el deploy los dio por buenos.
 */
async function checkSitemaps(port) {
  const read = async (path) => {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, { signal: AbortSignal.timeout(SITEMAP_TIMEOUT_MS) })
    if (res.status !== 200) throw new Error(`${path}: HTTP ${res.status}`)
    return res.text()
  }
  try {
    const index = await read('/sitemap_index.xml')
    for (const name of REQUIRED_SITEMAPS) {
      const path = `/__sitemap__/${name}.xml`
      if (!index.includes(`${path}</loc>`)) return { ok: false, reason: `sitemap index does not list ${path}` }
      if (!(await read(path)).includes('<loc>')) return { ok: false, reason: `${path} has no URLs` }
    }
    return { ok: true }
  }
  catch (e) { return { ok: false, reason: `sitemaps: ${e.message}` } }
}

async function waitHealthy(port, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs
  let last = 'no attempt'
  // `/api/contracts` is Redis-backed. A per-stage nonce ensures deployment
  // checks exercise this process + Mongo instead of accepting an old cache hit.
  const healthPath = `${HEALTH_PATH}&__deploy_health=${encodeURIComponent(`${HEALTH_NONCE}-${label}`)}`
  while (Date.now() < deadline) {
    const r = await probe(port, healthPath)
    if (r.ok) return true
    last = r.reason
    await new Promise(res => setTimeout(res, 2000))
  }
  warn(`${label}: not healthy within ${timeoutMs / 1000}s (last: ${last})`)
  return false
}

// -------------------------------------------------------------------- fs swap
function safeRename(from, to) {
  for (let i = 0; i < 5; i++) {
    try { renameSync(from, to); return }
    catch (e) {
      if (i === 4) throw e
      warn(`rename ${from} -> ${to} failed (${e.code}); retrying`)
      sleep(1000)
    }
  }
}

// V8's default old-space ceiling (~2GB on the 167 box, independent of the box's
// actual 11GB) OOM-killed the Nitro server build outright — attempt 5/5, staging
// bundle missing, live site untouched by the guarantee above but no deploy went
// out either. So the build needs more than the default. It must not get half the
// machine, though: the build runs ON the production box, beside the very workers
// it is replacing.
//
// The old ceiling was 6144 MB, and half of the 167 box resolves to 5980 MB. The
// site does not have that to give. Measured during the 2026-09-04 deploys, the
// build reached 3.9 GB of RSS and a full core, the box went into swap, and the
// site answered 502 for the ~4 minutes the build lasted — while the local worker
// still answered 200. Nothing was wedged; the box was simply oversubscribed.
//
// 4096 MB is twice the ceiling that actually failed, and it leaves the two
// capped workers (1 GB of heap each) plus mongod's 2 GB WiredTiger cache room to
// keep serving. Raise it only with a measurement, and check `free -m` on 167
// first. An operator's own NODE_OPTIONS (if it already sets
// --max-old-space-size) wins — this only fills the gap when nothing was asked for.
function buildHeapMb() {
  const halfSystemMb = Math.floor(totalmem() / 1024 / 1024 / 2)
  return Math.max(2048, Math.min(4096, halfSystemMb))
}

// Ceder CPU y disco a los workers que están sirviendo.
//
// El build compite por 6 cores con dos workers de SSR que ya usan un core cada
// uno. `nice` no lo hace más lento cuando la caja está libre: sólo lo manda al
// fondo de la cola cuando hay con quién competir, que es exactamente el caso
// durante un deploy. `ionice -c3` hace lo mismo con el disco, que importa porque
// el build escribe cientos de MB en .output-next mientras mongod lee sus índices.
//
// Los dos son opcionales a propósito: si el binario no está, o no es Linux, el
// build corre igual sin prefijo.
function buildLauncher(buildNode) {
  if (IS_WIN) return { cmd: buildNode, prefix: [] }
  const prefix = []
  if (hasBin('nice')) prefix.push('nice', '-n', '19')
  if (hasBin('ionice')) prefix.push('ionice', '-c3')
  if (!prefix.length) return { cmd: buildNode, prefix: [] }
  return { cmd: prefix[0], prefix: [...prefix.slice(1), buildNode] }
}

function hasBin(name) {
  return spawnSync('sh', ['-c', `command -v ${name}`], { encoding: 'utf8' }).status === 0
}

function buildEnv() {
  const existing = process.env.NODE_OPTIONS || ''
  if (existing.includes('max-old-space-size')) return { ...process.env, NITRO_OUTPUT_DIR: NEXT }
  const heapMb = buildHeapMb()
  log(`build heap: --max-old-space-size=${heapMb} (no NODE_OPTIONS override set)`)
  return {
    ...process.env,
    NITRO_OUTPUT_DIR: NEXT,
    NODE_OPTIONS: `${existing} --max-old-space-size=${heapMb}`.trim(),
  }
}

// -------------------------------------------------------------------- build
function build(buildNode) {
  const liveEntry = join(OUTPUT, 'server', 'index.mjs')
  const liveMtimeBefore = mtimeOf(liveEntry)
  for (let attempt = 1; attempt <= BUILD_RETRIES; attempt++) {
    log(`build attempt ${attempt}/${BUILD_RETRIES} (node ${buildNode === process.execPath ? process.versions.node : buildNode})`)
    rmrf(NEXT)
    rmrf(NUXT_CACHE)
    const { cmd, prefix } = buildLauncher(buildNode)
    if (prefix.length) log(`build priority: ${cmd} ${prefix.slice(0, -1).join(' ')} (cede CPU y disco a los workers)`)
    const r = spawnSync(cmd, [...prefix, NUXT_BIN, 'build'], {
      cwd: APP,
      stdio: 'inherit',
      env: buildEnv(),
    })
    const nextOk = existsSync(join(NEXT, 'server', 'index.mjs'))
    if (r.status === 0 && nextOk) { log(`build succeeded on attempt ${attempt}`); return true }
    // Guard: if staging stayed empty but the LIVE .output changed, NITRO_OUTPUT_DIR
    // is not being honored — the build wrote over live. Bail before serving it.
    if (!nextOk && mtimeOf(liveEntry) !== liveMtimeBefore) {
      die('NITRO_OUTPUT_DIR not honored: staging empty but live .output changed during build. Aborting (build-config regression).', 4)
    }
    warn(`build attempt ${attempt} failed (exit ${r.status}, staging bundle ${nextOk ? 'present' : 'MISSING'})`)
  }
  return false
}

// Keep the previous build's hashed server chunks and browser assets as fallback
// files in the staged output. During pm2's rolling overlap an old worker can
// still lazy-import one of its chunks, and an already-open browser can request
// an old asset. Hashes make this merge collision-safe: the new build always wins.
function mergePreviousBuildFallbacks() {
  if (!existsSync(OUTPUT)) return
  log('merging previous hashed chunks/assets into staging for rolling compatibility')
  cpSync(OUTPUT, NEXT, {
    recursive: true,
    force: false,
    errorOnExist: false,
    filter: keepStagedSymlink,
  })
}

/**
 * Saltá un symlink del build viejo cuando el build nuevo ya tiene uno en ese lugar.
 *
 * `force: false` NO alcanza para los symlinks. Nitro enlaza `node_modules/<pkg>` a
 * `.nitro/<pkg>@<versión>`. Si los dos builds apuntan al mismo destino relativo, `cpSync` lanza
 * ERR_FS_CP_SYMLINK_TO_SUBDIRECTORY («cannot overwrite .nitro/mquery@5.0.1 with
 * .nitro/mquery@5.0.1») y el deploy muere antes del swap. Pasó el 17-12-2026 en el run
 * 50167383100. Reproducido en node:22-alpine. El symlink del build nuevo siempre gana.
 */
function keepStagedSymlink(src, dest) {
  try {
    if (!lstatSync(src).isSymbolicLink()) return true
    lstatSync(dest)
    return false
  }
  catch {
    return true
  }
}

// -------------------------------------------------------------- smoke (verify)
async function smoke(dir) {
  const entry = join(dir, 'server', 'index.mjs')
  if (!existsSync(entry)) return { ok: false, reason: 'server/index.mjs missing' }
  // Deploy .env is authoritative for app vars (Mongo/Firebase) over a possibly
  // stale shell env, so smoke validates the DB pm2 will actually use.
  const env = {
    ...process.env,
    ...parseEnvFile(ENV_FILE),
    NODE_ENV: 'production',
    PORT: String(SMOKE_PORT),
    NITRO_PORT: String(SMOKE_PORT),
    HOST: '127.0.0.1',
  }
  const child = spawn(process.execPath, [entry], { env, stdio: 'ignore' })
  try {
    const deadline = Date.now() + SMOKE_TIMEOUT_MS
    let last = 'no attempt'
    while (Date.now() < deadline) {
      if (child.exitCode !== null) return { ok: false, reason: `smoke server exited early (code ${child.exitCode})` }
      const smokeHealthPath = `${HEALTH_PATH}&__deploy_health=${encodeURIComponent(`${HEALTH_NONCE}-smoke`)}`
      const r = await probe(SMOKE_PORT, smokeHealthPath)
      if (r.ok) {
        const sitemaps = await checkSitemaps(SMOKE_PORT)
        if (!sitemaps.ok) return sitemaps
        const routes = listPageRoutes()
        const { broken, silent } = await brokenPages(`http://127.0.0.1:${SMOKE_PORT}`, routes)
        // Una página puede tumbar el proceso: después de eso nadie contesta y ninguna da 500.
        const after = await probe(SMOKE_PORT, smokeHealthPath)
        if (!after.ok) return { ok: false, reason: `smoke server stopped answering while opening pages (${after.reason})` }
        if (silent.length) warn(`pages not verified, no answer: ${silent.join(', ')}`)
        // Si el sitio en vivo da el mismo 500, la causa es un dato, no este build: frenarlo impediría el arreglo.
        const live = broken.length ? await brokenPages(`http://127.0.0.1:${PORT}`, broken.map(path => ({ path, session: false }))) : { broken: [] }
        if (live.broken.length) warn(`pages already broken on the live site: ${live.broken.join(', ')}`)
        const fresh = broken.filter(path => !live.broken.includes(path))
        if (fresh.length) return { ok: false, reason: `pages answer HTTP 500: ${fresh.join(', ')}` }
        log(`${routes.filter(route => !route.session).length} pages opened, none broken by this build`)
        return { ok: true }
      }
      last = r.reason
      await new Promise(res => setTimeout(res, 2000))
    }
    return { ok: false, reason: `not healthy within ${SMOKE_TIMEOUT_MS / 1000}s (last: ${last})` }
  }
  finally {
    if (child.exitCode === null) {
      try { child.kill('SIGKILL') } catch { /* already gone */ }
      // Wait for the OS to reap it (and release any handles on the staging dir)
      // before the caller renames NEXT.
      await new Promise((res) => { child.once('exit', res); setTimeout(res, 3000) })
    }
  }
}

// -------------------------------------------------------------- swap / rollback
// Moves NEXT into OUTPUT while old cluster workers keep serving, retaining the
// old build at PREV until the replacement workers pass the health gate. On ANY
// partial failure it restores a serving OUTPUT and throws.
function swapInPlace() {
  if (existsSync(PREV)) {
    rmrf(PREV)
    if (existsSync(PREV)) throw new Error(`cannot clear ${PREV}; aborting swap (live .output untouched)`)
  }
  const hadOutput = existsSync(OUTPUT)
  if (hadOutput) safeRename(OUTPUT, PREV) // step A
  try {
    safeRename(NEXT, OUTPUT) // step B
  }
  catch (e) {
    if (hadOutput && !existsSync(OUTPUT) && existsSync(PREV)) {
      warn(`swap step B failed (${e.message}); restoring previous .output`)
      try { safeRename(PREV, OUTPUT) }
      catch (e2) { throw new Error(`swap failed AND restore failed: ${e2.message}. MANUAL INTERVENTION NEEDED.`) }
    }
    throw e
  }
}

function rollback() {
  warn('ROLLING BACK to previous build')
  if (!existsSync(PREV)) die('rollback impossible: no .output-prev. Investigate manually.', 2)
  // Move the bad build aside while its workers can still answer, restore the
  // previous files, then roll workers back without a full-process stop.
  rmrf(FAILED)
  if (existsSync(OUTPUT)) { try { safeRename(OUTPUT, FAILED) } catch { rmrf(OUTPUT) } }
  try { safeRename(PREV, OUTPUT) }
  catch (e) {
    if (!existsSync(OUTPUT) && existsSync(FAILED)) { try { safeRename(FAILED, OUTPUT) } catch { /* nothing left to try */ } }
    pm2RestartForRecovery()
    die(`rollback rename failed: ${e.message}. MANUAL INTERVENTION NEEDED.`, 2)
  }
  try { pm2RollingReload() }
  catch (e) {
    warn(`rolling rollback failed (${e.message}); using recovery restart`)
    pm2RestartForRecovery()
  }
  rmrf(FAILED)
  pm2(['save'])
}

// ---------------------------------------------------------------------- main
async function main() {
  log(`repo=${REPO} dryRun=${DRY_RUN} os=${platform()} node=${process.versions.node}`)
  acquireLock()
  // die() calls process.exit(), which bypasses the promise .finally below, so
  // release the (ownership-checked) lock synchronously on any exit path.
  process.on('exit', releaseLock)

  const buildNode = resolveBuildNode()

  if (!build(buildNode)) die(`build failed after ${BUILD_RETRIES} attempts. Live site untouched.`)
  mergePreviousBuildFallbacks()

  log('smoke-booting staged build…')
  const s = await smoke(NEXT)
  if (!s.ok) die(`staged build failed verification: ${s.reason}. Live site untouched.`)
  log('staged build serves data ✓')

  if (DRY_RUN) { log('dry-run: skipping swap + pm2. Staged build is at .output-next.'); return }

  // ---- atomic files swap + rolling workers (with restore-on-failure) ----
  log('swapping .output …')
  try {
    swapInPlace()
  }
  catch (e) {
    // swapInPlace restored the previous .output (when one existed).
    pm2(['save'])
    die(`swap failed: ${e.message}. Restored previous build.`, 3)
  }
  try {
    pm2RollingReload()
  }
  catch (e) {
    warn(`rolling reload failed after swap: ${e.message}`)
    rollback()
    const back = await waitHealthy(PORT, ROLLBACK_TIMEOUT_MS, 'post-reload-rollback')
    die(`deploy reload failed — rolled back (rollback healthy: ${back}).`, 3)
  }
  pm2(['save'])

  // ---- health + auto-rollback ----
  log(`health-checking :${PORT} …`)
  if (!await waitHealthy(PORT, HEALTH_TIMEOUT_MS, 'post-deploy')) {
    rollback()
    const back = await waitHealthy(PORT, ROLLBACK_TIMEOUT_MS, 'post-rollback')
    die(`deploy unhealthy — rolled back (rollback healthy: ${back}).`, 3)
  }

  rmrf(PREV) // clean; PREV only needed during the health window
  log('deploy OK — site healthy ✓')
}

main()
  .catch(e => die(`unexpected: ${e?.stack || e}`))
  .finally(releaseLock)
