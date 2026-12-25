/** Corré con: npx tsx tests/unit/check-pages.test.ts */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { brokenPages } from '../../scripts/lib/check-pages.mjs'

async function main(): Promise<void> {
  const calls: Record<string, number> = {}
  const answers: Record<string, number[]> = { '/ok': [200], '/rota': [500, 500], '/una-vez': [500, 200], '/ocupada': [503, 503], '/app': [500, 500], '/lenta': [], '/tumba': [500] }
  const request = async (url: string): Promise<Response> => {
    const path = url.replace('http://x', '')
    const n = calls[path] = (calls[path] ?? 0) + 1
    const status = answers[path]![n - 1]
    if (!status) throw new Error('timeout')
    return new Response('', { status })
  }
  const routes = Object.keys(answers).map(path => ({ path, session: path === '/app' }))
  assert.deepEqual(await brokenPages('http://x', routes, request as typeof fetch), { broken: ['/rota', '/tumba'], silent: ['/lenta'] })
  assert.equal(calls['/app'], undefined, 'las páginas con sesión no se piden')
  assert.equal(calls['/ok'], 1)

  // El deploy lo corre antes del cambio, no después.
  const deploy = readFileSync(join(__dirname, '../../scripts/deploy-dashboard.mjs'), 'utf8')
  const smoke = deploy.slice(deploy.indexOf('async function smoke('), deploy.indexOf('// -------------------------------------------------------------- swap'))
  assert.match(smoke, /brokenPages\(/)
  console.log('check-pages: ok')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
