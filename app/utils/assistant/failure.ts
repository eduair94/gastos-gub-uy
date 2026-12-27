/**
 * Por qué no hubo respuesta. El núcleo sólo lleva el código: el texto lo pone la interfaz, en el
 * idioma de quien lee (`assistant.fail.*`).
 */
export const FAILURES = [
  'stopped', 'interrupted', 'timeout', 'connection', 'key', 'credit', 'busy', 'model', 'session',
  'popup', 'load', 'long', 'blocked', 'tools', 'rounds', 'failed',
] as const
export type FailureCode = typeof FAILURES[number]

export const isFailureCode = (value: unknown): value is FailureCode => FAILURES.includes(value as FailureCode)

export class ChatFailure extends Error {
  constructor(readonly code: FailureCode, readonly detail = '', options?: ErrorOptions) {
    super(detail ? `${code}: ${detail}` : code, options)
    this.name = 'ChatFailure'
  }
}

export const failureOf = (error: unknown): ChatFailure =>
  error instanceof ChatFailure ? error : new ChatFailure('failed', error instanceof Error ? error.message.slice(0, 200) : '', { cause: error })

/** Todas las palabras de un error de Puter, que llega con varias formas. */
export function wordsOf(error: unknown, depth = 0): string {
  if (typeof error === 'string' || typeof error === 'number') return String(error).toLowerCase()
  if (typeof error !== 'object' || !error || depth > 2) return ''
  const { code, errorCode, status, message, msg, error: inner } = error as Record<string, unknown>
  return [code, errorCode, status, message, msg, inner].map(one => wordsOf(one, depth + 1)).filter(Boolean).join(' ')
}
