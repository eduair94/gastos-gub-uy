import { installArrayPolyfills } from '~/utils/array-polyfills'

/** Corre antes que los demás: `createVuetify` ya usa `toSorted`. Ver utils/array-polyfills.ts. */
export default defineNuxtPlugin({
  name: 'array-polyfills',
  enforce: 'pre',
  setup() {
    installArrayPolyfills()
  },
})
