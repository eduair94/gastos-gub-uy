// https://nuxt.com/docs/api/configuration/nuxt-config
import { execSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import vuetify, { transformAssetUrls } from 'vite-plugin-vuetify'
import { consentBootScript, consentNoscriptCss } from './utils/consent-boot'
import { themeBootCss, themeBootScript } from './utils/theme'

// The public origin. Needed by sitemap/robots and to emit absolute
// canonical + og:url tags, which must never be relative.
// gastos.gub.uy does not resolve (no DNS) — the real, live domain is
// conlatuya.checkleaked.cc. Emitting canonical/OG/sitemap/JSON-LD URLs
// against a dead domain meant none of it was actually crawlable.
const siteUrl = process.env.NUXT_PUBLIC_SITE_URL || 'https://conlatuya.checkleaked.cc'

// El commit del build. Va en los datos técnicos de un error del buzón (server/api/site-feedback.post.ts),
// así se sabe qué versión vio la persona. CI pasa GITHUB_SHA; un build local lo pide a git.
const buildCommit = (() => {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 7)
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
  }
  catch {
    return ''
  }
})()

// Firebase Web SDK config (public, safe to expose). Prefers NUXT_PUBLIC_FIREBASE_*
// env vars; otherwise reads app/firebase.json (present at build time, gitignored).
const firebaseWeb = (() => {
  const env = {
    apiKey: process.env.NUXT_PUBLIC_FIREBASE_API_KEY || '',
    authDomain: process.env.NUXT_PUBLIC_FIREBASE_AUTH_DOMAIN || '',
    projectId: process.env.NUXT_PUBLIC_FIREBASE_PROJECT_ID || '',
    appId: process.env.NUXT_PUBLIC_FIREBASE_APP_ID || '',
  }
  if (env.apiKey) return env
  try {
    const p = resolve(process.cwd(), 'firebase.json')
    if (existsSync(p)) {
      const j = JSON.parse(readFileSync(p, 'utf8'))
      if (j.apiKey) return { apiKey: j.apiKey, authDomain: j.authDomain || '', projectId: j.projectId || '', appId: j.appId || '' }
    }
  }
  catch {
    // fall through to env (possibly empty → auth surface stays hidden)
  }
  return env
})()

// Nitro's cache key includes the complete request path + query string. These
// rules therefore protect the hot, public read endpoints without conflating
// different explorer filters. Redis is the production L2: entries survive a
// rolling pm2 reload and SWR keeps serving the last good response while Mongo
// refreshes in the background. Development uses the memory mount below.
const apiCache = (maxAge: number, varies?: string[]) => ({
  cache: {
    base: 'apiCache',
    maxAge,
    swr: true,
    staleMaxAge: 24 * 60 * 60,
    ...(varies ? { varies } : {}),
  },
})

// Las rutas con una respuesta distinta por cada filtro, proveedor o página. Un rastreador pide miles de
// direcciones que nadie repite. El 30-12-2026 las listas de contratos ocupaban 239 de los 256 MB de Redis
// y ningún valor duraba más de 97 minutos: ni las 24 h de `apiCache` ni los 7 días del último valor bueno
// de una ficha de caso. Con vida corta y un espacio propio, no desplazan a lo que cuesta calcular.
const LIST_CACHE_SECONDS = 15 * 60
const listCache = (maxAge: number, varies?: string[]) => ({
  cache: { ...apiCache(maxAge, varies).cache, base: 'listCache', staleMaxAge: LIST_CACHE_SECONDS },
})

