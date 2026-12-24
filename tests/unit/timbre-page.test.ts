/**
 * La página del timbre profesional sale entera de la tabla oficial, y su título entra en Google.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { TIMBRE_VALUES_BY_SEMESTER } from '../../shared/timbre-values'
import { TIMBRE_ACTS, TIMBRE_SECTIONS } from '../../shared/timbre-acts'
import { TITLE_MAX, titleWithBrand } from '../../app/utils/seo-title'

const locale = (l: string) => JSON.parse(readFileSync(join(__dirname, `../../app/i18n/locales/${l}.json`), 'utf8'))

// El «Comparativo 2027» de la CJPPU tiene 19 renglones, cada uno con su valor de 2026 y de 2027.
const OFFICIAL: Record<string, [number, number]> = {
  escrito: [270, 290], declaracionJurada: [270, 290], escritoJudicialExceptuado: [44, 47],
  documentoTecnico: [650, 690], guiaSemovientes: [44, 47], receta: [44, 47],
  certificadoMedico: [170, 180], certificadoCertificador: [44, 47], certificadoPsicologico: [170, 180],
  analisisLaboratorio: [170, 180], examenDiagnostico: [170, 180], cirugiaMenor: [3690, 3920],
  cirugiaMayor: [6540, 6940], parto: [650, 690], libroRecetario: [4320, 4590], balance: [270, 290],
  librosComercio: [1690, 1790], proyectoInversion: [3690, 3920], activoFiscal: [16870, 17910],
}
assert.deepEqual(TIMBRE_ACTS.map(a => a.id).sort(), Object.keys(OFFICIAL).sort())
for (const act of TIMBRE_ACTS) {
  assert.ok(TIMBRE_SECTIONS.includes(act.section))
  const [y2026, y2027] = [2026, 2027].map(y => TIMBRE_VALUES_BY_SEMESTER[y]![1][act.grupo - 1])
  assert.deepEqual([y2026, y2027], OFFICIAL[act.id], act.id)
}

// Cada acto y cada sección tienen su texto en los dos idiomas: son claves armadas en tiempo de ejecución.
for (const l of ['es', 'en']) {
  const { timbre, seo } = locale(l)
  for (const act of TIMBRE_ACTS) assert.ok(timbre.act[act.id]?.name && timbre.act[act.id]?.note, `${l} ${act.id}`)
  for (const s of TIMBRE_SECTIONS) assert.ok(timbre.section[s], `${l} ${s}`)
  const fill = (s: string) => s.replaceAll('{latest}', '2027').replaceAll('{previous}', '2026').replaceAll('{general}', '$ 290').replaceAll('{generalPrev}', '$ 270')
  assert.ok(fill(seo.timbre.title).length <= TITLE_MAX, `${l} title`)
  assert.ok(fill(seo.timbre.description).length <= 165, `${l} description ${fill(seo.timbre.description).length}`)
}

// La marca acompaña al título sólo cuando entra.
const BRAND = 'Con la tuya, contribuyente'
assert.equal(titleWithBrand('Pauta oficial', BRAND), `Pauta oficial · ${BRAND}`)
assert.equal(titleWithBrand('Proveedores del Estado sancionados por Defensa del Consumidor', BRAND), 'Proveedores del Estado sancionados por Defensa del Consumidor')
assert.equal(titleWithBrand(`${BRAND} — Compras públicas del Uruguay`, BRAND), `${BRAND} — Compras públicas del Uruguay`)
assert.ok(titleWithBrand('Proveedores del Estado sancionados por Defensa del Consumidor', BRAND, { always: true }).endsWith(BRAND))

console.log('timbre-page.test OK')
