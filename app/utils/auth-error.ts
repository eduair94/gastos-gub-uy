/** El usuario cerró la ventana de Google. No es un error: la página no muestra nada. */
const SILENT = new Set(['auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/user-cancelled'])

/**
 * Código de Firebase → clave de i18n. Cada mensaje dice qué hacer después.
 * NUNCA digas cuál de los dos datos falló, ni si el email tiene cuenta: los códigos que lo
 * revelan comparten un mensaje.
 */
const MESSAGE_KEYS: Record<string, string> = {
  'auth/invalid-credential': 'auth.errors.credentials',
  'auth/invalid-login-credentials': 'auth.errors.credentials',
  'auth/wrong-password': 'auth.errors.credentials',
  'auth/user-not-found': 'auth.errors.credentials',
  'auth/invalid-email': 'auth.errors.email',
  'auth/missing-email': 'auth.errors.email',
  'auth/missing-password': 'auth.errors.password',
  'auth/weak-password': 'auth.errors.weakPassword',
  'auth/email-already-in-use': 'auth.errors.register',
  'auth/too-many-requests': 'auth.errors.tooMany',
  'auth/network-request-failed': 'auth.errors.network',
  'auth/popup-blocked': 'auth.errors.popup',
  'auth/operation-not-supported-in-this-environment': 'auth.errors.popup',
  'auth/web-storage-unsupported': 'auth.errors.popup',
}

/**
 * Mensaje para un error de Firebase o del endpoint de sesión.
 * Devuelve '' cuando no hay nada para mostrar.
 */
export function authError(e: unknown, t: (key: string) => string): string {
  const code = (e as { code?: string })?.code || ''
  if (SILENT.has(code)) return ''

  const server = e as { data?: { statusMessage?: string }, statusMessage?: string }
  if (server?.data?.statusMessage) return server.data.statusMessage

  return t(MESSAGE_KEYS[code] ?? 'auth.genericError')
}

/** Los códigos que dicen si un email tiene cuenta. Un extraño no tiene que poder averiguarlo. */
const REVEALS_ACCOUNT = new Set(['auth/user-not-found', 'auth/user-disabled'])

/**
 * El mensaje para un pedido de contraseña nueva que falló, o `null` si hay que mostrar el mismo
 * aviso que en el éxito. Sin esto, un email vacío o sin conexión leía «te enviamos instrucciones».
 */
export function resetError(error: unknown, t: (key: string) => string): string | null {
  const code = (error as { code?: string } | null)?.code ?? ''
  return REVEALS_ACCOUNT.has(code) ? null : authError(error, t)
}

/**
 * El código de Firebase que corresponde a una negativa de `/api/auth/email-link`, o `null` si el
 * servidor no pudo mandar el correo y conviene probar con Firebase.
 */
export function linkErrorCode(status: number): string | null {
  if (status === 400) return 'auth/invalid-email'
  if (status === 429) return 'auth/too-many-requests'
  return null
}
