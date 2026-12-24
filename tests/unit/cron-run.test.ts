/**
 * Un deploy no deja la analítica cortada hasta la corrida siguiente. Sin base ni red.
 * Run: npx tsx tests/unit/cron-run.test.ts
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { isInterrupted } from '../../src/jobs/lib/cron-run'

assert.equal(isInterrupted(null), true, 'sin registro, se corre')
assert.equal(isInterrupted({}), true, 'empezó y no terminó')
assert.equal(isInterrupted({ finishedAt: new Date() }), false)

// `markStarted` reemplaza el documento: el `finishedAt` de la corrida anterior no puede quedar.
assert.match(readFileSync('src/jobs/lib/cron-run.ts', 'utf8'), /replaceOne\(\{ _id: job \}, \{ startedAt: new Date\(\) \}/)
// El servidor marca el final también cuando la corrida falla, y pregunta al arrancar.
const server = readFileSync('src/cronserver.ts', 'utf8')
assert.match(server, /finally \{\s*await markFinished\(ANALYTICS_RUN\)/)
assert.match(server, /setTimeout\(\(\) => \{\s*this\.resumeAnalytics\(\)/)

console.log('cron-run: OK')
process.exit(0)
