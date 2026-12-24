import { readStored } from './safe-storage'

// Palette mirrors assets/scss/_tokens.scss. Vuetify needs literal hex
// values, so these two files must move together — tokens is the source
// of truth for anything CSS can reach.
export const lightPalette = {
  'primary': '#37658f', // celeste-deep — clears AA on paper AND on every tint
  'secondary': '#536672', // grafito — was #64757f, three percent off the token
  'accent': '#835e17', // sol-deep. Reserved for money.
  'error': '#b2423b', // alerta
  'info': '#5e93c4', // celeste
  'success': '#37705a', // verde — clears AA as a tonal chip label too
  'warning': '#835e17',
  'background': '#eef1f2', // paper
  'surface': '#ffffff',
  'surface-variant': '#e2e7e9',
  'on-primary': '#ffffff',
  'on-secondary': '#ffffff',
  'on-accent': '#ffffff',
  'on-background': '#0f2233', // ink
  'on-surface': '#0f2233',
  'on-surface-variant': '#0f2233',
  'on-error': '#ffffff',
  'on-success': '#ffffff',
  'on-info': '#0f2233',
  'on-warning': '#ffffff',
}

export const darkPalette = {
  'primary': '#7fb3dd',
  'secondary': '#93a7b4',
  'accent': '#e8bc63',
  'error': '#e0736a',
  'info': '#7fb3dd',
  'success': '#6bb090', // verde (dark) — the token was brightened here in 2026-07; this mirror had not moved
  'warning': '#e8bc63',
  'background': '#0b1a27',
  'surface': '#12283a',
  'surface-variant': '#0e2131',
  'on-primary': '#08161f',
  'on-secondary': '#08161f',
  'on-accent': '#08161f',
  'on-background': '#e6edf2',
  'on-surface': '#e6edf2',
  'on-surface-variant': '#e6edf2',
  'on-error': '#08161f',
  'on-success': '#08161f',
  'on-info': '#08161f',
  'on-warning': '#08161f',
}

/** localStorage key of an explicit choice. No key means "follow the operating system". */
export const THEME_STORAGE_KEY = 'cltc-theme'

/**
 * Inline script for `<head>`. It sets `data-theme` before the first paint.
 *
 * The server does not know the reader's theme, so it always renders light. Without this script a
 * dark-theme reader sees a light page until Vue mounts, on every reload. The tokens in
 * `_tokens.scss` hang from `[data-theme="dark"]`, so this one attribute repaints the whole page.
 */
export const themeBootScript = `(function(){try{var s=localStorage.getItem('${THEME_STORAGE_KEY}');`
  + `var d=s?s==='dark':matchMedia('(prefers-color-scheme: dark)').matches;`
  + `document.documentElement.setAttribute('data-theme',d?'dark':'light')}catch(e){}})()`

/** `#7fb3dd` → `127,179,221`, the form Vuetify stores in its CSS variables. */
function rgbTriplet(hex: string): string {
  return [1, 3, 5].map(i => Number.parseInt(hex.slice(i, i + 2), 16)).join(',')
}

/**
 * Dark values for the Vuetify components the server rendered with the light theme class.
 *
 * Hydration must keep that class, so only CSS can cover the gap. The rule stops matching by itself
 * when `theme.change()` swaps the class for `v-theme--contribuyenteDark`. Vuetify emits its own
 * variables inside a cascade layer, so this unlayered rule wins.
 */
export const themeBootCss = `[data-theme="dark"] .v-theme--contribuyente{color-scheme:dark;--v-border-color:255,255,255;${
  Object.entries(darkPalette).map(([name, hex]) => `--v-theme-${name}:${rgbTriplet(hex)}`).join(';')
}}`

/** The stored choice, or the operating system's preference when the reader never chose. */
export function prefersDark(): boolean {
  const saved = readStored(THEME_STORAGE_KEY)
  return saved ? saved === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches
}
