import { createVuetify } from 'vuetify'
import * as directives from 'vuetify/directives'
import { aliases, mdi } from 'vuetify/iconsets/mdi'
import { en, es } from 'vuetify/locale'
import { darkPalette, lightPalette } from '~/utils/theme'
import { containsWords } from '#shared/utils/text'

// NOTE: components are deliberately NOT imported here. vite-plugin-vuetify
// (wired up in nuxt.config.ts) resolves each one from the template that uses
// it, so the bundle carries only what the app renders. Registering them all
// here would defeat that. Directives stay eager — they are a few hundred bytes
// and are applied by name, which the resolver cannot see.

export default defineNuxtPlugin((nuxtApp) => {
  const vuetify = createVuetify({
    ssr: true,
    directives,
    theme: {
      defaultTheme: 'contribuyente',
      themes: {
        contribuyente: { dark: false, colors: lightPalette },
        contribuyenteDark: { dark: true, colors: darkPalette },
      },
      variations: {
        colors: ['primary', 'secondary'],
        lighten: 2,
        darken: 2,
      },
    },
    icons: { defaultSet: 'mdi', aliases, sets: { mdi } },
    // Sin esto Vuetify habla inglés: «Sort by» en las tablas del celular, y «Open» o «Clear» en el lector de pantalla.
    locale: { locale: 'es', fallback: 'en', messages: { es: { ...es, dataTable: { ...es.dataTable, sortBy: 'Ordenar por' } }, en } },
    // Vuetify 4 shrank the default breakpoint thresholds (md 960→840,
    // lg 1280→1145, xl 1920→1545). Restore the v3 values so the two
    // dialogs that use `cols/md/lg` and ContractRawDataDialog's
    // `useDisplay().mobile` switch at exactly the same widths as before.
    display: {
      mobileBreakpoint: 'lg',
      thresholds: { xs: 0, sm: 600, md: 960, lg: 1280, xl: 1920, xxl: 2560 },
    },
    defaults: {
      VCard: { elevation: 0, rounded: 'lg' },
      VBtn: { elevation: 0, rounded: 'md', variant: 'flat' },
      VTextField: { variant: 'outlined', density: 'comfortable', hideDetails: 'auto' },
      VSelect: { variant: 'outlined', density: 'comfortable', hideDetails: 'auto' },
      // El filtro de fábrica mira tildes y orden: «administracion» no mostraba ningún organismo.
      VAutocomplete: { variant: 'outlined', density: 'comfortable', hideDetails: 'auto', customFilter: containsWords },
      VCombobox: { variant: 'outlined', density: 'comfortable', hideDetails: 'auto' },
      VDataTable: { density: 'comfortable' },
      VDataTableServer: { density: 'comfortable' },
      // Chip groups wrap into rows by default instead of the horizontal
      // slide-group with side arrows (which hid options off-screen). Global so
      // no future filter bar reintroduces the arrows. See main.scss for the gap.
      VChipGroup: { column: true },
      VChip: { rounded: 'sm', variant: 'tonal' },
      VTooltip: { location: 'top' },
    },
  })

  nuxtApp.vueApp.use(vuetify)

  // `app:created` corre después de todos los plugins y antes de pintar: el idioma ya está resuelto.
  nuxtApp.hook('app:created', () => {
    const { locale } = nuxtApp.$i18n as { locale: Ref<string> }
    watch(locale, (code) => {
      vuetify.locale.current.value = code
    }, { immediate: true })
  })
})
