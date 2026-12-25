type EmailLinkState = 'confirm' | 'loading' | 'done' | 'invalid' | 'error'

/**
 * El enlace de un correo que cambia algo: una baja o un cambio de frecuencia.
 *
 * La página NUNCA actúa al cargar. Los antivirus de correo y las vistas previas abren cada enlace
 * antes que la persona, y algunos ejecutan JavaScript: una baja automática al cargar da de baja a
 * quien no la pidió. La persona confirma con un botón y recién ahí sale el pedido.
 *
 * El botón «Cancelar suscripción» del propio cliente de correo no pasa por acá: usa el `POST` de
 * un clic (RFC 8058), que ningún escáner manda.
 *
 * El token sale de la barra de direcciones al cargar: es una credencial, y la analítica, las
 * grabaciones de sesión y una captura de pantalla copian la URL. Queda en el historial de la pestaña
 * para que recargar la página no invalide el enlace.
 */
export function useEmailLink(send: (token: string) => Promise<boolean>) {
  const route = useRoute()
  const token = ref(queryText(route.query.token))
  const state = ref<EmailLinkState>(token.value ? 'confirm' : 'invalid')

  onMounted(() => {
    if (token.value) {
      const url = new URL(window.location.href)
      url.searchParams.delete('token')
      window.history.replaceState({ ...window.history.state, emailToken: token.value }, '', url)
      return
    }
    const kept = window.history.state?.emailToken
    if (typeof kept !== 'string' || !kept) return
    token.value = kept
    state.value = 'confirm'
  })

  async function confirm() {
    if (state.value === 'loading') return
    state.value = 'loading'
    try {
      state.value = await send(token.value) ? 'done' : 'invalid'
    }
    catch {
      state.value = 'error'
    }
  }

  return { state, confirm, token: readonly(token) }
}
