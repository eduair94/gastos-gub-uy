#!/usr/bin/env node
/**
 * Falla si una página deja una cantidad aberrante de espacio vacío.
 *
 *   npm run check:empty-space                                   # sitio en vivo, Chrome propio
 *   npm run check:empty-space -- --base http://localhost:3600   # dev server
 *   npm run check:empty-space -- --cdp http://127.0.0.1:19222   # un Chrome ya abierto
 *   npm run check:empty-space -- --only analytics --part 1/3    # un recorte de rutas
 *   npm run check:empty-space -- --panels                       # sólo menús y diálogos
 *
 * Recorre TODAS las rutas de `app/pages`. Una ruta nueva entra sola. Una ruta nueva
 * con parámetro necesita un ejemplo en `scripts/lib/page-routes.mjs`: sin él, falla.
 * Después abre los menús y los diálogos de `scripts/lib/page-panels.mjs` y mide cada uno.
 * Las páginas con sesión no se miden: sin cuenta, el sitio muestra el ingreso.
 * Los topes viven en `scripts/lib/empty-space-limits.mjs`.
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { measureEmptySpace } from './lib/empty-space.mjs'
import { LIMITS, SCREENS } from './lib/empty-space-limits.mjs'
import { PANELS } from './lib/page-panels.mjs'
import { listPageRoutes } from './lib/page-routes.mjs'

const argv = process.argv.slice(2)
const arg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`)
  return i === -1 ? fallback : argv[i + 1]
}
const BASE = arg('base', 'https://conlatuya.checkleaked.cc').replace(/\/$/, '')
const CHROMES = [
  process.env.CHROME_PATH,
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
]
// Una carga por vez y con pausa: el sitio limita los pedidos por IP.
const PAUSE_MS = 1200
const SETTLE_MS = 1500
const LOAD_MS = 30_000
const COMMAND_MS = 60_000

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

/** Arranca un Chrome sin ventana y devuelve su dirección CDP. */
async function launchChrome() {
  const bin = CHROMES.find(path => path && existsSync(path))
  if (!bin) throw new Error('No hay Chrome. Definí CHROME_PATH o pasá --cdp.')
  const profile = mkdtempSync(join(tmpdir(), 'empty-space-'))
  const child = spawn(bin, [
    '--headless=new', '--remote-debugging-port=0', '--no-first-run', '--disable-gpu',
    `--user-data-dir=${profile}`, 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] })
  const stop = async () => {
    const gone = child.exitCode === null ? new Promise(resolve => child.once('exit', resolve)) : null
    child.kill()
    await Promise.race([gone, sleep(5000)])
    // Los procesos hijos de Chrome siguen escribiendo un momento después de que muere.
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
    }
    catch (error) {
      console.warn(`Quedó un perfil temporal: ${error.message}`)
    }
  }
  const address = await new Promise((resolve, reject) => {
    let out = ''
    child.stderr.on('data', (chunk) => {
      out += chunk
      const hit = out.match(/ws:\/\/([^/]+)\//)
      if (hit) resolve(`http://${hit[1]}`)
    })
    child.on('exit', code => reject(new Error(`Chrome salió con ${code}: ${out.slice(-400)}`)))
    setTimeout(() => reject(new Error('Chrome no abrió el puerto en 20 s')), 20_000).unref()
  }).catch(async (error) => {
    await stop()
    throw error
  })
  return { address, stop }
}

/** Conexión CDP mínima: manda comandos y espera eventos. */
async function connect(url) {
  const ws = new WebSocket(url)
  await new Promise((resolve, reject) => {
    ws.onopen = resolve
    ws.onerror = () => reject(new Error(`No se pudo abrir ${url}`))
  })
  let id = 0
  const pending = new Map()
  const waiting = new Set()
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data)
    if (m.id) {
      pending.get(m.id)?.(m)
      pending.delete(m.id)
      return
    }
    for (const w of [...waiting]) w(m)
  }
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const n = ++id
    const timer = setTimeout(() => reject(new Error(`${method}: Chrome no respondió`)), COMMAND_MS)
    pending.set(n, (m) => {
      clearTimeout(timer)
      if (m.error) reject(new Error(`${method}: ${m.error.message}`))
      else resolve(m.result)
    })
    ws.send(JSON.stringify({ id: n, method, params, ...(sessionId && { sessionId }) }))
  })
  const event = (method, sessionId, ms, accept = () => true) => new Promise((resolve) => {
    const done = (m) => {
      waiting.delete(on)
      clearTimeout(timer)
      resolve(m)
    }
    const on = m => m.method === method && m.sessionId === sessionId && accept(m.params) && done(m)
    const timer = setTimeout(() => done(null), ms)
    waiting.add(on)
  })
  return { send, event, close: () => ws.close() }
}

