#!/usr/bin/env node
/**
 * Arma `app/server/utils/site-pages.json`: el índice de las páginas escritas del sitio.
 *
 *   npm run build:site-pages                      # lee el sitio en vivo
 *   npm run build:site-pages -- http://[::1]:3600 # lee otro servidor
 *
 * Lo leen `/api/site/search` y `/api/site/page`. Guarda el título, la descripción y los subtítulos.
 * El texto completo se lee en el momento, así que un cambio de texto no obliga a correr esto.
 * Una página nueva sí: `tests/unit/site-pages.test.ts` falla si falta.
 */
import { readdirSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const BASE = (process.argv[2] ?? 'https://conlatuya.checkleaked.cc').replace(/\/$/, '')
const OUT = join(ROOT, 'app/server/utils/site-pages.json')

/** Páginas con sesión o de paso. No tienen nada que contestar. */
export const PRIVATE_PAGES = /^\/(?:app|auth|login|registro|recuperar|unsubscribe|newsletter|pedidos|asistente)(?:\/|$)/

/** `read_page` guarda el texto un día. Un tema retirado no puede seguir ahí: el MCP los lee por `list_publications`. */
const LIVE_PAGES = ['/seguimientos']

export function staticPages(root = ROOT) {
  const pages = readdirSync(join(root, 'app/pages'), { recursive: true })
    .map(file => String(file).replace(/\\/g, '/'))
    .filter(file => file.endsWith('.vue') && !file.includes('['))
    .map(file => `/${file.slice(0, -4)}`.replace(/\/index$/, '') || '/')
  return pages.filter(path => !PRIVATE_PAGES.test(path) && !LIVE_PAGES.includes(path)).sort()
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ', apos: '\'' }
const text = html => html.replace(/<[^>]+>/g, ' ')
  .replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(Number.parseInt(n, 16)))
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&(\w+);/g, (all, name) => ENTITIES[name] ?? all)
  .replace(/\s+/g, ' ').trim()

async function read(path) {
  const response = await fetch(`${BASE}${path}`, { signal: AbortSignal.timeout(20_000) })
  if (!response.ok) throw new Error(`${path}: ${response.status}`)
  const html = await response.text()
  const main = html.slice(html.indexOf('id="contenido"'), html.lastIndexOf('</main>'))
  const headings = [...main.matchAll(/<h[23][^>]*>([\s\S]*?)<\/h[23]>/g)].map(m => text(m[1])).filter(Boolean)
  return {
    path,
    title: text(/<h1[^>]*>([\s\S]*?)<\/h1>/.exec(main)?.[1] ?? '') || text(/<title>([\s\S]*?)<\/title>/.exec(html)?.[1] ?? ''),
    description: text(/<meta name="description" content="([^"]*)"/.exec(html)?.[1] ?? ''),
    headings: [...new Set(headings)].map(h => h.slice(0, 120)).slice(0, 24),
  }
}

async function main() {
  const pages = staticPages()
  const found = []
  // De a cuatro: cada página es un render en el servidor.
  for (let i = 0; i < pages.length; i += 4) found.push(...await Promise.all(pages.slice(i, i + 4).map(read)))
  writeFileSync(OUT, `${JSON.stringify(found, null, 1)}\n`)
  console.log(`${found.length} páginas → ${OUT}`)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((error) => {
    console.error(error.message)
    process.exit(1)
  })
}
