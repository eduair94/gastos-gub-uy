#!/usr/bin/env node
/**
 * Escribe en el `.env` del servidor lo que usa la búsqueda de contactos de proveedores: la clave del
 * rastreador que lee los sitios y la dirección del buscador. También la clave del lector de MEVIR.
 *
 * Lo corre el deploy. Cada valor viene del secreto del mismo nombre. Un secreto que falta no cambia
 * nada: quedarse sin el dato corta la búsqueda.
 * TRAMPA: el log del deploy es público. Nunca imprimas un valor.
 */
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { read, rewrite, save } from './lib/env-file.mjs'

const NAMES = ['CRAWL4AI_API_TOKEN', 'GOOGLE_SEARCH_URL', 'MEVIR_READER_TOKEN']

export function syncCrawlerEnv(source, text) {
  const values = Object.fromEntries(NAMES.map(name => [name, source[name]?.trim()]).filter(([, value]) => value))
  for (const [name, value] of Object.entries(values)) {
    if (/\s/.test(value)) throw new Error(`${name}: tiene espacios o saltos de línea`)
  }
  return Object.keys(values).length ? rewrite(text, Object.keys(values), values) : text
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = join(dirname(dirname(fileURLToPath(import.meta.url))), '.env')
  const before = read(file)
  const after = syncCrawlerEnv(process.env, before)
  if (after !== before) save(file, after)
  for (const name of NAMES) console.log(`[crawler] ${name}: ${process.env[name]?.trim() ? 'escrita' : 'sin secreto, no cambio nada'}`)
}
