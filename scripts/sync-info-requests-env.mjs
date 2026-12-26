#!/usr/bin/env node
/**
 * Escribe en el servidor los datos de los pedidos automáticos (Ley 18.381).
 *
 * Lo corre el deploy. Los valores vienen de los secretos `INFO_REQUESTS_*` del repo y van a `.env`.
 * El secreto de los enlaces va también a `app/.env`: el job firma y la web comprueba.
 *
 * Los secretos mandan: cada corrida reescribe estas variables. Borrar un secreto borra el dato del
 * servidor y apaga los pedidos. El resto de cada archivo no cambia.
 * TRAMPA: el log del deploy es público. Nunca imprimas un valor, sólo el nombre de la variable.
 */
import { chmodSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parse } from 'dotenv'

const LINK_SECRET = 'INFO_REQUESTS_LINK_SECRET'
const REQUIRED = [
  'INFO_REQUESTS_OWNER_NAME', 'INFO_REQUESTS_OWNER_ID', 'INFO_REQUESTS_OWNER_ADDRESS', 'INFO_REQUESTS_OWNER_CONTACT',
  'INFO_REQUESTS_SMTP_HOST', 'INFO_REQUESTS_SMTP_USER', 'INFO_REQUESTS_SMTP_PASS',
  'INFO_REQUESTS_NOTICE_EMAIL', LINK_SECRET,
]

const clean = value => value?.replace(/\s+/g, ' ').trim() ?? ''

function line(name, value) {
  // dotenv no tiene escapes: el valor va entre la primera comilla que no contiene.
  const quote = ['\'', '"', '`'].find(q => !value.includes(q))
  if (!quote) throw new Error(`${name}: tiene los tres tipos de comillas, sacale uno`)
  return `${name}=${quote}${value}${quote}`
}

/** Saca toda línea de `names`, también las repetidas, y agrega al final las de `values`. */
function rewrite(text, names, values) {
  const rest = text.replace(new RegExp(`^(?:${names.join('|')})=.*(?:\\r?\\n|$)`, 'gm'), '')
  const lines = Object.entries(values).map(([name, value]) => `${line(name, value)}\n`)
  return `${rest}${lines.length && rest && !rest.endsWith('\n') ? '\n' : ''}${lines.join('')}`
}

/** @returns {{ root: string, app: string, enabled: boolean, missing: string[] }} */
export function syncEnvs(source, rootText, appText) {
  const all = Object.fromEntries(REQUIRED.map(name => [name, clean(source[name])]))
  all.INFO_REQUESTS_SMTP_HOST ||= 'smtp.gmail.com'
  // El aviso va al buzón que firma: el envío de prueba ya demuestra que ese buzón es del dueño.
  all.INFO_REQUESTS_NOTICE_EMAIL ||= all.INFO_REQUESTS_SMTP_USER

  const values = Object.fromEntries(Object.entries(all).filter(([, value]) => value))
  const missing = REQUIRED.filter(name => !values[name])
  if (!parse(rootText).APP_BASE_URL) missing.push('APP_BASE_URL')
  const enabled = source.INFO_REQUESTS_ENABLED === 'true' && missing.length === 0
  const secret = values[LINK_SECRET]
  return {
    root: rewrite(rootText, [...REQUIRED, 'INFO_REQUESTS_ENABLED'], { ...values, INFO_REQUESTS_ENABLED: String(enabled) }),
    app: rewrite(appText, [LINK_SECRET], secret ? { [LINK_SECRET]: secret } : {}),
    enabled,
    missing,
  }
}

function read(file) {
  const bytes = readFileSync(file)
  const text = bytes.toString('utf8')
  if (!Buffer.from(text).equals(bytes)) throw new Error(`${file} no es UTF-8: no lo reescribo`)
  return text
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
  const before = files.map(read)
  const { root, app, enabled, missing } = syncEnvs(process.env, before[0], before[1])
  if (root !== before[0]) save(files[0], root)
  if (app !== before[1]) save(files[1], app)
  console.log(`[info-requests] pedidos automáticos: ${enabled ? 'encendidos' : 'apagados'}${missing.length ? `; falta: ${missing.join(', ')}` : ''}`)
}
