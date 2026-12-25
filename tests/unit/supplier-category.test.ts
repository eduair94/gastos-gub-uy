/**
 * La categoría publicada de un proveedor. Los casos son razones sociales reales, con la etiqueta
 * que el modelo les había puesto y lo que vendieron.
 * Corré con: npx tsx tests/unit/supplier-category.test.ts
 */
import assert from 'node:assert/strict'
import { hasLegalForm, publishedCategory, storedCategoriesFor } from '../../shared/utils/supplier-category'

for (const [name, stored, published] of [
  ['CIRCUITO SEIS CUCHILLA GRANDE S.A.', 'medio-digital', 'empresa'], // construye rutas
  ['MONTELECNOR SOCIEDAD ANONIMA', 'medio-tv', 'empresa'], // obra eléctrica
  ['NUEVA FRONTERA S.A.', 'medio-prensa', 'empresa'], // vigilancia
  ['JD&A SOCIEDAD POR ACCIONES SIMPLIFICADA', 'agencia-publicidad', 'empresa'], // ambulancias
  ['PRODUCTOR S.R.L', 'productora', 'empresa'], // ración para ganado
  ['INFOTEL SOC. EN COM. POR ACCIONES', 'medio-digital', null],
  ['CENTINELAS', 'medio-prensa', null], // refugios
  ['S A EMISORAS DE TELEVISION Y ANEXOS SAETA', 'medio-tv', 'medio-tv'],
  ['MONTE  CARLO TV S.A.', 'medio-tv', 'medio-tv'],
  ['EL PAIS S A', 'medio-prensa', 'medio-prensa'],
  ['CV MÍDIAS DIGITAIS S.A.', 'medio-digital', 'medio-digital'],
  ['YOUNG & RUBICAM  SOCIEDAD ANONIMA', 'agencia-publicidad', 'agencia-publicidad'],
  ['SIETEVEINTE S.R.L.', 'medio-tv', 'agencia-publicidad'],
  ['NEOROL S A', 'persona', 'empresa'],
  ['PAMAFE S R L', 'persona', 'empresa'],
  ['RODRIGUEZ ROSAS PABLO ANTONIO', 'persona', 'persona'],
  ['SALAS RAUL', 'persona', 'persona'],
  ['COOPERATIVA DE TRABAJO', 'cooperativa', 'cooperativa'],
  ['PLATTS', 'otro', null],
] as const) {
  assert.equal(publishedCategory(name, stored), published, name)
  // El filtro del directorio busca entre las guardadas que pueden dar la publicada.
  if (published) assert.ok(storedCategoriesFor(published).includes(stored), `${name}: el filtro la encuentra`)
}
assert.equal(publishedCategory('X', null), null)
assert.ok(hasLegalForm('LADISUL S A') && hasLegalForm('HECTOR JAVIER BELEN DUPUY SAS') && !hasLegalForm('LUCAS SARALEGUI'))

console.log('ok: una categoría se publica sólo si el nombre la sostiene')