/** Abre una ventana propia en un contexto vacío, sin tocar las de nadie más. */
async function openPage(address) {
  const { webSocketDebuggerUrl } = await (await fetch(`${address}/json/version`)).json()
  const cdp = await connect(webSocketDebuggerUrl.replace(/^ws:\/\/[^/]+/, address.replace(/^http/, 'ws')))
  const { browserContextId } = await cdp.send('Target.createBrowserContext', { disposeOnDetach: true })
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank', newWindow: true, browserContextId })
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true })
  const send = (method, params) => cdp.send(method, params, sessionId)
  await send('Page.enable')
  await send('Network.enable')
  await send('Emulation.setFocusEmulationEnabled', { enabled: true })
  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
    return result.value
  }
  return {
    evaluate,
    screen: s => send('Emulation.setDeviceMetricsOverride', { width: s.width, height: s.height, deviceScaleFactor: 1, mobile: false }),
    async open(url) {
      const loaded = cdp.event('Page.loadEventFired', sessionId, LOAD_MS)
      const answered = cdp.event('Network.responseReceived', sessionId, LOAD_MS, p => p.type === 'Document' && p.requestId === p.loaderId)
      const { errorText } = await send('Page.navigate', { url })
      if (errorText) throw new Error(errorText)
      if (!await loaded) throw new Error(`no terminó de cargar en ${LOAD_MS / 1000} s`)
      // Una página de error es corta y pasaría los topes sin ser la que se pidió.
      const status = (await answered)?.params.response.status
      if (status !== 200) throw new Error(`respondió ${status}`)
      // El contenido diferido entra recién cuando se lo ve: recorrer y volver arriba.
      await evaluate(`(async () => {
        const wait = ms => new Promise(r => setTimeout(r, ms))
        for (let y = 0, n = 0; y < document.documentElement.scrollHeight && n < 25; y += innerHeight * 2, n++) { scrollTo(0, y); await wait(40) }
        scrollTo(0, 0)
        await wait(${SETTLE_MS})
        for (let n = 0; n < 40 && document.querySelector('main .v-skeleton-loader'); n++) await wait(250)
      })()`)
      const at = await evaluate('decodeURIComponent(location.pathname)')
      if (at !== new URL(url).pathname) throw new Error(`terminó en ${at}`)
    },
    /** Desde una página en blanco: ir a un `#` de la misma dirección no vuelve a cargarla. */
    async blank() {
      // Sin esperar esta carga, `open` toma su aviso por el de la página que sigue.
      const loaded = cdp.event('Page.loadEventFired', sessionId, LOAD_MS)
      await send('Page.navigate', { url: 'about:blank' })
      if (!await loaded) throw new Error('la página en blanco no cargó')
    },
    /** Hace clic en cada paso y espera que aparezca el panel. */
    async show({ steps, panel }) {
      const missing = await evaluate(`(async () => {
        const wait = ms => new Promise(r => setTimeout(r, ms))
        const find = async (selector) => {
          for (let n = 0; n < 40; n++) {
            const el = [...document.querySelectorAll(selector)].find(e => e.checkVisibility({ visibilityProperty: true }))
            if (el) return el
            await wait(250)
          }
        }
        for (const selector of ${JSON.stringify(steps)}) {
          const el = await find(selector)
          if (!el) return selector
          el.click()
          await wait(300)
        }
        if (!await find(${JSON.stringify(panel)})) return ${JSON.stringify(panel)}
        await wait(${SETTLE_MS})
      })()`)
      if (missing) throw new Error(`no apareció ${missing}`)
    },
    async close() {
      await cdp.send('Target.disposeBrowserContext', { browserContextId }).catch(() => {})
      cdp.close()
    },
  }
}

const [part, parts] = arg('part', '1/1').split('/').map(Number)
const only = arg('only', '')
const all = listPageRoutes()
const skipped = all.filter(r => r.session)
const routes = all
  .filter(r => !r.session && !argv.includes('--panels'))
  .filter(r => r.path.includes(only))
  .filter((_, i) => i % parts === part - 1)
const panels = PANELS
  .flatMap(p => SCREENS.filter(s => !p.screens || p.screens.includes(s.name)).map(screen => ({ ...p, screen })))
  .filter(p => p.path.includes(only) || p.name.includes(only))
  .filter((_, i) => i % parts === part - 1)
if (!routes.length && !panels.length) throw new Error(`Nada coincide con --only ${only}`)

const chrome = arg('cdp') ? { address: arg('cdp').replace(/\/$/, ''), stop: async () => {} } : await launchChrome()
let page
let bad = 0
const measure = async (label, screen, panel = '') => {
  const r = await page.evaluate(`(${measureEmptySpace})(${JSON.stringify(LIMITS)}, ${JSON.stringify(panel)})`)
  if (!r.ink) throw new Error(`en ${screen.name} no pintó nada`)
  if (argv.includes('--verbose')) console.log(`${label} ${screen.name} alto=${r.height}`)
  for (const f of r.found) {
    bad++
    console.error(`${label}  ${screen.name}  ${f.kind} ${f.size}px (tope ${f.limit})  ${f.where}  y=${f.at}`)
  }
}
try {
  page = await openPage(chrome.address)
  for (const { file, path } of routes) {
    try {
      await page.screen(SCREENS[0])
      await page.open(BASE + path)
      for (const s of SCREENS) {
        await page.screen(s)
        await sleep(700)
        await measure(path, s)
      }
    }
    catch (error) {
      bad++
      console.error(`${path}  no se pudo medir (${file}): ${error.message}`)
    }
    await sleep(PAUSE_MS)
  }
  for (const p of panels) {
    try {
      await page.screen(p.screen)
      await page.blank()
      await page.open(BASE + p.path)
      await page.show(p)
      await measure(`${p.path} [${p.name}]`, p.screen, p.panel)
    }
    catch (error) {
      bad++
      console.error(`${p.path} [${p.name}]  ${p.screen.name}  no se pudo medir (${p.file}): ${error.message}`)
    }
    await sleep(PAUSE_MS)
  }
}
finally {
  await page?.close()
  await chrome.stop()
}
if (bad) {
  console.error(`\n${bad} hueco(s) sobre el tope en ${routes.length} páginas y ${panels.length} paneles. Los topes: scripts/lib/empty-space-limits.mjs`)
  process.exit(1)
}
if (skipped.length) console.log(`Sin medir, piden sesión: ${skipped.map(r => r.path).join(' ')}`)
console.log(`Espacio vacío bajo el tope en ${routes.length} páginas × ${SCREENS.length} pantallas y ${panels.length} paneles.`)
