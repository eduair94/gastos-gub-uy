// El job de contactos no recorre la base sin parar cuando no le queda nada para hacer.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createBatchPause, IDLE_PAUSE_MS } from '../../src/jobs/enrich/batch-pause'

const SHORT = 2_000

// Dos poblaciones: una vacía no alcanza, la otra todavía puede tener trabajo.
const both = createBatchPause(2, SHORT)
assert.equal(both(0), SHORT, 'la primera vacía pasa a la otra población')
assert.equal(both(0), IDLE_PAUSE_MS, 'las dos vacías: descansa')
assert.equal(both(0), IDLE_PAUSE_MS, 'sigue vacía: sigue descansando')
assert.equal(both(25), SHORT, 'apareció trabajo: vuelve el ritmo normal')
assert.equal(both(0), SHORT)
assert.equal(both(500), SHORT, 'una población con trabajo mantiene el ritmo')

const single = createBatchPause(1, SHORT)
assert.equal(single(0), IDLE_PAUSE_MS, 'con una sola población alcanza una tanda vacía')

// Una pausa pedida a mano más larga que el descanso se respeta.
assert.equal(createBatchPause(1, 2 * IDLE_PAUSE_MS)(0), 2 * IDLE_PAUSE_MS)

// Una ficha que falló o quedó sin leer es trabajo pendiente: se cuenta y no lleva al descanso.
const job = readFileSync(join(__dirname, '../../src/jobs/enrich-supplier-contacts.ts'), 'utf8')
assert.match(job, /nextPause\(processed \+ errors \+ unread\)/)

console.log('enrich-batch-pause: ok')