export default defineNuxtConfig({

  modules: [
    '@vueuse/nuxt',
    '@nuxt/eslint',
    '@nuxt/fonts',
    '@nuxtjs/i18n',
    '@nuxtjs/sitemap',
    '@nuxtjs/robots',
    '@vite-pwa/nuxt',
    'nuxt-gtag',
  ],

  ssr: true,
  devtools: { enabled: true },

  app: {
    // One short cross-fade on navigation. Enough to make the app feel
    // continuous rather than stuttering between full page swaps; short
    // enough that it never delays a reader. `prefers-reduced-motion` is
    // honoured globally in main.scss.
    pageTransition: { name: 'page', mode: 'out-in' },
    layoutTransition: { name: 'page', mode: 'out-in' },

    head: {
      htmlAttrs: { lang: 'es-UY' },
      // El tema oscuro se decide antes del primer pintado. Ver utils/theme.ts.
      // El aviso de cookies viene en el HTML y se oculta a quien ya eligió. Ver utils/consent-boot.ts.
      script: [
        { key: 'theme-boot', innerHTML: themeBootScript, tagPriority: 'critical' },
        { key: 'consent-boot', innerHTML: consentBootScript, tagPriority: 'critical' },
      ],
      noscript: [{ key: 'consent-boot', innerHTML: `<style>${consentNoscriptCss}</style>` }],
      style: [{ key: 'theme-boot', innerHTML: themeBootCss, tagPriority: 'critical' }],
      meta: [
        { charset: 'utf-8' },
        { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
        { name: 'theme-color', content: '#0f2233' },
        { name: 'format-detection', content: 'telephone=no' },
        // PWA / iOS installability hints.
        { name: 'mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-status-bar-style', content: 'black-translucent' },
        { name: 'apple-mobile-web-app-title', content: 'Con la tuya' },
      ],
      link: [
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
        { rel: 'icon', type: 'image/x-icon', href: '/favicon.ico' },
        // 180x180 asset generated by @vite-pwa/assets-generator (was a 404 before).
        { rel: 'apple-touch-icon', href: '/apple-touch-icon-180x180.png' },
        { rel: 'apple-touch-icon', sizes: '180x180', href: '/apple-touch-icon-180x180.png' },
        // The PWA manifest. @vite-pwa/nuxt serves /manifest.webmanifest but does
        // not always inject the <link>; declare it explicitly so the app is
        // installable regardless of the module's head handling.
        { rel: 'manifest', href: '/manifest.webmanifest' },
      ],
    },
  },

  css: [
    // NOT 'vuetify/styles' (294 KB): that file is reset + elements + a 235 KB
    // utility layer, and it is render-blocking on every page. These two are
    // generated from it by `npm run build:vuetify-utilities` — the same base
    // minus the utility layer (20 KB), plus verbatim copies of the ~40 utility
    // classes this app's templates actually use (5 KB).
    '~/assets/scss/vuetify-base.css',
    '~/assets/scss/vuetify-utilities-subset.css',
    // NOT '@mdi/font/css/materialdesignicons.css': that is 346 KB of CSS and a
    // 403 KB webfont for 7,400 icons, of which this app draws ~160. The subset
    // below is generated from the source by scripts/build-mdi-subset.mjs
    // (`npm run build:mdi-subset`) and is ~9 KB of each.
    '~/assets/scss/mdi-subset.scss',
    // NOT driver.js's stylesheet: composables/useTour.ts imports it alongside
    // the library the first time a guided tour actually runs.
    '~/assets/scss/main.scss',
  ],

  site: {
    url: siteUrl,
    name: 'Con la tuya, contribuyente',
    defaultLocale: 'es',
  },

  runtimeConfig: {
    // NOTE: the Mongo connection string is deliberately NOT declared here.
    // A `runtimeConfig` default is evaluated at BUILD time and baked into
    // `.output/server/chunks/nitro/nitro.mjs`, which wrote the production DB
    // password into a build artifact on every deploy. Nothing read these keys —
    // the server connects through shared/config.ts, which reads
    // process.env.MONGODB_URI at RUNTIME (dotenv, override:true). Keep it that way.
    //
    // Firebase Admin credentials are read directly from process.env by
    // server/utils/firebase-admin.ts (FIREBASE_PROJECT_ID / _CLIENT_EMAIL /
    // _PRIVATE_KEY) — kept out of runtimeConfig so the private key never risks
    // leaking into the public bundle.

    // Sólo del servidor: no es un secreto, pero el navegador no lo necesita.
    buildCommit,

    public: {
      apiBase: '/api',
      siteUrl,
      // Every contract links back to its official record here. If the
      // source ever moves, this is the only place to change.
      sourceBase: 'https://www.comprasestatales.gub.uy/ocds/release',
      // Firebase Web SDK config — safe to expose (client auth needs it).
      // Loaded from env or app/firebase.json (see firebaseWeb above).
      firebase: firebaseWeb,
      // Public VAPID key — the browser needs it to subscribe to Web Push.
      // Empty → the push UI stays hidden. (The API also exposes it at
      // /api/push/vapid-key for a runtime check.)
      vapidPublicKey: process.env.NUXT_PUBLIC_VAPID_PUBLIC_KEY || '',
      // Telegram bot username, for building the t.me/<bot> link client-side.
      telegramBotUsername: process.env.TELEGRAM_BOT_USERNAME || '',
      // Microsoft Clarity project (conlatuya.checkleaked.cc). Empty turns it off.
      // Loaded by plugins/clarity.client.ts under the same consent as GA4.
      clarityId: process.env.NUXT_PUBLIC_CLARITY_ID ?? 'zuati62y5e',
      // DSN de Sentry (proyecto gastos-gub). Es público: sólo permite enviar
      // eventos. Vacío apaga el reporte en el navegador y en Nitro.
      sentryDsn: process.env.NUXT_PUBLIC_SENTRY_DSN
        ?? 'https://13d732ed1672942eb797d5e1ae2ea4a6@o565953.ingest.us.sentry.io/4512654481096704',
      // El commit del build, para ubicar cada error en su versión.
      release: buildCommit,
    },
  },

  // Mirror tsconfig's `#shared/*` -> ../shared/* into the Vite/Nitro build. Nuxt's built-in
  // `#shared` resolves to <rootDir>/shared (app/shared, which does not exist here — the shared code
  // lives one level up at the repo root). Without this, any PAGE that imports `#shared/...`
  // (e.g. contracts/[id].vue -> #shared/utils/units) fails the production build with an ENOENT,
  // even though tsconfig and the dev server resolve it fine.
  alias: {
    '#shared': resolve(process.cwd(), '../shared'),
  },

  build: {
    transpile: ['vuetify'],
  },

  routeRules: {
    // Sin `X-Frame-Options`, otro sitio puede meter el área con sesión en un marco y robar clics.
    '/**': {
      headers: {
        'X-Frame-Options': 'SAMEORIGIN',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
        'Strict-Transport-Security': 'max-age=15552000',
      },
    },

    // El español no lleva prefijo. Quien escribe `/es/...` llega a la página en vez de a un 404.
    '/es/**': { redirect: { to: '/**', statusCode: 301 } },
    '/index.html': { redirect: { to: '/', statusCode: 301 } },

    // El sitio habla español y sus rutas están en inglés. Quien escribe la palabra que lee en el menú
    // llegaba a un 404. `spanish-aliases.test.ts` revisa que cada destino exista.
    ...Object.fromEntries(Object.entries({
      '/contratos': '/contracts',
      '/contratos/**': '/contracts/**',
      '/compras': '/contracts',
      '/proveedores': '/suppliers',
      '/organismos': '/buyers',
      '/compradores': '/buyers',
      '/ministerios': '/analytics/organismos',
      '/productos': '/products',
      '/productos/**': '/products/**',
      '/licitaciones': '/llamados',
      '/alertas': '/app/alertas',
      '/anomalias': '/analytics/anomalies',
      '/sobreprecios': '/analytics/unexplained',
      '/pedidos': '/analytics/pedidos-informacion',
      '/casos': '/investigaciones/casos',
      '/diario': '/investigaciones/diario',
      '/encuestas': '/analytics/encuestas',
      '/agenda': '/analytics/agenda',
      '/mapa': '/analytics/mapa',
      '/intendencias': '/analytics/intendencias',
      '/partidos': '/analytics/partidos',
      '/newsletter': '/blog',
      '/boletin': '/blog',
      '/donar': '/apoyar',
      '/contacto': '/about',
      '/acerca': '/about',
      '/metodologia': '/about',
      '/rss': '/analytics/rss-anomalias',
    }).map(([from, to]) => [from, { redirect: { to, statusCode: 301 as const } }])),

    // Direcciones que los lectores de RSS y los iPhone piden sin mirar el HTML.
    '/feed': { redirect: { to: '/rss/anomalies.xml', statusCode: 301 } },
    '/rss.xml': { redirect: { to: '/rss/anomalies.xml', statusCode: 301 } },
    '/apple-touch-icon.png': { redirect: { to: '/apple-touch-icon-180x180.png', statusCode: 301 } },
    '/apple-touch-icon-precomposed.png': { redirect: { to: '/apple-touch-icon-180x180.png', statusCode: 301 } },

    // RSS readers poll frequently. Cache each personalised query independently
    // in the same Redis-backed SWR layer as the public APIs, so subscriptions
    // keep receiving the last good feed through a brief Mongo or deploy blip.
    '/rss/**': apiCache(5 * 60),

    // Sitemap sources. A chunked child refetches its whole source once per
    // chunk, so without this `products` runs the same 46k-row query ten times
    // per rebuild. The handlers hold their own 6h in-process cache; this makes
    // the cache shared across the two pm2 workers.
    '/api/__sitemap__/**': apiCache(6 * 60 * 60),
    // Un tema retirado sale del sitemap en la próxima lectura.
    '/api/__sitemap__/seguimientos': { cache: { base: 'apiCache', maxAge: 5 * 60, swr: false } },

    // Homepage + explorer hot paths.
    '/api/dashboard/**': apiCache(5 * 60),
    '/api/contracts': listCache(60),
    // `/api/contracts/stats` tiene su propia caché: no guarda un resultado incompleto.
    '/api/contracts/filters': apiCache(30 * 60),
    '/api/search': apiCache(60),
    '/api/contactos': apiCache(2 * 60),
    '/api/contacts': apiCache(2 * 60),
    '/api/contacts/rubros': apiCache(10 * 60),
    '/api/contacts/map': apiCache(30),
    '/api/contacts/map-detail': apiCache(5 * 60),
    // Nominatim policy requires user-triggered queries and caching; no autocomplete.
    '/api/geo/search': apiCache(24 * 60 * 60),

    // Public directories and profiles.
    '/api/suppliers': listCache(2 * 60),
    '/api/suppliers/autocomplete': apiCache(5 * 60),
    '/api/suppliers/dei-map': apiCache(10 * 60),
    '/api/suppliers/**': listCache(2 * 60),
    '/api/buyers': apiCache(2 * 60),
    '/api/buyers/**': listCache(2 * 60),

    // Precomputed/public analytics. The anomalies list includes the requesting
    // user's vote/comment, so its cache must vary by every supported auth input.
    '/api/analytics/anomalies': listCache(2 * 60, ['cookie', 'authorization', 'x-api-key']),
    '/api/analytics/anomalies/stats': apiCache(5 * 60),
    '/api/analytics/anomalies/load-error-stats': apiCache(5 * 60),
    '/api/analytics/anomalies/facets': apiCache(30 * 60),
    '/api/analytics/portal-coverage': apiCache(10 * 60),
    '/api/analytics/top-suppliers': apiCache(10 * 60),
    '/api/analytics/top-buyers': apiCache(10 * 60),
    '/api/analytics/category-distribution': apiCache(10 * 60),
    '/api/analytics/supplier-types': apiCache(10 * 60),
    '/api/analytics/provider-load-errors': apiCache(5 * 60),
    '/api/analytics/provider-anomalies': apiCache(5 * 60),
    '/api/analytics/products': apiCache(5 * 60),
    '/api/analytics/anticipacion': apiCache(5 * 60),
    '/api/analytics/anticipacion/facets': apiCache(30 * 60),
    '/api/analytics/intendencias': apiCache(10 * 60),
    '/api/analytics/dei-signals': apiCache(10 * 60),
    '/api/analytics/organism-groups': apiCache(10 * 60),
    '/api/analytics/party-comparison': apiCache(10 * 60),
    // The whole series (evolucion-gasto) and one year of it (/gastos/[year]).
    // The base path had no rule at all; `/**` covers the per-year route.
    '/api/analytics/spending-trend': apiCache(60 * 60),
    '/api/analytics/spending-trend/**': apiCache(60 * 60),
    '/api/analytics/public-accounts': apiCache(60 * 60),

    // Lee los feeds públicos de YouTube, que son de un tercero. El handler ya
    // tiene su propia caché de una hora; esta la comparte entre los dos workers
    // de pm2, así que el barrido corre una vez por hora y no dos.
    '/api/canales-youtube': apiCache(60 * 60),
    // Las cifras de los canales las reescribe un job de madrugada: media hora de
    // caché alcanza y evita una consulta por visita.
    '/api/canales-youtube/stats': apiCache(30 * 60),
    // El control de los servicios de /comparativa lo escribe un job una vez por día.
    '/api/comparativa/estado': apiCache(30 * 60),
    // Los convenios marco los escribe un job una vez por día. Los seguimientos son de cada persona: sin caché.
    '/api/convenios-marco': apiCache(30 * 60),

    // El archivo de titulares suma notas cada media hora.
    '/api/prensa': listCache(5 * 60),
    '/api/prensa/medios': apiCache(5 * 60),
    '/api/seguimientos': { cache: { base: 'listCache', maxAge: 5 * 60, swr: false } },
    // Sin `swr`: con él, un tema retirado seguía en línea un día entero. La ficha nueva es un 404 y un 404 no reemplaza lo guardado.
    '/api/seguimientos/**': { cache: { base: 'apiCache', maxAge: 5 * 60, swr: false } },

    // Sesiones del Parlamento: el job las escribe una vez por día, así que la
    // lista y cada ficha se pueden servir de caché por media hora.
    '/api/parlamento': apiCache(30 * 60),
    '/api/parlamento/**': apiCache(30 * 60),
    // La transcripción no entra a Redis: pesa ~300 KB por sesión, se lee por el índice
    // de `videoId` y la pide un programa una sola vez.
    '/api/parlamento/*/transcripcion': { cache: false },
  },

  // Server source maps are disabled: on Windows a cold production build races the
  // `nuxt:sourcemap-import` plugin against the freshly-written server chunks
  // (`ENOENT … .nuxt/dist/server/_nuxt/<Component>-<hash>.js`), which fails the
  // build nondeterministically. Server maps only aid server-stack debugging, so
  // dropping them makes `nuxt build` reliable at no prod cost. Client maps stay on.
  sourcemap: { server: false, client: true },

  devServer: {
    port: 3600,
  },

  features: {
    // Nuxt's default is to inline the page's CSS into every SSR response. With
    // Vuetify's full stylesheet in the graph that made each HTML document ~970 KB
    // of mostly-identical CSS — re-parsed and re-downloaded on every entry, never
    // cached, and render-blocking by construction (FCP was 13 s on mobile).
    // Serving CSS as a normal hashed stylesheet lets it be cached once and shared
    // across every page.
    //
    // Excepción: el CSS del layout va en línea. Desde Nuxt 3.21 el manifiesto
    // del cliente no tiene la clave `layouts/default.vue`: el chunk del layout
    // queda sin `src`. Entonces el renderer no encuentra su CSS y lo manda sólo
    // como `prefetch`. La cabecera se dibuja sin estilo hasta que corre el JS.
    // En un teléfono ocupa 200 px en vez de 64 y la página salta (CLS 0,15
    // medido el 21-12-2026 en todas las rutas). En línea son ~14 KB por documento.
    inlineStyles: (id?: string) => !!id && id.replace(/\\/g, '/').includes('/layouts/default.vue'),
  },

  experimental: {
    // Con el mapa de importación, un script nombra la entrada como `#entry` y conserva su nombre
    // cuando cambia la hoja de estilos. Adentro sigue escrito el nombre de esa hoja. Cloudflare sirve
    // entonces el script viejo, que carga la hoja vieja encima de la nueva. Medido el 25-12-2026 en la
    // ficha de proveedor. Además, Safari anterior a 16.4 no tiene mapas de importación.
    entryImportMap: false,
    defaults: {
      nuxtLink: {
        // Prefetch route chunks on hover/focus, NOT when a link scrolls into
        // view (Nuxt's default). This is a link-dense dashboard — the nav alone
        // is a dozen links, plus every table row and card — so visibility
        // prefetch downloaded dozens of route chunks during the idle window
        // right after load. That was the dominant contributor to bootup-time,
        // mainthread-work and unused-javascript failing on all 47 routes.
        // Interaction prefetch keeps navigation instant (the chunk is fetched
        // the instant a pointer touches the link) while paying for only the
        // links a reader actually reaches for.
        prefetchOn: { visibility: false, interaction: true },
      },
    },
  },

  compatibilityDate: '2025-08-06',

  nitro: {
    experimental: {
      wasm: true,
    },
    // Local, loopback-only Redis. Cache failures are caught by Nitro and fall
    // through to the real handler, so Redis improves availability without
    // becoming a dependency for correctness or boot.
    storage: {
      apiCache: {
        driver: 'redis',
        url: 'redis://127.0.0.1:6379',
        base: 'gastos-gub:api-cache',
        ttl: 24 * 60 * 60,
        connectTimeout: 500,
        maxRetriesPerRequest: 1,
      },
      listCache: {
        driver: 'redis',
        url: 'redis://127.0.0.1:6379',
        base: 'gastos-gub:list-cache',
        ttl: LIST_CACHE_SECONDS,
        connectTimeout: 500,
        maxRetriesPerRequest: 1,
      },
    },
    devStorage: {
      apiCache: {
        driver: 'memory',
      },
      listCache: {
        driver: 'memory',
      },
    },
    // Pre-compression is intentionally OFF. Nitro only writes a `.br`/`.gz` for
    // chunks above its size threshold (here 53 of 60 .js had a `.br`), yet its
    // asset manifest lists every chunk — so a request for a small, uncompressed
    // chunk sent with `Accept-Encoding: br` tries to open the missing `<chunk>.br`
    // and throws ENOENT → an unhandled 500 (a genuinely absent chunk 404s fine).
    // After every redeploy, browsers holding old HTML request now-gone chunks and
    // hit that 500 instead of a clean 404, which also defeats Nuxt's
    // reload-on-stale-chunk recovery. The reverse proxy compresses on the wire, so
    // dropping build-time compression costs nothing and removes the 500 class.
    compressPublicAssets: false,
    // The deploy script builds to a staging dir (.output-next) via this env so a
    // failed build never clobbers the live .output. Unset → default .output.
    ...(process.env.NITRO_OUTPUT_DIR ? { output: { dir: process.env.NITRO_OUTPUT_DIR } } : {}),
  },

  vite: {
    define: {
      'process.env.DEBUG': false,
    },
    ssr: {
      noExternal: ['vuetify'],
    },
    vue: {
      template: { transformAssetUrls },
    },
  },

  typescript: {
    strict: true,
    typeCheck: false, // vue-tsc chokes on the shared/ models outside app/
  },

  hooks: {
    // Tree-shake Vuetify. plugins/vuetify.ts used to do `import * as components
    // from 'vuetify/components'`, which registered all ~180 components and
    // dragged every one of their stylesheets into the entry bundle: ~1 MB of JS
    // and ~250 KB of component CSS on the critical path of a page that renders a
    // dozen of them. vite-plugin-vuetify resolves each component from the
    // template that actually uses it, so a page pays only for what it renders.
    'vite:extendConfig': (config) => {
      // `styles` is left at its default (each component imports its own
      // PRECOMPILED css). The `styles.configFile` route would let Vuetify's
      // SASS be reconfigured, but it recompiles the framework per component and
      // roughly doubled the production build; the utility layer is trimmed from
      // the plain CSS instead — see the css[] block above.
      config.plugins!.push(vuetify({ autoImport: true }))
    },
  },

  eslint: {
    config: {
      stylistic: true,
    },
  },

  // Archivo carries the display voice, Public Sans the body, IBM Plex
  // Mono every peso figure and identifier. Self-hosted so there is no
  // third-party request on a public-interest site.
  fonts: {
    families: [
      { name: 'Archivo', provider: 'google', weights: [600, 700, 800], styles: ['normal'] },
      { name: 'Public Sans', provider: 'google', weights: [400, 500, 600, 700], styles: ['normal'] },
      { name: 'IBM Plex Mono', provider: 'google', weights: [400, 500, 600], styles: ['normal'] },
    ],
    defaults: {
      preload: true,
    },
  },

  // Google Analytics 4. The module only *declares* the tag here — loading it is
  // plugins/analytics.client.ts's job, because whether we may measure at all
  // depends on the reader's consent (see composables/useConsent.ts).
  //
  // `initMode: 'manual'` keeps gtag.js off the wire until that decision is
  // known, while nuxt-gtag still queues initCommands into dataLayer first, so
  // the Consent Mode v2 defaults below are always the first thing GA sees.
  // `send_page_view: false` because SSR + i18n prefix routes + pageTransition
  // make gtag's automatic History tracking double-count; the plugin sends
  // page_view by hand instead.
  gtag: {
    id: process.env.NUXT_PUBLIC_GTAG_ID || 'G-E3V3E1LLC0',
    initMode: 'manual',
    loadingStrategy: 'defer',
    config: {
      send_page_view: false,
      anonymize_ip: true,
    },
    initCommands: [
      ['consent', 'default', {
        analytics_storage: 'denied',
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied',
        // Give the banner a moment to grant consent before the first hit is
        // modelled as cookieless — avoids losing the entry page of a reader
        // who accepts immediately.
        wait_for_update: 500,
      }],
    ],
  },

  i18n: {
    strategy: 'prefix_except_default',
    defaultLocale: 'es',
    locales: [
      { code: 'es', language: 'es-UY', name: 'Español', file: 'es.json', dir: 'ltr' },
      { code: 'en', language: 'en', name: 'English', file: 'en.json', dir: 'ltr' },
    ],
    // The audience is Uruguayan and the data is Spanish. Never let a
    // browser Accept-Language header bounce a visitor to /en.
    detectBrowserLanguage: false,
    baseUrl: siteUrl,
  },

  // Installable PWA + the service worker that receives Web Push. buildSW (not
  // generateSW) because we ship a custom SW with push/notificationclick
  // handlers, written in TypeScript. @vite-pwa/nuxt 2 split the old
  // injectManifest in two: that name is now only for an SW that needs no build. Runtime caching is deliberately NOT configured: only the hashed
  // build assets are precached, so SSR pages and /api responses always hit the
  // network and are never served stale.
  pwa: {
    strategies: 'buildSW',
    // Los navegadores ya tienen registrado /sw.js como script clásico. Otro nombre u otro tipo
    // dejaría vivo el service worker viejo al lado del nuevo.
    filename: 'sw.js',
    swType: 'classic',
    registerType: 'autoUpdate',
    injectRegister: 'auto',
    manifest: {
      name: 'Con la tuya, contribuyente',
      short_name: 'Con la tuya',
      description: 'Monitor de compras del Estado uruguayo: seguí llamados, gastos y anomalías.',
      lang: 'es-UY',
      theme_color: '#0f2233',
      background_color: '#0f2233',
      display: 'standalone',
      orientation: 'portrait',
      // El `id` conserva la identidad de las instalaciones hechas cuando el inicio era /app.
      id: '/app',
      start_url: '/',
      scope: '/',
      icons: [
        { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
        { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
        { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
        { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    },
    // The Nuxt client entry chunk can exceed the 2 MiB default.
    maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
    buildSW: {
      swSrc: 'service-worker/sw.ts',
      globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
    },
    // The SW is off in `nuxt dev` — a caching SW over the HMR dev server is the
    // classic stale-asset trap. Test installability against a production preview.
    devOptions: {
      enabled: false,
      type: 'module',
      suppressWarnings: true,
    },
  },

  robots: {
    // `/api/` is deliberately NOT disallowed: pages hydrate from it, and
    // blocking it would let a crawler render a page with its data
    // missing. It is uninteresting to index but harmless to fetch.
    // Filtered explorer permutations are handled by a per-page noindex
    // rather than a path rule, since they differ only by query string.
    disallow: [],
  },

  sitemap: {
    autoLastmod: true,
    // The static page scanner (nuxt:pages, the implicit `pages` sitemap below)
    // only ever sees the ~60 static routes — every entity detail page
    // ([id]/[slug]/[code]/[compraId]) has to be listed explicitly. Each is its
    // own NAMED sitemap (not one combined `sources` array), so no single file
    // mixes every entity type. See server/api/__sitemap__/*.ts.
    //
    // WARNING: `defaultSitemapsChunkSize` ALONE CHUNKS NOTHING. On
    // @nuxtjs/sitemap 7.6.0 the chunking branch is gated on a truthy `chunks`
    // key on the CHILD (`module.mjs`: `if (definition.chunks) {`), and the size
    // below is only read inside that branch. This block claimed for months that
    // the children auto-chunked past it. They never did: `products.xml` reached
    // 46,493 URLs, 93% of Google's hard 50,000-per-file cap, past which the file
    // is rejected whole.
    //
    // Verifying this needs patience. `sitemap_index.xml` is cached for 10
    // minutes with `swr: true` (`builder/sitemap-index.js`), so for two restarts
    // after the change the index still served the old 8 children. It is not
    // broken — wait out the TTL and re-request before concluding anything.
    defaultSitemapsChunkSize: 5000,
    sitemaps: {
      // WARNING: `includeAppSources` is load-bearing. Declaring `sitemaps`
      // detaches the app sources (nuxt:pages) from every named sitemap, so the
      // bare `pages: {}` this used to be rendered an EMPTY urlset — for months
      // the homepage, all 21 analytics pages and all 19 investigations were in
      // no sitemap at all, while the 100k+ entity URLs were submitted fine.
      // The flag is what re-attaches the route scanner. Never drop it.
      //
      // `exclude` matters for the same reason: the scanner also finds the
      // signed-in area and the auth pages, which have no business in an index.
      //
      // TRAP: exclude ONLY these. `/buyers/**` and friends look like the right
      // way to stop entity detail URLs landing here twice, but the pattern also
      // matches `/buyers` itself and silently drops the directory index — the
      // single most valuable hub page of that whole family. The entity routes
      // never needed excluding: the route scanner cannot fill `[id]`/`[slug]`,
      // so it skips dynamic routes by itself and the named sitemaps below own
      // them. Verified by counting `<loc>` in /__sitemap__/pages.xml.
      //
      // TRAMPA: la v9 parte `pages` por idioma (`es-UY-pages`, `en-pages`) y vacía a los demás
      // sitemaps si nadie fija el dueño de cada URL. Lo fija server/plugins/sitemap.ts.
      pages: {
        includeAppSources: true,
        // Un informe diario es un archivo en docs/. El escáner de rutas no llena `[fecha]`.
        urls: readdirSync(new URL('../docs/informes-diarios', import.meta.url))
          .filter(name => name.endsWith('.md'))
          .map(name => `/investigaciones/informes/${name.slice(0, -3)}`),
        exclude: [
          '/app/**',
          '/auth/**',
          '/login',
          '/registro',
          '/recuperar',
          '/unsubscribe',
          '/newsletter/**',
          '/pedidos/**',
          '/investigaciones/diario/correcciones',
          // Son `noindex` a propósito. Un sitemap que las lista se contradice y Search Console lo marca.
          '/proveedores/contactos',
          '/proveedores/contactos/**',
        ],
      },
      // `chunks: true` only on the three that need it. The others sit far under
      // the cap and splitting them would only add index round-trips.
      buyers: { sources: ['/api/__sitemap__/buyers'] },
      suppliers: { chunks: true, sources: ['/api/__sitemap__/suppliers'] },
      products: { chunks: true, sources: ['/api/__sitemap__/products'] },
      contracts: { chunks: true, sources: ['/api/__sitemap__/contracts'] },
      llamados: { sources: ['/api/__sitemap__/llamados'] },
      cases: { sources: ['/api/__sitemap__/cases'] },
      blog: { sources: ['/api/__sitemap__/blog'] },
      diario: { sources: ['/api/__sitemap__/diario'] },
      years: { sources: ['/api/__sitemap__/years'] },
      canales: { sources: ['/api/__sitemap__/canales'] },
      parlamento: { sources: ['/api/__sitemap__/parlamento'] },
      seguimientos: { sources: ['/api/__sitemap__/seguimientos'] },
    },
  },
})
