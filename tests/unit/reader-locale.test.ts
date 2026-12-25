/**
 * Los números y las fechas van en el formato del idioma del lector.
 *
 * El 24-12-2026 `/en` escribía «$ 516.393» y «23 dic. 2026». En español, `/analytics/agenda`
 * escribía el dólar «40.123».
 */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { formatDate, formatDateTime } from '../../app/utils/contract'
import { formatCount, formatDecimal, formatMoney, formatNumber } from '../../app/utils/money'
import { readerLocale, withReaderLocale } from '../../app/utils/reader-locale'

const plain = (s: string) => s.replace(/\s/g, ' ')
const en = <T>(fn: () => T) => withReaderLocale('en', fn)

assert.equal(readerLocale(), 'es-UY', 'fuera de la app vale el español')
assert.equal(formatNumber(516393), '516.393')
assert.equal(en(() => formatNumber(516393)), '516,393')
assert.equal(plain(formatMoney(1234.5, 'USD', { decimals: true })), 'US$ 1.234,50')
assert.equal(plain(en(() => formatMoney(1234.5, 'USD', { decimals: true }))), 'US$ 1,234.50')
assert.equal(plain(formatMoney(77_610_000_000, 'UYU', { compact: true })), '$ 77,61 mil M')
assert.equal(plain(en(() => formatMoney(77_610_000_000, 'UYU', { compact: true }))), '$ 77.61 bn')
assert.equal(formatCount(44917), '44,9 mil')
assert.equal(en(() => formatCount(44917)), '44.9 k')
assert.equal(formatDecimal(40.1234, 3), '40,123')
assert.equal(en(() => formatDecimal(40.1234, 3)), '40.123')
assert.equal(en(() => formatDate('2026-07-01T00:00:00.000Z')), '01 Jul 2026')
assert.match(formatDate('2026-07-01T00:00:00.000Z'), /^0?1 jul/)
assert.match(en(() => formatDateTime('2026-07-01T15:30:00.000Z')), /15:30/)

// El idioma forzado termina con la función, también si falla.
assert.throws(() => en(() => { throw new Error('x') }))
assert.equal(readerLocale(), 'es-UY')

// `tryUseNuxtApp` manda dentro de la app.
;(globalThis as Record<string, unknown>).tryUseNuxtApp = () => ({ $i18n: { locale: { __v_isRef: true, value: 'en' } } })
assert.equal(readerLocale(), 'en-GB')
delete (globalThis as Record<string, unknown>).tryUseNuxtApp

// Nadie arma el número a mano: `toFixed` escribe punto en español y `.replace('.', ',')` coma en inglés.
const APP = join(__dirname, '../../app')
const byHand = ['pages', 'components', 'composables'].flatMap(dir =>
  readdirSync(join(APP, dir), { recursive: true, encoding: 'utf8' })
    .filter(f => /\.(vue|ts)$/.test(f))
    .filter(f => /toFixed\(\d\)\.replace\('\.', ','\)|\.toLocale(Date|Time)?String\(|Intl\.(Number|DateTime)Format\('es-UY'/.test(readFileSync(join(APP, dir, f), 'utf8')))
    .map(f => `${dir}/${f}`.replace(/\\/g, '/')))
assert.deepEqual(byHand, ['pages/investigaciones/documento-fa.vue'], 'los números usan formatNumber, formatMoney o formatDecimal')

// Vuetify trae sus propios textos. Sin idioma mostraba «Sort by» en las tablas del celular.
const vuetify = readFileSync(join(APP, 'plugins/vuetify.ts'), 'utf8')
assert.match(vuetify, /locale: \{ locale: 'es'/)
assert.match(vuetify, /vuetify\.locale\.current\.value = code/, 'el idioma de Vuetify sigue al del sitio')

console.log('reader-locale: OK')
