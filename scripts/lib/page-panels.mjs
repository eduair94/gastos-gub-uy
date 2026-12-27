import { EXAMPLES } from './page-routes.mjs'

const DIALOG = '.v-overlay--active .v-overlay__content'
const ASSISTANT = '[data-testid="assistant"]'
const PHONE = ['telefono']

/**
 * Lo que se abre con un clic: menús, diálogos y el asistente. Una página recién cargada no lo muestra,
 * así que se mide aparte. `steps` son los clics, en orden. `panel` es lo que se mide.
 *
 * Un componente nuevo con `<SiteDialog>`, `<v-dialog>` o `<v-navigation-drawer>` va acá o en
 * `UNMEASURED`: lo exige `tests/unit/empty-space.test.ts`.
 */
export const PANELS = [
  { name: 'asistente', file: 'components/AssistantBubble.vue', path: '/about', steps: ['.ask__button'], panel: ASSISTANT },
  { name: 'asistente, en una ficha', file: 'components/AssistantBubble.vue', path: EXAMPLES['/contracts/[id]'], steps: ['.ask__button'], panel: ASSISTANT, screens: PHONE },
  { name: 'asistente, clave propia', file: 'components/AssistantBubble.vue', path: '/about', steps: ['.ask__button', '.connect__actions .v-btn + .v-btn'], panel: ASSISTANT },
  { name: 'menú', file: 'layouts/default.vue', path: '/about', steps: ['.iconbtn--menu'], panel: '#mobile-drawer', screens: PHONE },
  { name: 'sugerencias', file: 'components/FeedbackDialog.vue', path: '/about#sugerencia', steps: [], panel: DIALOG },
  { name: 'filtros', file: 'pages/contracts/index.vue', path: '/contracts', steps: ['.railtoggle'], panel: DIALOG, screens: PHONE },
  { name: 'vista previa', file: 'components/ContractPreviewDialog.vue', path: '/contracts', steps: ['.ctable__link'], panel: DIALOG },
  { name: 'reportar un error', file: 'components/ReportErrorDialog.vue', path: '/analytics/errores-carga', steps: ['.flag__report'], panel: DIALOG },
]

/** Los que no se pueden abrir sin una cuenta o sin un dato que cambia, con el motivo. */
export const UNMEASURED = {
  'components/SiteDialog.vue': 'es la envoltura de los demás',
  'components/AnomalyFeedback.vue': 'pide una cuenta',
  'components/AssistantPictures.vue': 'muestra una foto que adjuntó la persona',
  'components/ContactLocationDialog.vue': 'depende de una fila con ubicación',
  'components/DeleteAccount.vue': 'pide una cuenta',
  'components/OneTimeSecret.vue': 'pide una cuenta',
  'components/SupplierBusinessDialog.vue': 'se abre desde un punto del mapa',
  'components/TourHost.vue': 'se abre desde la guía',
  'pages/app/api-keys.vue': 'pide una cuenta',
  'pages/app/webhooks.vue': 'pide una cuenta',
  'pages/contracts/[id].vue': 'es el JSON crudo de una ficha',
}
