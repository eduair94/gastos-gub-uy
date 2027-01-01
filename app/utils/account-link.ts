import { fetchErrorStatus } from './fetch-error'

/**
 * Pide el correo con el diseño del sitio. Si el servidor no lo manda, lo manda Firebase: nadie se queda sin
 * entrar por un tope o por una falla del proveedor de correo. Sólo una dirección mal escrita se dice en el acto.
 */
export async function requestAccountLink(viaSite: () => Promise<unknown>, viaFirebase: () => Promise<void>): Promise<void> {
  try {
    await viaSite()
  }
  catch (error) {
    if (fetchErrorStatus(error) === 400) throw Object.assign(new Error('auth/invalid-email'), { code: 'auth/invalid-email' })
    await viaFirebase()
  }
}
