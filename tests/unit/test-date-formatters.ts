/**
 * Los formateadores de fecha memoizados tienen que dar EXACTAMENTE lo mismo.
 *
 * `app/utils/contract.ts` construía un `Intl.DateTimeFormat` por llamada, en
 * tres sitios. Ahora son tres constantes de módulo. Es el mismo defecto que se
 * arregló en `app/utils/money.ts`, donde costaba el 21% del CPU de un worker.
 *
 * Lo que NO puede cambiar, además del formato: `timeZone: 'UTC'`. El feed
 * estampa hora local uruguaya con sufijo `Z`, así que formatear en la zona del
 * lector corre las fechas de medianoche un día para atrás. Esta prueba fija ese
 * comportamiento con casos explícitos.
 *
 * Corré: npx tsx tests/unit/test-date-formatters.ts
 */
import { contractYear, formatDate, formatDateLong, formatDateTime, hasTimeOfDay } from '../../app/utils/contract'

// ---------------------------------------------------------------- referencia
// Las opciones de la implementación anterior al 05-09-2026. Cada formateador se arma una sola vez:
// construirlo tarda unos 15 ms, y las 2.748 comparaciones pasaban el minuto con la máquina ocupada.
const intl = new Map<string, Intl.DateTimeFormat>()
function reference(options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = JSON.stringify(options)
  if (!intl.has(key)) intl.set(key, new Intl.DateTimeFormat('es-UY', options))
  return intl.get(key)!
}

function oldFormatDate(d?: Date | string | null): string {
  if (!d) return '—'
  const date = d instanceof Date ? d : new Date(d)
  if (Number.isNaN(date.getTime())) return '—'
  return reference({
    day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC',
  }).format(date)
}

function oldFormatDateLong(d?: Date | string | null): string {
  if (!d) return '—'
  const date = d instanceof Date ? d : new Date(d)
  if (Number.isNaN(date.getTime())) return '—'
  return reference({
    day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
  }).format(date)
}

function oldFormatDateTime(d?: Date | string | null): string {
  if (!d) return '—'
  const date = d instanceof Date ? d : new Date(d)
  if (Number.isNaN(date.getTime())) return '—'
  if (!hasTimeOfDay(date)) return oldFormatDate(date)
  return reference({
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC',
  }).format(date)
}

// ---------------------------------------------------------------------- casos
let failures = 0
let checks = 0

function same(label: string, got: string, want: string) {
  checks += 1
  if (got === want) return
  failures += 1
  console.error(`  FAIL ${label}\n       nuevo: ${JSON.stringify(got)}\n       viejo: ${JSON.stringify(want)}`)
}

const CASES: Array<Date | string | null | undefined> = [
  null, undefined, '', 'no-es-fecha', 'NaN',
  '2026-07-01T00:00:00.000Z',
  '2026-09-30T15:00:00.000Z',
  '2002-01-01T00:00:00.000Z',
  '2026-12-31T23:59:00.000Z',
  '2024-02-29T00:00:00.000Z',
  '2026-01-01T00:30:00.000Z',
  '2026-06-15T09:05:00.000Z',
  new Date('2026-07-01T00:00:00.000Z'),
  new Date('2026-03-08T12:00:00.000Z'),
  new Date(0),
]

console.log('casos explícitos:')
for (const c of CASES) {
  same(`formatDate(${String(c)})`, formatDate(c), oldFormatDate(c))
  same(`formatDateLong(${String(c)})`, formatDateLong(c), oldFormatDateLong(c))
  same(`formatDateTime(${String(c)})`, formatDateTime(c), oldFormatDateTime(c))
}
console.log(`  ${checks} comparaciones`)

// Barrido: un día de cada mes de cada año del corpus, más horas del día.
console.log('barrido del corpus (2002-2026):')
const before = checks
for (let y = 2002; y <= 2026; y++) {
  for (let m = 0; m < 12; m++) {
    for (const [d, h, min] of [[1, 0, 0], [15, 9, 5], [28, 23, 59]] as const) {
      const iso = new Date(Date.UTC(y, m, d, h, min)).toISOString()
      same(`formatDate(${iso})`, formatDate(iso), oldFormatDate(iso))
      same(`formatDateLong(${iso})`, formatDateLong(iso), oldFormatDateLong(iso))
      same(`formatDateTime(${iso})`, formatDateTime(iso), oldFormatDateTime(iso))
    }
  }
}
console.log(`  ${checks - before} comparaciones`)

// El UTC es la razón por la que existe este código. Fijalo con un caso duro:
// medianoche del 1 de julio NO puede mostrarse como 30 de junio.
console.log('la fecha de medianoche NO se corre un día:')
const midnight = formatDate('2026-07-01T00:00:00.000Z')
if (!midnight.includes('01')) {
  console.error(`  FAIL medianoche del 1 de julio se muestra como ${JSON.stringify(midnight)}`)
  failures += 1
}
else { console.log(`  ok  ${midnight}`) }
checks += 1

// Una hora de cierre se muestra tal cual la estampó el feed, sin convertir.
const closing = formatDateTime('2026-09-30T15:00:00.000Z')
if (!closing.includes('15:00')) {
  console.error(`  FAIL el cierre de las 15:00 se muestra como ${JSON.stringify(closing)}`)
  failures += 1
}
else { console.log(`  ok  ${closing}`) }
checks += 1

// Un contrato del 1.º de enero a medianoche UTC es de ese año, no del anterior.
if (contractYear({ date: '2026-01-01T00:00:00.000Z' }) !== 2026) {
  console.error('  FALLA  contractYear depende de la zona horaria de la máquina')
  failures += 1
}
checks += 1

// -------------------------------------------------------------- rendimiento
// El defecto era construir el formateador en cada llamada. Contra eso se compara: `oldFormatDate`
// también quedó memoizada, y medir una contra la otra daba el ruido de la máquina.
const sample = '2026-07-01T00:00:00.000Z'
function microsecondsPerCall(calls: number, run: () => void): number {
  const start = process.hrtime.bigint()
  for (let i = 0; i < calls; i++) run()
  return Number(process.hrtime.bigint() - start) / 1e3 / calls
}
const rebuilt = microsecondsPerCall(500, () => {
  new Intl.DateTimeFormat('es-UY', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(sample))
})
const memoized = microsecondsPerCall(20_000, () => { formatDate(sample) })

console.log('\nmicrosegundos por llamada a formatDate:')
console.log(`  construyendo el formateador: ${rebuilt.toFixed(1)}`)
console.log(`  reutilizándolo: ${memoized.toFixed(1)} (${(rebuilt / memoized).toFixed(1)}x)`)

if (failures > 0) {
  console.error(`\n${failures} de ${checks} comparaciones fallaron`)
  process.exit(1)
}
console.log(`\ntodas las ${checks.toLocaleString('es-UY')} comparaciones dieron igual`)

if (memoized * 2 > rebuilt) {
  console.error('\nformatDate tarda como si construyera el formateador en cada llamada')
  process.exit(1)
}
