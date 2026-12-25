/** Corré con: npx tsx tests/unit/job-alert.test.ts */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { SENTRY_DSN, alertJobFailure, envelope, failureReason } from '../../src/services/job-alert'

const read = (path: string): string => readFileSync(join(__dirname, '../..', path), 'utf8')

const log = `Using MongoDB URI: mongodb://admin:Secreta1@localhost:27017/x
❌ SICE catalog import failed: AxiosError: Request failed with status code 403
    at settle (/root/x.cjs:2090:12)
}`
assert.equal(failureReason(log), '❌ SICE catalog import failed: AxiosError: Request failed with status code 403')
assert.equal(failureReason('Error: mongodb://admin:Secreta1@localhost no contesta a juan@x.uy'), 'Error: mongodb://***@localhost no contesta a [correo]')
assert.equal(failureReason(`Error con la clave ${'a1'.repeat(20)}`), 'Error con la clave [clave]')
assert.equal(failureReason(''), 'sin detalle')

const [head, item, event] = envelope('jobs/x', 1, log).split('\n').map(l => JSON.parse(l))
assert.equal(head.event_id, event.event_id)
assert.deepEqual(item, { type: 'event' })
assert.deepEqual(event.fingerprint, ['cron', 'jobs/x'])
assert.ok(!JSON.stringify(event).includes('Secreta1'))

async function main(): Promise<void> {
  const sent: string[] = []
  const send = (async (url: string) => {
    sent.push(url)
    return new Response('{}')
  }) as unknown as typeof fetch
  const t = 1e12
  assert.equal(await alertJobFailure('jobs/x', 1, log, send, t), true)
  assert.equal(await alertJobFailure('jobs/x', 1, log, send, t + 60_000), false, 'la misma tarea calla doce horas')
  assert.equal(await alertJobFailure('jobs/y', 1, log, send, t + 60_000), true)
  assert.equal(await alertJobFailure('jobs/x', 1, log, send, t + 13 * 3600_000), true)
  assert.deepEqual([...new Set(sent)], ['https://o565953.ingest.us.sentry.io/api/4512654481096704/envelope/'])

  console.warn = () => {}
  const down = (async () => { throw new Error('sin red') }) as unknown as typeof fetch
  assert.equal(await alertJobFailure('jobs/z', 1, log, down, t), false, 'no lanza')

  // Va al mismo proyecto que el sitio, y sale del único lugar por donde pasan las tareas.
  assert.ok(read('app/nuxt.config.ts').includes(SENTRY_DSN))
  assert.match(read('src/cronserver.ts'), /void alertJobFailure\(script, code, stderr\)/)
  console.log('job-alert: ok')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
