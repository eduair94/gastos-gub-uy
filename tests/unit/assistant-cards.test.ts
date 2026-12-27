// Lo que se dibuja en el chat: tarjetas desde los datos, texto del modelo sin HTML ajeno, instrucciones.
// Run: npx tsx tests/unit/assistant-cards.test.ts
import assert from 'node:assert/strict'
import { blocksFor, MAX_CARDS } from '../../app/utils/assistant/cards'
import { createMarkdown, plainText } from '../../app/utils/assistant/markdown'
import en from '../../app/i18n/locales/en.json'
import es from '../../app/i18n/locales/es.json'
import { FAILURES } from '../../app/utils/assistant/failure'
import { PROVIDERS } from '../../app/utils/assistant/providers'
import { cardKind, FAMILY_ICONS, familyOf, followUpKeys, SERIES_TOOLS, STARTERS, stepDetail, systemPrompt } from '../../app/utils/assistant/site'
import { tools } from '../../packages/mcp/src/tools'
import { shapeResult } from '../../packages/mcp/src/shape'

const SITE = 'https://sitio.example'
const output = (name: string, data: unknown, source = '') => ({ name, text: shapeResult({ success: true, data }, { site: SITE, source }) })
const contracts = output('list_contracts', { contracts: Array.from({ length: 9 }, (_, i) => ({
  id: `adjudicacion-${i}`, ocid: `o-${i}`, date: '2024-03-02T12:00:00.000Z', amount: { primaryAmount: 1000 * (i + 1) },
  buyer: { id: '3-3', name: 'Ejército' }, tender: { title: `Compra número ${i}` },
})) })

const mentioned = blocksFor([contracts], `La compra [número 2](${SITE}/contracts/adjudicacion-2) costó $ 3.000.`, SITE, SERIES_TOOLS)
assert.deepEqual(mentioned, [{ kind: 'cards', cards: [{ url: '/contracts/adjudicacion-2', title: 'Compra número 2', detail: 'Ejército', amount: 3000, date: '2024-03-02' }] }])
assert.deepEqual(blocksFor([contracts], 'No encontré nada parecido.', SITE, SERIES_TOOLS), [])
const all = Array.from({ length: 9 }, (_, i) => `/contracts/adjudicacion-${i}`).join(' ')
assert.equal((blocksFor([contracts], all, SITE, SERIES_TOOLS)[0] as any).cards.length, MAX_CARDS)
// `/buyers/3-3` no es `/buyers/3-33`.
const buyers = output('list_buyers', { buyers: [{ buyerId: '3-3', name: 'Uno corto' }, { buyerId: '3-33', name: 'Otro largo' }] })
assert.deepEqual((blocksFor([buyers], `ver ${SITE}/buyers/3-33.`, SITE, SERIES_TOOLS)[0] as any).cards.map((c: any) => c.url), ['/buyers/3-33'])
// Un texto de afuera no puede fabricar una tarjeta a otro sitio.
assert.deepEqual(blocksFor([{ name: 'x', text: JSON.stringify({ pageUrl: 'https://otro.example/a', title: 'Falsa tarjeta' }) }], 'Falsa tarjeta', SITE, SERIES_TOOLS), [])
assert.deepEqual(blocksFor([{ name: 'x', text: 'Error: 503' }], 'x', SITE, SERIES_TOOLS), [])

const trend = output('get_spending_trend', { years: [2022, 2023, 2024, 2025].map(year => ({ year, nominalUyu: year, realUyu: year * 2, partial: year === 2025 })) })
assert.deepEqual(blocksFor([trend], '', SITE, SERIES_TOOLS), [{ kind: 'series', points: [2022, 2023, 2024].map(year => ({ year, value: year * 2 })), real: true }])
const other = output('get_buyer', { yearly: [2022, 2023, 2024].map(year => ({ year, totalAmount: year })) })
assert.deepEqual(blocksFor([trend, other], '', SITE, SERIES_TOOLS), [], 'dos sumas sin nombre no se dibujan')
// Una lectura posterior sin suma no borra la anterior.
assert.equal(blocksFor([other, output('get_buyer', { name: 'Sin años' })], '', SITE, SERIES_TOOLS).filter(block => block.kind === 'series').length, 1)
assert.deepEqual(blocksFor([{ ...trend, name: 'otra' }], '', SITE, SERIES_TOOLS), [])

const render = createMarkdown(SITE)
assert.ok(!/<script|<img|onerror/.test(render('<script>x</script>\n\n<img src=x onerror=y>\n\n![a](https://malo.example/?d=1)')))
assert.ok(!/href/.test(render('[x](javascript:alert(1)) [y](data:text/html,1) [z](//malo.example)')))
// Un texto de terceros que el modelo repite no puede traer una etiqueta propia, en ningún lugar.
// `marked` da por escapado lo que sigue a `<kbd>`, `<code>`, `<pre>` y `<script>`.
const PAYLOADS = ['<img/src=x onerror=alert(1)>', '<svg/onload=alert(1)>', '<a/onclick=alert(1)>', '<iframe src=//malo.example>', '<p onmouseover=alert(1)>', '&lt;img src=x&gt;']
const PLACES = [(x: string) => x, (x: string) => `Hola ${x}`, (x: string) => `- ${x}`, (x: string) => `# ${x}`, (x: string) => `> ${x}`, (x: string) => `| a |\n|---|\n| ${x} |`, (x: string) => `[${x}](https://a.uy)`, (x: string) => `[a](https://a.uy "${x}")`, (x: string) => `**${x}**`, (x: string) => `\`${x}\``, (x: string) => `\`\`\`${x}\n${x}\n\`\`\``]
const OURS = /<\/?(?:p|br|strong|em|del|ul|ol|li|h3|h4|blockquote|thead|tbody|tr|th|td|table|pre|code|hr)>|<div class="chat-table" tabindex="0" role="group">|<\/div>|<a href="https:\/\/a\.uy" target="_blank" rel="noopener noreferrer nofollow">|<\/a>|<code class="language-[^"<>]*">/g
for (const payload of PAYLOADS)
  for (const raw of ['', 'kbd', 'code', 'pre', 'script', 'a', 'b'])
    for (const place of PLACES) {
      const text = place(raw ? `<${raw}>${payload}</${raw}>` : payload)
      const rest = render(text).replace(OURS, '')
      assert.ok(!rest.includes('<'), `una etiqueta ajena sale cruda: ${text} → ${render(text)}`)
    }
