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
 */
export function useEmailLink(send: (token: string) => Promise<boolean>) {
  const route = useRoute()
  const token = computed(() => queryText(route.query.token))
  const state = ref<EmailLinkState>(token.value ? 'confirm' : 'invalid')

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

  return { state, confirm }
}
