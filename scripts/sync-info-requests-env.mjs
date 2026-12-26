#!/usr/bin/env node
/**
 * Escribe en el servidor los datos de los pedidos automáticos (Ley 18.381).
 *
 * Lo corre el deploy. Los valores vienen de los secretos `INFO_REQUESTS_*` del repo y van a `.env`.
 * El secreto de los enlaces va también a `app/.env`: el job firma y la web comprueba.
 *
 * Un secreto vacío no borra lo que ya está. Con un dato de menos, los pedidos quedan apagados.
 * TRAMPA: el log del deploy es público. Nunca imprimas un valor, sólo el nombre de la variable.
 */
import { chmodSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parse } from 'dotenv'

const LINK_SECRET = 'INFO_REQUESTS_LINK_SECRET'
const REQUIRED = [
  'INFO_REQUESTS_OWNER_NAME', 'INFO_REQUESTS_OWNER_ID', 'INFO_REQUESTS_OWNER_ADDRESS', 'INFO_REQUESTS_OWNER_CONTACT',
  'INFO_REQUESTS_SMTP_HOST', 'INFO_REQUESTS_SMTP_USER', 'INFO_REQUESTS_SMTP_PASS',
  'INFO_REQUESTS_NOTICE_EMAIL', LINK_SECRET, 'APP_BASE_URL',
]

const clean = value => value?.replace(/\s+/g, ' ').trim() ?? ''

function line(name, value) {
  // dotenv no tiene escapes: el valor va entre la primera comilla que no contiene.
  const quote = ['\'', '"', '`'].find(q => !value.includes(q))
  if (!quote) throw new Error(`${name}: tiene los tres tipos de comillas, sacale uno`)
  return `${name}=${quote}${value}${quote}`
}

function upsert(text, values) {
  let out = text
  for (const [name, value] of Object.entries(values)) {
    const next = line(name, value)
    const existing = new RegExp(`^${name}=.*$`, 'm')
    if (existing.test(out)) out = out.replace(existing, () => next)
    else out += `${out && !out.endsWith('\n') ? '\n' : ''}${next}\n`
  }
  return out
}

/** @returns {{ root: string, app: string, enabled: boolean, missing: string[] }} */
export function syncEnvs(source, rootText, appText) {
  const given = Object.fromEntries(Object.keys(source)
    .filter(name => REQUIRED.includes(name) && name.startsWith('INFO_REQUESTS_') && clean(source[name]))
    .map(name => [name, clean(source[name])]))
  const now = { INFO_REQUESTS_SMTP_HOST: 'smtp.gmail.com', ...parse(rootText), ...given }
  // El aviso va al buzón que firma: el envío de prueba ya demuestra que ese buzón es del dueño.
  if (!now.INFO_REQUESTS_NOTICE_EMAIL && now.INFO_REQUESTS_SMTP_USER) now.INFO_REQUESTS_NOTICE_EMAIL = now.INFO_REQUESTS_SMTP_USER

  const missing = REQUIRED.filter(name => !now[name])
  const enabled = source.INFO_REQUESTS_ENABLED === 'true' && missing.length === 0
  const values = Object.fromEntries(REQUIRED
    .filter(name => name.startsWith('INFO_REQUESTS_') && now[name])
    .map(name => [name, now[name]]))
  return {
    root: upsert(rootText, { ...values, INFO_REQUESTS_ENABLED: String(enabled) }),
    app: now[LINK_SECRET] ? upsert(appText, { [LINK_SECRET]: now[LINK_SECRET] }) : appText,
    enabled,
    missing,
  }
}

function save(file, text) {
  const next = `${file}.next`
  writeFileSync(next, text, { mode: 0o600 })
  chmodSync(next, 0o600)
  renameSync(next, file)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const repo = dirname(dirname(fileURLToPath(import.meta.url)))
  const files = [join(repo, '.env'), join(repo, 'app/.env')]
  for (const file of files) if (!existsSync(file)) throw new Error(`falta ${file}`)
  const before = files.map(file => readFileSync(file, 'utf8'))
  const { root, app, enabled, missing } = syncEnvs(process.env, before[0], before[1])
  if (root !== before[0]) save(files[0], root)
  if (app !== before[1]) save(files[1], app)
  console.log(`[info-requests] pedidos automáticos: ${enabled ? 'encendidos' : 'apagados'}${missing.length ? `; falta: ${missing.join(', ')}` : ''}`)
}