assert.equal(render('a &amp; b & c <br> d'), '<p>a &amp; b &amp; c <br> d</p>\n')
for (const href of ['/\\malo.example', `${SITE}//malo.example`, '//malo.example', '</\t/malo.example>']) assert.ok(!/data-path|href="\//.test(render(`[x](${href})`)), href)
assert.match(render(`[c](${SITE}/contracts/1)`), /href="\/contracts\/1" data-path="\/contracts\/1"/)
assert.match(render('[f](https://impo.com.uy)'), /target="_blank" rel="noopener noreferrer nofollow"/)
assert.match(render('|a|b|\n|-|-|\n|1|2|'), /<div class="chat-table" tabindex="0" role="group"><table>/)
assert.ok(!render('[a](https://x.example/"onmouseover="y)').includes('"onmouseover'))

// Cada herramienta tiene un paso con ícono. Las que suman por año existen.
for (const tool of tools) assert.ok(FAMILY_ICONS[familyOf(tool.name)], tool.name)
for (const name of SERIES_TOOLS) assert.ok(tools.some(tool => tool.name === name), `no existe ${name}`)
assert.equal(familyOf('find_supplier_contacts'), 'contacts')
assert.equal(familyOf('search_site'), 'pages')
assert.equal(familyOf('list_contracts'), 'contracts')
assert.equal(stepDetail({ limit: 5, search: 'ambulancia' }), 'ambulancia')
assert.equal(cardKind('/suppliers/1').key, 'supplier')
assert.deepEqual(followUpKeys([{ url: '/about', title: 'x' }]), [])
assert.equal(followUpKeys([{ url: '/suppliers/1', title: 'Saceem' }])[0]!.key, 'assistant.next.supplier.a')

const prompt = systemPrompt({ instructions: 'SITIO', language: 'Spanish', today: '2026-12-26', page: { path: '/contracts/1', title: 'Compra' }, short: false, note: '' })
assert.match(prompt, /SITIO[\s\S]*Compra/)

assert.equal(plainText('Hubo **4.265 compras** en *total*:\n\n| Año | Monto |\n|---|---|\n| 2024 | $ 1 |\n\n- [Una](https://x.uy/a)\n<img src=x>'), 'Hubo 4.265 compras en total:\nAño, Monto\n2024, $ 1\nUna')

// La tarjeta de un contrato se llama como lo comprado, no como el trámite ni el proveedor.
const bought = output('list_contracts', { contracts: [{ id: 'adjudicacion-7', ocid: 'o-7', tender: { title: 'Compra Directa 7/2024' }, supplier: { name: 'Una SA' }, awards: [{ items: [{ description: 'AMBULANCIA' }, { description: 'AMBULANCIA' }] }] }] })
assert.equal((blocksFor([bought], '', SITE, SERIES_TOOLS)[0] as any).cards[0].title, 'AMBULANCIA')
// El año en curso no va: parece una caída.
const now = new Date().getFullYear()
const running = output('contract_stats', { byYear: [3, 2, 1, 0].map(ago => ({ year: now - ago, count: 1, value: 10 })) })
assert.deepEqual((blocksFor([running], '', SITE, SERIES_TOOLS)[0] as any).points.map((p: any) => p.year), [now - 3, now - 2, now - 1])

// Los textos con clave armada: `i18n-contract` sólo ve las claves escritas enteras.
const records = ['contracts', 'suppliers', 'buyers', 'llamados', 'products', 'parlamento'].map(path => cardKind(`/${path}/1`))
const keys = [
  ...[...FAILURES, 'open', 'noRoom'].map(key => `fail.${key}`),
  ...Object.keys(FAMILY_ICONS).map(key => `step.${key}`),
  ...records.flatMap(({ key }) => [`card.${key}`, `next.${key}.a`, `next.${key}.b`]),
  'card.page',
  ...['page', ...STARTERS.map(([key]) => key)].map(key => `start.${key}`),
  ...Object.keys(PROVIDERS).map(key => `engine.${key}`),
  ...['type', 'size', 'unreadable', 'many'].map(key => `attach.${key}`),
  ...['browser', 'account', 'nowhere'].map(key => `history.home.${key}`),
]
for (const [language, messages] of Object.entries({ es, en })) {
  for (const key of keys) {
    const text = key.split('.').reduce<any>((node, part) => node?.[part], messages.assistant)
    assert.equal(typeof text, 'string', `falta assistant.${key} en ${language}`)
  }
}
console.log('assistant-cards: ok')
