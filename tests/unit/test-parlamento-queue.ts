/**
 * La cola de /parlamento. Los casos salen de la base el 24/12/2026: dos videos de 8 y
 * 19 palabras ocupaban dos de los tres lugares de cada corrida, y tres sin subtítulos
 * taparon seis días la sesión del 15/12/2026.
 */
import assert from 'node:assert/strict'
import { DAILY_ATTEMPTS, isDue, MAX_ATTEMPTS, nextUp } from '../../shared/parlamento/queue'

const now = new Date('2026-12-24T21:40:00Z')
const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000)

assert.equal(isDue({}, now), true, 'una sesión nueva entra')
assert.equal(isDue({ transcriptWords: 19 }, now), false, 'un video de 19 palabras no vuelve a la cola')
assert.equal(isDue({ transcriptWords: 32_510, transcriptAttempts: 11 }, now), true, 'con transcripción sólo falta el resumen')
assert.equal(isDue({ transcriptAttempts: DAILY_ATTEMPTS - 1, transcriptTriedAt: daysAgo(0.5) }, now), true)
assert.equal(isDue({ transcriptAttempts: DAILY_ATTEMPTS }, now), true, 'las abandonadas antes de guardar la fecha se reintentan')
assert.equal(isDue({ transcriptAttempts: DAILY_ATTEMPTS, transcriptTriedAt: daysAgo(6) }, now), false, 'después, una vez por semana')
assert.equal(isDue({ transcriptAttempts: DAILY_ATTEMPTS, transcriptTriedAt: daysAgo(7) }, now), true)
assert.equal(isDue({ transcriptAttempts: MAX_ATTEMPTS, transcriptTriedAt: daysAgo(60) }, now), false, 'y en algún momento se deja')

const queue = [
  { id: 'reintento', transcriptAttempts: 5 },
  { id: 'corta', transcriptWords: 8 },
  { id: 'nueva', transcriptAttempts: 0 },
  { id: 'vieja sin probar' },
]
assert.deepEqual(
  nextUp(queue, now).map(session => session.id),
  ['nueva', 'vieja sin probar', 'reintento'],
  'los reintentos no tapan a las que nadie probó'
)

console.log('✓ parlamento: la cola no se traba ni abandona antes de tiempo')
