#!/usr/bin/env node
/**
 * Escribe en el `.env` del servidor la clave del rastreador que lee los sitios de los proveedores.
 *
 * Lo corre el deploy. El valor viene del secreto `CRAWL4AI_API_TOKEN` del repo. Sin secreto no cambia
 * nada: quedarse sin clave corta la lectura de sitios.
 * TRAMPA: el log del deploy es público. Nunca imprimas el valor.
 */
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { read, rewrite, save } from './lib/env-file.mjs'

const NAME = 'CRAWL4AI_API_TOKEN'

export function syncCrawlerEnv(source, text) {
  const value = source[NAME]?.trim()
  if (!value) return text
  if (/\s/.test(value)) throw new Error(`${NAME}: tiene espacios o saltos de línea`)
  return rewrite(text, [NAME], { [NAME]: value })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = join(dirname(dirname(fileURLToPath(import.meta.url))), '.env')
  const before = read(file)
  const after = syncCrawlerEnv(process.env, before)
  if (after !== before) save(file, after)
  console.log(`[crawler] ${NAME}: ${process.env[NAME]?.trim() ? 'escrita' : 'sin secreto, no cambio nada'}`)
}
