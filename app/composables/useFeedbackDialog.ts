// La puerta al buzón del sitio (components/FeedbackDialog.vue). Las entradas del pie, del menú móvil y
// de la página de error llaman a open(); el layout monta el diálogo recién en la primera apertura, así el
// pie no suma nada a la primera carga.
import type { FeedbackKind } from '#shared/feedback/site-feedback'

export type FeedbackSource = 'footer' | 'drawer' | 'error_page' | 'deeplink' | 'tracking'

interface FeedbackDialogState {
  open: boolean
  /** True desde la primera apertura: el layout monta el diálogo perezoso. */
  mounted: boolean
  kind: FeedbackKind
  source: FeedbackSource
  /** Date.now() de la apertura: el servidor descarta un envío de menos de 2 s. */
  openedAt: number
}

// El foco vuelve al botón que abrió el diálogo. Sólo existe en el navegador.
let returnFocus: HTMLElement | null = null

export function useFeedbackDialog() {
  const state = useState<FeedbackDialogState>('feedback:dialog', () => ({
    open: false,
    mounted: false,
    kind: 'suggestion',
    source: 'footer',
    openedAt: 0,
  }))
  const { track } = useAnalytics()

  function open(kind: FeedbackKind, source: FeedbackSource) {
    if (import.meta.client) {
      const active = document.activeElement
      returnFocus = active instanceof HTMLElement && active !== document.body ? active : null
    }
    state.value = { open: true, mounted: true, kind, source, openedAt: Date.now() }
    track('feedback_open', { kind, source })
  }

  function close() {
    state.value = { ...state.value, open: false }
  }

  /** Lo llama el diálogo al terminar de cerrarse. */
  function restoreFocus() {
    const target = returnFocus
    returnFocus = null
    if (target?.isConnected) target.focus()
  }

  return { state, open, close, restoreFocus }
}
