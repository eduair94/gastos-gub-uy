/** Cambia variables de un `.env` sin tocar el resto del archivo. Nunca imprime un valor. */
import { chmodSync, readFileSync, renameSync, writeFileSync } from 'node:fs'

function line(name, value) {
  // dotenv no tiene escapes: el valor va entre la primera comilla que no contiene.
  const quote = ['\'', '"', '`'].find(q => !value.includes(q))
  if (!quote) throw new Error(`${name}: tiene los tres tipos de comillas, sacale uno`)
  return `${name}=${quote}${value}${quote}`
}

/** Saca toda línea de `names`, también las repetidas, y agrega al final las de `values`. */
export function rewrite(text, names, values) {
  const rest = text.replace(new RegExp(`^(?:${names.join('|')})=.*(?:\\r?\\n|$)`, 'gm'), '')
  const lines = Object.entries(values).map(([name, value]) => `${line(name, value)}\n`)
  return `${rest}${lines.length && rest && !rest.endsWith('\n') ? '\n' : ''}${lines.join('')}`
}

export function read(file) {
  const bytes = readFileSync(file)
  const text = bytes.toString('utf8')
  if (!Buffer.from(text).equals(bytes)) throw new Error(`${file} no es UTF-8: no lo reescribo`)
  return text
}

export function save(file, text) {
  const next = `${file}.next`
  writeFileSync(next, text, { mode: 0o600 })
  chmodSync(next, 0o600)
  renameSync(next, file)
}
