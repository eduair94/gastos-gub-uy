/**
 * Compara los tipos que publica `/openapi.json` con lo que la API responde.
 *
 * El 24-12-2026 la especificación decía que `organism-groups` devuelve una lista y que
 * `items[].id` es texto. Un cliente generado con ella fallaba con la primera respuesta.
 *
 * Lee sólo los GET públicos con su ejemplo, de a uno por segundo.
 *
 * Run: BASE_URL=https://conlatuya.checkleaked.cc npx tsx tests/integration/test-openapi-live.ts
 */
import assert from 'node:assert/strict'

const BASE = process.env.BASE_URL ?? 'http://localhost:3600'
type Schema = Record<string, any>

async function main(): Promise<void> {
  const spec = await (await fetch(`${BASE}/openapi.json`)).json() as Schema

  const deref = (node: Schema | undefined): Schema => {
    let current = node
    while (current?.$ref) current = current.$ref.split('/').slice(1).reduce((at: Schema, key: string) => at[key], spec)
    if (!current?.allOf) return current ?? {}
    const parts: Schema[] = current.allOf.map(deref)
    return {
      ...Object.assign({}, ...parts, current),
      properties: Object.assign({}, ...parts.map(part => part.properties), current.properties),
      required: [...parts, current].flatMap(part => part.required ?? []),
    }
  }

  const matches: Record<string, (value: unknown) => boolean> = {
    object: v => typeof v === 'object' && v !== null && !Array.isArray(v),
    array: Array.isArray,
    string: v => typeof v === 'string',
    integer: Number.isInteger,
    number: v => typeof v === 'number',
    boolean: v => typeof v === 'boolean',
    null: v => v === null,
  }

  function mismatches(node: Schema, value: unknown, at: string): string[] {
    const schema = deref(node)
    const types: string[] = [schema.type ?? []].flat()
    if (types.length && !types.some(type => matches[type]?.(value))) {
      return [`${at}: ${value === null ? 'null' : typeof value}, documentado ${types.join('|')}`]
    }
    if (schema.enum && !schema.enum.includes(value)) return [`${at}: ${JSON.stringify(value)} fuera del enum`]
    if (Array.isArray(value)) return value.slice(0, 5).flatMap(item => mismatches(schema.items ?? {}, item, `${at}[]`))
    if (typeof value !== 'object' || value === null) return []
    const row = value as Record<string, unknown>
    return [
      ...(schema.required ?? []).filter((key: string) => !(key in row)).map((key: string) => `${at}.${key}: falta`),
      ...Object.entries<Schema>(schema.properties ?? {}).flatMap(([key, child]) =>
        key in row ? mismatches(child, row[key], `${at}.${key}`) : []),
    ]
  }

  const problems: string[] = []
  let checked = 0
  const plain = Object.entries<Schema>(spec.paths)
    .filter(([, item]) => item.get && !item.get.security)
    .map(([path, item]) => ({ path, item, extra: {} as Record<string, string> }))
  // La respuesta cambia de forma con el filtro: sin él, los totales son null.
  const filtered = [
    { path: '/api/contacts/export', extra: { format: 'json' } },
    { path: '/api/contactos/export', extra: { format: 'json' } },
    { path: '/api/contracts/stats', extra: { tag: 'award' } },
    { path: '/api/contracts/stats', extra: { year: '2024', buyerIds: '98-1', tag: 'award' } },
    { path: '/api/v1/tenders/changes', extra: { since: '2026-12-01' } },
    { path: '/api/v1/awards/changes', extra: { since: 'ayer' } },
  ].map(c => ({ ...c, item: spec.paths[c.path] as Schema }))
  for (const { path, item, extra } of [...plain, ...filtered]) {
    let url = path
    const query = new URLSearchParams(extra)
    for (const raw of item.get.parameters ?? []) {
      const param = deref(raw)
      const example = param.example ?? param.schema?.example
      if (example === undefined) continue
      if (param.in === 'path') url = url.replace(`{${param.name}}`, encodeURIComponent(String(example)))
      else if (param.required) query.set(param.name, String(example))
    }
    if (url.includes('{')) continue // sin ejemplo no hay qué pedir

    // Pedí archivos chicos. La descarga predeterminada es CSV aunque también admita JSON.
    const suppliers = path === '/api/contacts/export'
    const buyers = path === '/api/contactos/export'
    if (suppliers) query.set('search', 'SACEEM')
    if (buyers) query.set('q', 'ANTEL')
    const response = await fetch(`${BASE}${url}?${query}`)
    const documented = item.get.responses[response.status]
    if (!documented) problems.push(`${path}: código ${response.status} sin documentar`)
    const content = deref(documented).content
    if (suppliers || buyers) {
      assert.equal(response.status, 200, path)
      const json = query.get('format') === 'json'
      const type = json ? 'application/json' : 'text/csv'
      assert.equal(response.headers.get('content-type')?.split(';')[0], type, path)
      const schema = content?.[type]?.schema
      assert.equal(schema?.format, 'binary', path)
      const file = await response.text()
      problems.push(...mismatches(schema, file, path))
      if (json) {
        const rows = JSON.parse(file)
        assert.ok(Array.isArray(rows) && rows.length > 0, path)
        assert.equal(response.headers.get('x-export-total'), String(rows.length), path)
        if (suppliers) assert.ok(rows.every(row => typeof row.neverAwarded === 'boolean'), path)
      }
      else {
        assert.ok(file.startsWith(suppliers ? 'Nombre,RUT,Adjudicó,' : 'Organismo,ID,Grupo,'), path)
      }
    }
    else {
      const schema = content?.['application/json']?.schema
      if (schema) problems.push(...mismatches(schema, await response.json(), path))
    }
    checked += 1
    await new Promise(done => setTimeout(done, 1000))
  }

  assert.ok(checked > 20, `sólo ${checked} rutas con ejemplo`)
  assert.deepEqual([...new Set(problems)], [])
  console.log(`test-openapi-live OK: ${checked} rutas`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
