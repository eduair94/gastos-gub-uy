<script setup lang="ts">
import { useTheme } from 'vuetify'
import type { NavLeaf, NavNode } from '~/utils/nav'
import { kindFromHash } from '#shared/feedback/site-feedback'

// `<component :is="'NuxtLink'">` does NOT resolve a string to a globally
// registered component — it emits a literal <nuxtlink> element with no
// href, which is why every top-bar link was unclickable. Resolve the
// component object once and switch on that instead.
const NuxtLinkC = resolveComponent('NuxtLink')

const { t, locale, locales, setLocale } = useI18n()
const localePath = useLocalePath()

/* El índice del carril va sólo en las piezas de investigación, no en su hub ni en las fichas
   de caso, que no están escritas en secciones con `h2`. */
const rutaActual = useRoute()
const esInvestigacion = computed(() => {
  const p = rutaActual.path.replace(/^\/[a-z]{2}(?=\/|$)/, '')
  return p.startsWith('/investigaciones/') && !p.startsWith('/investigaciones/casos')
})
const route = useRoute()
const router = useRouter()
const theme = useTheme()

const drawer = ref(false)
const overflowMenuOpen = ref(false)
const search = ref('')

// The box mirrors the explorer's current term — landing on
// /contracts?search=…, using Back, or searching from the rail should
// all leave the top bar showing what the results actually contain.
watch(() => route.query.search, (q) => {
  search.value = typeof q === 'string' ? q : ''
}, { immediate: true })

const nav = computed(() => buildNav(localePath))

// `to` is optional on a NavNode: the grouping-only menus (Explorar, Contactos,
// Ayuda) have no hub page of their own, so every caller may hand us undefined.
function isActive(to?: string) {
  if (!to) return false
  if (to === localePath('/')) return route.path === to
  return route.path.startsWith(to)
}

// A dropdown parent. Unlike the old Análisis/Investigaciones pair, a group's
// leaves no longer all live under its own route — "Señales" carries /pauta and
// /estadisticas, and "Explorar"/"Directorio"/"Recursos" have no hub route at
// all — so the active state scans the leaves instead of trusting a startsWith
// over the parent path.
function hasChildren(n: NavNode): boolean {
  return hasNavChildren(n)
}
// Does ANY menu list the current route as one of its own leaves? A hub's
// startsWith would otherwise also claim routes that now live in a different
// menu: /analytics/como-reportar moved to Ayuda, but Qué revisar's hub is
// /analytics, so both lit up at once.
const routeOwnedByALeaf = computed(() =>
  nav.value.some(n => navLeaves(n).some(c => !c.external && isActive(c.to))),
)
function groupActive(n: NavNode): boolean {
  if (n.external) return false
  // A leaf of THIS menu owning the route always wins.
  if (navLeaves(n).some(c => !c.external && isActive(c.to))) return true
  // Otherwise fall back to the hub's prefix, unless some other menu owns the
  // route outright.
  return !routeOwnedByALeaf.value && isActive(n.to)
}
// A heading over a lone section is noise: only the multi-section menus
// (Señales, Investigaciones) show them.
function showSectionHeads(n: NavNode): boolean {
  return (n.sections?.length ?? 0) > 1
}

// Theme is a preference, so it survives reloads. Until the reader chooses,
// the page follows the OS. The head script in utils/theme.ts paints the same
// answer before mount; this only brings Vuetify's theme in line with it.
const isDark = ref(false)

function applyTheme(dark: boolean) {
  isDark.value = dark
  theme.change(dark ? 'contribuyenteDark' : 'contribuyente')
  if (import.meta.client) {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  }
}

onMounted(() => applyTheme(prefersDark()))

const { track } = useAnalytics()

function toggleTheme() {
  applyTheme(!isDark.value)
  writeStored(THEME_STORAGE_KEY, isDark.value ? 'dark' : 'light')
  // applyTheme has flipped isDark to the new value already.
  track('theme_toggle', { theme: isDark.value ? 'dark' : 'light' })
}

// One handler for both the top-bar and the drawer form; the caller says which.
function submitSearch(location: 'topbar' | 'drawer' = 'topbar') {
  const q = search.value.trim()
  if (!q) return
  track('search', { search_term: q, location })
  router.push({ path: localePath('/contracts'), query: { search: q } })
  drawer.value = false
}

// Wraps i18n's setLocale so the language switch is measured. Both the top-bar
// and drawer menus route through here.
function changeLocale(code: string) {
  track('locale_change', { locale: code })
  setLocale(code)
}

const otherLocales = computed(() =>
  locales.value.filter(l => l.code !== locale.value),
)

// Auth — the user menu / login control in the top bar and drawer. When Firebase
// isn't configured the auth area is disabled, so the login control is hidden entirely.
const { user, logout, logoutFailed } = useAuth()
const authEnabled = useAuthEnabled()
async function onLogout() {
  if (!await logout()) return
  drawer.value = false
  await navigateTo(localePath('/'))
}

// Close the mobile panel on navigation — leaving it open over the new
// page is the classic drawer bug.
watch(() => route.fullPath, () => {
  drawer.value = false
  overflowMenuOpen.value = false
})

// El cajón tapa la página: el foco entra al abrirlo y vuelve al botón al cerrarlo. `retain-focus`
// lo mantiene adentro mientras tanto, y el `inert` de Vuetify lo saca del recorrido al cerrarse.
const drawerTrigger = useTemplateRef<HTMLButtonElement>('drawerTrigger')
const drawerClose = useTemplateRef<HTMLButtonElement>('drawerClose')
watch(drawer, async (open) => {
  await nextTick()
  const target = open ? drawerClose.value : drawerTrigger.value
  target?.focus({ preventScroll: true })
})

// El buzón del sitio. `#sugerencia` o `#reportar-error` en cualquier página abre el formulario con
// ese tipo, así un correo o una página de ayuda pueden enlazarlo. El diálogo se monta recién en la
// primera apertura (LazyFeedbackDialog).
const feedbackDialog = useFeedbackDialog()
function openFeedbackFromHash() {
  const kind = kindFromHash(route.hash)
  if (kind && !feedbackDialog.state.value.open) feedbackDialog.open(kind, 'deeplink')
}
onMounted(openFeedbackFromHash)
watch(() => route.hash, openFeedbackFromHash)
// Al cerrar, el hash se va: el mismo enlace vuelve a abrir el formulario.
watch(() => feedbackDialog.state.value.open, (isOpen) => {
  if (!isOpen && kindFromHash(route.hash)) router.replace({ path: route.path, query: route.query, hash: '' })
})

// ---- Priority overflow nav ----
// The bar carries seven sections plus a brand, a search box and the
// account controls; on a laptop the Spanish labels overrun the 1400px
// container and push the whole page into horizontal scroll. Rather than
// hide the search or fall back to the hamburger on every laptop, measure
// what actually fits and fold the remainder into a "Más" menu. A hidden
// rail renders every item at full size so the fit math never depends on
// what is currently collapsed, and reading the live brand/actions widths
// keeps it correct whether or not a login/account control is present.
const topbarInnerEl = ref<HTMLElement | null>(null)
const topnavEl = ref<HTMLElement | null>(null)
const navRailEl = ref<HTMLElement | null>(null)
const visibleCount = ref(nav.value.length)

const visibleNav = computed(() => nav.value.slice(0, visibleCount.value))
const overflowNav = computed(() => nav.value.slice(visibleCount.value))

let rafId = 0
function scheduleRecompute() {
  if (!import.meta.client) return
  cancelAnimationFrame(rafId)
  rafId = requestAnimationFrame(recomputeNav)
}

function recomputeNav() {
  const inner = topbarInnerEl.value
  const bar = topnavEl.value
  const rail = navRailEl.value
  if (!inner || !bar || !rail) return
  // The drawer owns navigation below 900px, where the bar is display:none.
  if (getComputedStyle(bar).display === 'none') return

  const items = Array.from(rail.querySelectorAll<HTMLElement>('.railnav__item'))
  const moreEl = rail.querySelector<HTMLElement>('.railnav__more')
  if (!items.length || !moreEl) return

  const brand = inner.querySelector<HTMLElement>('.brand')
  const actions = inner.querySelector<HTMLElement>('.topbar__actions')
  if (!brand || !actions) return
  // The nav sits between the brand and the actions cluster. Because actions
  // is margin-left:auto its left edge is pinned to the content's right edge
  // regardless of how wide the nav is, so this track is a stable measure of
  // the room the nav has — and it already nets out the container's padding,
  // which clientWidth would have wrongly included.
  const interGap = parseFloat(getComputedStyle(inner).columnGap) || 0
  const marginLeft = parseFloat(getComputedStyle(bar).marginLeft) || 0
  const track = actions.getBoundingClientRect().left - brand.getBoundingClientRect().right
  const SAFETY = 16
  const avail = track - interGap * 2 - marginLeft - SAFETY

  const firstLeft = items[0].getBoundingClientRect().left
  const widthOf = (k: number) =>
    k <= 0 ? 0 : items[k - 1].getBoundingClientRect().right - firstLeft

  if (widthOf(items.length) <= avail) {
    visibleCount.value = items.length
    return
  }
  const railGap = parseFloat(getComputedStyle(rail).columnGap) || 0
  const moreW = moreEl.getBoundingClientRect().width + railGap
  let k = items.length
  while (k > 0 && widthOf(k) + moreW > avail) k--
  visibleCount.value = k
}

onMounted(() => {
  // The first measure waits for the browser to go idle, not just a tick:
  // Vuetify's v-menu activators for the dropdown nav items finish their own
  // post-mount setup asynchronously, and shrinking `visibleNav` (removing a
  // <v-menu> from the DOM) while one is still mid-setup threw "Cannot read
  // properties of null (reading 'ce')" from inside Vue's renderSlot right
  // after hydration — reproduced under CPU throttling (Lighthouse), not a
  // plain-speed browser, so a single nextTick wasn't always enough margin.
  if ('requestIdleCallback' in window) requestIdleCallback(scheduleRecompute, { timeout: 300 })
  else setTimeout(scheduleRecompute, 50)
  window.addEventListener('resize', scheduleRecompute, { passive: true })
  // Labels shift width once the display/body faces finish loading.
  if (document.fonts?.ready) document.fonts.ready.then(scheduleRecompute)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', scheduleRecompute)
  cancelAnimationFrame(rafId)
})

// Locale swaps every label and logging in/out adds or removes the account
// control — both change the fit, so re-measure once the DOM has settled.
// (authEnabled is a constant per load, so the mount-time measure covers it.)
watch([locale, user], () => nextTick(scheduleRecompute))

// ---- Menús de la barra ----
// Se abren al pasar el mouse. Con `open-on-hover`, Vuetify también los abría al recibir el foco:
// Esc cerraba el menú, el foco volvía al botón y el menú se abría de nuevo. Con teclado se abren
// con Enter o Espacio, que llegan como un clic con `detail` 0. El clic del mouse no hace nada,
// porque el menú ya está abierto y lo cerraría.
const openGroup = ref<string | null>(null)
function setGroup(key: string, open: boolean) {
  if (open) openGroup.value = key
  else if (openGroup.value === key) openGroup.value = null
}
function onGroupClick(event: MouseEvent, key: string) {
  if (event.detail === 0) setGroup(key, openGroup.value !== key)
}

// ---- Footer ----
// The footer's "Explorar" column reads the SAME nav tree as the bar, so a new
// record directory reaches the footer with the one edit utils/nav.ts documents.
// A hand-written copy here is exactly how the bar and the /analytics hub drifted.
const exploreLinks = computed<NavLeaf[]>(() => {
  const n = nav.value.find(x => x.key === 'explorar')
  return n ? navLeaves(n) : []
})

// The ledger deliberately carries no "data as of" row. The layout's footer vnode
// is built before the page's async setup resolves, so a date published by the
// page (only the home page fetches the metrics snapshot) renders on the client
// and not on the server — a hydration mismatch plus a row that pops in after
// hydration. A `useFetch` here instead would buy one line of provenance with a
// request on EVERY route. The snapshot date stays where its totals are, in the
// home page's own source band.
</script>

<template>
  <v-app>
    <!-- Two-tier navigation feedback: an instant top bar for every route
         change, and a dim overlay (NavLoading) that only appears when a
         navigation blocks on data long enough to feel unresponsive. -->
    <NuxtLoadingIndicator
      color="var(--celeste)"
      :height="3"
    />
    <NavLoading />

    <a
      class="u-skip"
      href="#contenido"
    >{{ t('nav.skip') }}</a>

    <SiteFamilyStrip />

    <header class="topbar">
      <div
        ref="topbarInnerEl"
        class="topbar__inner u-container"
      >
        <!-- Leads the bar on small screens: the drawer opens from the
             left, so its trigger belongs on the left. Hidden ≥900px,
             where the horizontal nav takes over. -->
        <button
          ref="drawerTrigger"
          class="iconbtn iconbtn--menu"
          type="button"
          :aria-label="t('nav.menu')"
          :aria-expanded="drawer"
          aria-controls="mobile-drawer"
          @click="drawer = !drawer"
        >
          <v-icon size="22">
            mdi-menu
          </v-icon>
        </button>

        <NuxtLink
          :to="localePath('/')"
          class="brand"
        >
          <BrandMark :size="30" />
          <span class="brand__text">
            <span class="brand__name">{{ t('brand.name') }}</span>
            <span class="brand__tag">{{ t('brand.tagline') }}</span>
          </span>
        </NuxtLink>

        <nav
          ref="topnavEl"
          class="topnav"
          :aria-label="t('nav.sections')"
        >
          <template
            v-for="n in visibleNav"
            :key="n.key"
          >
            <!-- Grouped section (Explorar, Qué revisar, Investigaciones, Contactos,
                 Ayuda): a hover/click dropdown. When the group owns a hub route it
                 leads the list, then the sections. -->
            <v-menu
              v-if="hasChildren(n)"
              :model-value="openGroup === n.key"
              open-on-hover
              :open-on-focus="false"
              @update:model-value="open => setGroup(n.key, open)"
            >
              <template #activator="{ props }">
                <button
                  v-bind="props"
                  type="button"
                  class="topnav__link topnav__more"
                  :class="{ 'topnav__link--active': groupActive(n) }"
                  @click="onGroupClick($event, n.key)"
                >
                  {{ t(`nav.${n.key}`) }}
                  <v-icon size="16">
                    mdi-chevron-down
                  </v-icon>
                </button>
              </template>
              <v-list
                class="navmenu"
                density="compact"
                min-width="248"
              >
                <!-- Only the groups that own a hub page offer "Ver todo";
                     Explorar/Directorio/Recursos exist purely to group. -->
                <template v-if="n.to">
                  <v-list-item
                    :to="n.to"
                    :prepend-icon="n.icon"
                    :title="t('nav.viewAll')"
                    :active="isActive(n.to)"
                  />
                  <v-divider />
                </template>
                <template
                  v-for="(s, si) in n.sections"
                  :key="s.key"
                >
                  <v-divider v-if="showSectionHeads(n) && si > 0" />
                  <v-list-subheader v-if="showSectionHeads(n)">
                    {{ t(`nav.grp.${s.key}`) }}
                  </v-list-subheader>
                  <v-list-item
                    v-for="c in s.items"
                    :key="c.key"
                    :to="c.external ? undefined : c.to"
                    :href="c.external ? c.to : undefined"
                    :target="c.external ? '_blank' : undefined"
                    :rel="c.external ? 'noopener' : undefined"
                    :prepend-icon="c.icon"
                    :title="t(`nav.${c.key}`)"
                    :active="!c.external && isActive(c.to)"
                  />
                </template>
              </v-list>
            </v-menu>

            <!-- Plain section link -->
            <component
              :is="n.external ? 'a' : NuxtLinkC"
              v-else
              :to="n.external ? undefined : n.to"
              :href="n.external ? n.to : undefined"
              :target="n.external ? '_blank' : undefined"
              :rel="n.external ? 'noopener' : undefined"
              class="topnav__link"
              :class="{ 'topnav__link--active': !n.external && isActive(n.to) }"
              :aria-current="!n.external && isActive(n.to) ? 'page' : undefined"
            >
              {{ t(`nav.${n.key}`) }}
            </component>
          </template>

          <!-- Sections that don't fit fold in here rather than overflowing
               the bar. Active state bubbles up so the menu is highlighted
               when the current page lives inside it. -->
          <v-menu
            v-if="overflowNav.length"
            v-model="overflowMenuOpen"
            :close-on-content-click="false"
          >
            <template #activator="{ props }">
              <button
                v-bind="props"
                type="button"
                class="topnav__link topnav__more"
                :class="{ 'topnav__link--active': overflowNav.some(n => groupActive(n)) }"
              >
                {{ t('nav.more') }}
                <v-icon size="16">
                  mdi-chevron-down
                </v-icon>
              </button>
            </template>
            <v-list
              class="navmenu"
              density="compact"
              min-width="220"
            >
              <template
                v-for="n in overflowNav"
                :key="n.key"
              >
                <!-- A grouped section that folded into "Más": an expandable sub-list. -->
                <v-list-group
                  v-if="hasChildren(n)"
                  :value="n.key"
                >
                  <template #activator="{ props }">
                    <v-list-item
                      v-bind="props"
                      :prepend-icon="n.icon"
                      :title="t(`nav.${n.key}`)"
                    />
                  </template>
                  <v-list-item
                    v-if="n.to"
                    :to="n.to"
                    :title="t('nav.viewAll')"
                    :active="isActive(n.to)"
                    @click="overflowMenuOpen = false"
                  />
                  <v-list-item
                    v-for="c in navLeaves(n)"
                    :key="c.key"
                    :to="c.external ? undefined : c.to"
                    :href="c.external ? c.to : undefined"
                    :target="c.external ? '_blank' : undefined"
                    :rel="c.external ? 'noopener' : undefined"
                    :prepend-icon="c.icon"
                    :title="t(`nav.${c.key}`)"
                    :active="!c.external && isActive(c.to)"
                    @click="overflowMenuOpen = false"
                  />
                </v-list-group>

                <v-list-item
                  v-else
                  :to="n.external ? undefined : n.to"
                  :href="n.external ? n.to : undefined"
                  :target="n.external ? '_blank' : undefined"
                  :rel="n.external ? 'noopener' : undefined"
                  :prepend-icon="n.icon"
                  :title="t(`nav.${n.key}`)"
                  :active="!n.external && isActive(n.to)"
                  @click="overflowMenuOpen = false"
                />
              </template>
            </v-list>
          </v-menu>
        </nav>

        <!-- Off-screen measuring rail: every section plus the "Más" chip at
             full size, so the fit math stays independent of what's currently
             collapsed. Hidden from view and from the a11y tree. -->
        <nav
          ref="navRailEl"
          class="topnav railnav"
          aria-hidden="true"
        >
          <span
            v-for="n in nav"
            :key="n.key"
            class="topnav__link railnav__item"
            :class="{ topnav__more: hasChildren(n) }"
          >{{ t(`nav.${n.key}`) }}<v-icon
            v-if="hasChildren(n)"
            size="16"
          >mdi-chevron-down</v-icon></span>
          <span class="topnav__link topnav__more railnav__more">
            {{ t('nav.more') }}
            <v-icon size="16">
              mdi-chevron-down
            </v-icon>
          </span>
        </nav>

        <div class="topbar__actions">
          <form
            class="topsearch"
            role="search"
            :aria-label="t('common.searchSite')"
            @submit.prevent="submitSearch"
          >
            <label
              class="u-visually-hidden"
              for="topsearch"
            >{{ t('common.search') }}</label>
            <v-icon
              size="18"
              class="topsearch__icon"
            >
              mdi-magnify
            </v-icon>
            <input
              id="topsearch"
              v-model="search"
              class="topsearch__input"
              type="search"
              :placeholder="t('common.searchPlaceholder')"
            >
          </form>

          <v-menu>
            <template #activator="{ props }">
              <button
                v-bind="props"
                class="iconbtn"
                :aria-label="`${locale.toUpperCase()}, ${t('nav.language')}`"
              >
                <span class="iconbtn__label">{{ locale.toUpperCase() }}</span>
              </button>
            </template>
            <v-list
              class="navmenu"
              density="compact"
            >
              <v-list-item
                v-for="l in otherLocales"
                :key="l.code"
                :title="l.name"
                @click="changeLocale(l.code)"
              />
            </v-list>
          </v-menu>

          <button
            class="iconbtn"
            :aria-label="isDark ? t('nav.themeLight') : t('nav.themeDark')"
            @click="toggleTheme"
          >
            <v-icon size="19">
              {{ isDark ? 'mdi-weather-sunny' : 'mdi-weather-night' }}
            </v-icon>
          </button>

          <TourLauncher variant="icon" />
          <DonationLauncher variant="icon" />

          <ClientOnly>
            <NotificationBell v-if="user" />
          </ClientOnly>

          <v-menu v-if="user">
            <template #activator="{ props }">
              <button
                v-bind="props"
                class="iconbtn"
                :aria-label="t('nav.account')"
              >
                <v-icon size="20">
                  mdi-account-circle-outline
                </v-icon>
              </button>
            </template>
            <v-list
              class="navmenu"
              density="compact"
              min-width="200"
            >
              <v-list-item
                :to="localePath('/app')"
                prepend-icon="mdi-view-dashboard-outline"
                :title="t('dashboard.title')"
              />
              <v-list-item
                :to="localePath('/app/alertas')"
                prepend-icon="mdi-bell-outline"
                :title="t('alerts.title')"
              />
              <v-list-item
                :to="localePath('/app/notificaciones')"
                prepend-icon="mdi-bell-ring-outline"
                :title="t('inbox.title')"
              />
              <v-list-item
                :to="localePath('/app/calendario')"
                prepend-icon="mdi-calendar-outline"
                :title="t('calendar.title')"
              />
              <v-list-item
                :to="localePath('/app/cuenta')"
                prepend-icon="mdi-cog-outline"
                :title="t('accountPage.title')"
              />
              <v-list-item
                :to="localePath('/app/api-keys')"
                prepend-icon="mdi-key-variant"
                :title="t('apiKeys.title')"
              />
              <v-list-item
                :to="localePath('/app/webhooks')"
                prepend-icon="mdi-webhook"
                :title="t('webhooks.title')"
              />
              <v-divider />
              <v-list-item
                prepend-icon="mdi-logout"
                :title="t('auth.logout')"
                @click="onLogout"
              />
            </v-list>
          </v-menu>
          <NuxtLink
            v-else-if="authEnabled"
            :to="localePath('/login')"
            class="u-cta loginbtn"
          >
            {{ t('nav.login') }}
          </NuxtLink>
        </div>
      </div>
    </header>

    <!-- Mobile navigation: a real side drawer, off-canvas with a scrim.
         It sits outside <header> so the sticky bar's stacking context
         cannot trap the overlay behind the page. -->
    <v-navigation-drawer
      id="mobile-drawer"
      v-model="drawer"
      :aria-label="t('nav.menu')"
      temporary
      retain-focus
      location="left"
      width="288"
      class="drawer"
      :scrim="true"
      @keydown.esc="drawer = false"
    >
      <div class="drawer__head">
        <NuxtLink
          :to="localePath('/')"
          class="drawer__brand"
          @click="drawer = false"
        >
          <BrandMark :size="26" />
          <span class="drawer__name">{{ t('brand.name') }}</span>
        </NuxtLink>
        <button
          ref="drawerClose"
          class="drawer__x"
          type="button"
          :aria-label="t('nav.close')"
          @click="drawer = false"
        >
          <v-icon size="22">
            mdi-close
          </v-icon>
        </button>
      </div>

      <!-- Mobile has no room for the top-bar action icons, so the two opt-in
           features (guided tour, support the project) surface here at the top
           of the drawer rather than being buried below the long nav list. -->
      <div class="drawer__quick">
        <DonationLauncher
          variant="drawer"
          @activate="drawer = false"
        />
        <TourLauncher
          variant="drawer"
          @activate="drawer = false"
        />
      </div>

      <form
        class="drawer__search"
        role="search"
        @submit.prevent="submitSearch('drawer')"
      >
        <label
          class="u-visually-hidden"
          for="drawersearch"
        >{{ t('common.search') }}</label>
        <v-icon
          size="18"
          class="drawer__searchicon"
        >
          mdi-magnify
        </v-icon>
        <input
          id="drawersearch"
          v-model="search"
          class="drawer__searchinput"
          type="search"
          :placeholder="t('common.searchPlaceholder')"
        >
      </form>

      <nav
        class="drawer__nav"
        :aria-label="t('nav.sections')"
      >
        <template
          v-for="n in nav"
          :key="n.key"
        >
          <!-- Grouped section: a disclosure so the children are one tap away
               without leaving the drawer. Open by default when a child is active. -->
          <CollapsePanel
            v-if="hasChildren(n)"
            class="drawer__group"
            :open="groupActive(n)"
            plain
          >
            <template #title>
              <span class="drawer__summary">
                <v-icon size="20">
                  {{ n.icon }}
                </v-icon>
                <span>{{ t(`nav.${n.key}`) }}</span>
              </span>
            </template>
            <div class="drawer__children">
              <NuxtLink
                v-if="n.to"
                :to="n.to"
                class="drawer__link drawer__child"
                :class="{ 'drawer__link--active': isActive(n.to) }"
                @click="drawer = false"
              >
                <v-icon size="18">
                  mdi-dots-horizontal
                </v-icon>
                <span>{{ t('nav.viewAll') }}</span>
              </NuxtLink>
              <template
                v-for="s in n.sections"
                :key="s.key"
              >
                <p
                  v-if="showSectionHeads(n)"
                  class="drawer__grouphead"
                >
                  {{ t(`nav.grp.${s.key}`) }}
                </p>
                <component
                  :is="c.external ? 'a' : NuxtLinkC"
                  v-for="c in s.items"
                  :key="c.key"
                  :to="c.external ? undefined : c.to"
                  :href="c.external ? c.to : undefined"
                  :target="c.external ? '_blank' : undefined"
                  :rel="c.external ? 'noopener' : undefined"
                  class="drawer__link drawer__child"
                  :class="{ 'drawer__link--active': !c.external && isActive(c.to) }"
                  @click="drawer = false"
                >
                  <v-icon size="18">
                    {{ c.icon }}
                  </v-icon>
                  <span>{{ t(`nav.${c.key}`) }}</span>
                </component>
              </template>
            </div>
          </CollapsePanel>

          <!-- Plain section link -->
          <component
            :is="n.external ? 'a' : NuxtLinkC"
            v-else
            :to="n.external ? undefined : n.to"
            :href="n.external ? n.to : undefined"
            :target="n.external ? '_blank' : undefined"
            :rel="n.external ? 'noopener' : undefined"
            class="drawer__link"
            :class="{ 'drawer__link--active': !n.external && isActive(n.to) }"
            @click="drawer = false"
          >
            <v-icon size="20">
              {{ n.icon }}
            </v-icon>
            <span>{{ t(`nav.${n.key}`) }}</span>
            <v-icon
              v-if="n.external"
              size="14"
              class="drawer__ext"
            >
              mdi-open-in-new
            </v-icon>
          </component>
        </template>
      </nav>

      <div class="drawer__foot">
        <FeedbackEntries
          variant="drawer"
          @activate="drawer = false"
        />
        <NuxtLink
          :to="localePath('/about')"
          class="drawer__sub"
          @click="drawer = false"
        >
          {{ t('nav.about') }}
        </NuxtLink>
        <template v-if="user">
          <NuxtLink
            :to="localePath('/app')"
            class="drawer__sub"
            @click="drawer = false"
          >
            {{ t('dashboard.title') }}
          </NuxtLink>
          <NuxtLink
            :to="localePath('/app/alertas')"
            class="drawer__sub"
            @click="drawer = false"
          >
            {{ t('alerts.title') }}
          </NuxtLink>
          <NuxtLink
            :to="localePath('/app/notificaciones')"
            class="drawer__sub"
            @click="drawer = false"
          >
            {{ t('inbox.title') }}
          </NuxtLink>
          <NuxtLink
            :to="localePath('/app/calendario')"
            class="drawer__sub"
            @click="drawer = false"
          >
            {{ t('calendar.title') }}
          </NuxtLink>
          <NuxtLink
            :to="localePath('/app/cuenta')"
            class="drawer__sub"
            @click="drawer = false"
          >
            {{ t('accountPage.title') }}
          </NuxtLink>
          <NuxtLink
            :to="localePath('/app/api-keys')"
            class="drawer__sub"
            @click="drawer = false"
          >
            {{ t('apiKeys.title') }}
          </NuxtLink>
          <NuxtLink
            :to="localePath('/app/webhooks')"
            class="drawer__sub"
            @click="drawer = false"
          >
            {{ t('webhooks.title') }}
          </NuxtLink>
          <button
            type="button"
            class="drawer__sub drawer__sub--btn"
            @click="onLogout"
          >
            {{ t('auth.logout') }}
          </button>
        </template>
        <NuxtLink
          v-else-if="authEnabled"
          :to="localePath('/login')"
          class="drawer__sub"
          @click="drawer = false"
        >
          {{ t('nav.login') }}
        </NuxtLink>
        <div class="drawer__prefs">
          <button
            class="drawer__pref"
            type="button"
            @click="toggleTheme"
          >
            <v-icon size="18">
              {{ isDark ? 'mdi-weather-sunny' : 'mdi-weather-night' }}
            </v-icon>
            {{ isDark ? t('nav.themeLight') : t('nav.themeDark') }}
          </button>
          <button
            v-for="l in otherLocales"
            :key="l.code"
            class="drawer__pref"
            type="button"
            @click="setLocale(l.code)"
          >
            <v-icon size="18">
              mdi-translate
            </v-icon>
            {{ l.name }}
          </button>
        </div>
      </div>
    </v-navigation-drawer>

    <v-main>
      <div id="contenido">
        <LoadErrorNotice />
        <slot />
      </div>

      <!-- El carril de las investigaciones. Se cuelga del artículo y lee sus `h2`, así que
           sirve para las 21 piezas sin tocar ninguna. Sólo aparece arriba de 1888px, que es
           donde sobra margen fuera del contenedor de 1400px. Ver InvIndex.vue. -->
      <ClientOnly>
        <InvIndex v-if="esInvestigacion" />
      </ClientOnly>
    </v-main>

    <!-- The colophon of the expediente: who publishes this, where the record
         came from, and where to read it. It sits on `--ink`, a dark surface in
         BOTH themes, so every colour here comes from the ink scale — the paper
         tokens invert underneath it and would go dark-on-dark. -->
    <footer class="foot">
      <div class="foot__inner u-container">
        <div class="foot__ident">
          <NuxtLink
            :to="localePath('/')"
            class="foot__brand"
          >
            <BrandMark :size="34" />
            <span class="foot__brandtext">
              <span class="foot__name">{{ t('brand.name') }}</span>
              <span class="foot__tag">{{ t('brand.tagline') }}</span>
            </span>
          </NuxtLink>
          <FeedbackEntries
            variant="footer"
            class="foot__feedback"
          />
        </div>

        <nav
          class="foot__col foot__explore"
          :aria-label="t('nav.explorar')"
        >
          <p class="foot__head">
            {{ t('nav.explorar') }}
          </p>
          <NuxtLink
            v-for="c in exploreLinks"
            :key="c.key"
            :to="c.to"
            class="foot__link"
          >
            {{ t(`nav.${c.key}`) }}
          </NuxtLink>
        </nav>

        <nav
          class="foot__col foot__site"
          :aria-label="t('footer.siteHead')"
        >
          <p class="foot__head">
            {{ t('footer.siteHead') }}
          </p>
          <NuxtLink
            :to="localePath('/about')"
            class="foot__link"
          >
            {{ t('nav.about') }}
          </NuxtLink>
          <NuxtLink
            :to="localePath('/colaboradores')"
            class="foot__link"
          >
            {{ t('nav.colaboradores') }}
          </NuxtLink>
          <NuxtLink
            :to="localePath('/comparativa')"
            class="foot__link"
          >
            {{ t('nav.comparativa') }}
          </NuxtLink>
          <NuxtLink
            :to="localePath('/guias/compras-estatales')"
            class="foot__link"
          >
            {{ t('nav.guiaCompras') }}
          </NuxtLink>
          <NuxtLink
            :to="localePath('/guias/rupe')"
            class="foot__link"
          >
            {{ t('nav.guiaRupe') }}
          </NuxtLink>
          <NuxtLink
            :to="localePath('/convenios-marco')"
            class="foot__link"
          >
            {{ t('nav.conveniosMarco') }}
          </NuxtLink>
          <NuxtLink
            :to="localePath('/apoyar')"
            class="foot__link"
          >
            {{ t('footer.support') }}
          </NuxtLink>
          <NuxtLink
            :to="localePath('/developers')"
            class="foot__link"
          >
            {{ t('footer.developers') }}
          </NuxtLink>
          <!-- A Nitro route, not a Nuxt page: it must stay a real anchor. -->
          <a
            href="/docs"
            class="foot__link"
          >{{ t('footer.api') }}</a>
          <a
            href="https://github.com/eduair94/gastos-gub-uy"
            rel="noopener external"
            target="_blank"
            class="foot__link"
          >
            <v-icon size="15">mdi-github</v-icon>
            {{ t('footer.github') }}
            <v-icon
              size="13"
              class="foot__ext"
            >mdi-open-in-new</v-icon>
          </a>
        </nav>

        <!-- Provenance as a ledger, not a sentence: this site's whole claim is
             that every figure traces back to the State's own feed, so the feed
             gets the same label/value treatment as any other record. -->
        <section
          class="foot__col foot__data"
          :aria-label="t('footer.dataHead')"
        >
          <p class="foot__head">
            {{ t('footer.dataHead') }}
          </p>
          <dl class="ledger">
            <div class="ledger__row">
              <dt class="ledger__k">
                {{ t('footer.sourceLabel') }}
              </dt>
              <dd class="ledger__v">
                <a
                  href="https://www.comprasestatales.gub.uy"
                  rel="noopener external"
                  target="_blank"
                  class="foot__link foot__link--inline"
                >
                  {{ t('footer.sourceValue') }}
                  <v-icon
                    size="13"
                    class="foot__ext"
                  >mdi-open-in-new</v-icon>
                </a>
              </dd>
            </div>
            <div class="ledger__row">
              <dt class="ledger__k">
                {{ t('footer.viaLabel') }}
              </dt>
              <dd class="ledger__v ledger__v--mono">
                {{ t('footer.viaValue') }}
              </dd>
            </div>
            <div class="ledger__row">
              <dt class="ledger__k">
                {{ t('footer.seriesLabel') }}
              </dt>
              <dd class="ledger__v ledger__v--mono">
                {{ t('footer.seriesValue') }}
              </dd>
            </div>
          </dl>
        </section>
      </div>

      <div class="foot__bottom">
        <div class="foot__bottominner u-container">
          <p class="foot__disclaimer">
            {{ t('footer.disclaimer') }}
          </p>
          <nav
            class="foot__legal"
            :aria-label="t('footer.legal')"
          >
            <NuxtLink :to="localePath('/privacidad')">
              {{ t('footer.privacy') }}
            </NuxtLink>
            <NuxtLink :to="localePath('/terminos')">
              {{ t('footer.terms') }}
            </NuxtLink>
            <NuxtLink :to="localePath('/cookies')">
              {{ t('footer.cookies') }}
            </NuxtLink>
          </nav>
        </div>
      </div>
    </footer>

    <!-- Floating "love" card: star on GitHub or donate. Fixed-positioned,
         self-contained, persists its own minimized state. -->
    <DonationCard />
    <ClientOnly>
      <AssistantBubble />
    </ClientOnly>
    <TourHost />
    <LazyFeedbackDialog v-if="feedbackDialog.state.value.mounted" />
    <v-snackbar
      v-model="logoutFailed"
      :timeout="8000"
      role="alert"
    >
      {{ t('auth.logoutFailed') }}
    </v-snackbar>
  </v-app>
</template>

<style scoped>
/* ---- Top bar ---- */
.topbar {
  position: sticky;
  top: 0;
  z-index: 100;
  background: color-mix(in srgb, var(--surface) 88%, transparent);
  backdrop-filter: blur(10px);
  border-bottom: 1px solid var(--rule);
}

.topbar__inner {
  display: flex;
  align-items: center;
  gap: var(--s-4);
  min-height: 62px;
}

.brand {
  display: flex;
  align-items: center;
  gap: var(--s-3);
  text-decoration: none;
  color: var(--text);
  flex: none;
}

.brand__text {
  display: flex;
  flex-direction: column;
  line-height: 1.15;
}

.brand__name {
  font-family: var(--font-display);
  font-weight: 800;
  font-stretch: 118%;
  font-size: 0.9375rem;
  letter-spacing: -0.025em;
  white-space: nowrap;
}

.brand__tag {
  font-size: 0.6875rem;
  color: var(--text-muted);
  white-space: nowrap;
}

.topnav {
  display: flex;
  align-items: center;
  gap: var(--s-1);
  margin-left: var(--s-3);
  /* Safety net before hydration measures: clip an overrunning bar instead
     of letting it scroll the page. JS folds the tail into the "Más" menu. */
  min-width: 0;
  overflow: hidden;
}

/* Same footprint as a link so it measures identically on the rail. Only the
   button's UA font-family needs resetting — .topnav__link supplies the rest. */
.topnav__more {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  border: 0;
  background: transparent;
  font-family: inherit;
  cursor: pointer;
}

/* Measuring rail: laid out like the real nav but removed from flow and
   from view. overflow is re-opened so nothing is clipped while measuring. */
.railnav {
  position: absolute;
  top: 0;
  /* Off to the left, never the right — a wide rail at left:0 would extend
     past the viewport edge and scroll the page it exists to prevent. */
  left: -99999px;
  margin: 0;
  overflow: visible;
  white-space: nowrap;
  visibility: hidden;
  pointer-events: none;
}

.topnav__link {
  position: relative;
  padding: var(--s-2);
  border-radius: var(--r-md);
  font-size: var(--t-sm);
  font-weight: 500;
  color: var(--text-muted);
  text-decoration: none;
  white-space: nowrap;
  transition: color var(--dur) var(--ease), background var(--dur) var(--ease);
}

.topnav__link:hover {
  color: var(--text);
  background: var(--surface-sunken);
}

.topnav__link--active {
  color: var(--text);
  font-weight: 600;
}

/* The active marker is a short gold rule — the same vocabulary as the
   magnitude bar, reused for "you are here". */
.topnav__link--active::after {
  content: "";
  position: absolute;
  left: var(--s-2);
  right: var(--s-2);
  bottom: 2px;
  height: 2px;
  border-radius: 1px;
  background: var(--sol);
}

.topbar__actions {
  display: flex;
  align-items: center;
  gap: var(--s-2);
  margin-left: auto;
}

.topsearch {
  position: relative;
  display: flex;
  align-items: center;
}

.topsearch__icon {
  position: absolute;
  left: 9px;
  color: var(--text-muted);
  pointer-events: none;
}

.topsearch__input {
  width: clamp(150px, 18vw, 200px);
  padding: 7px var(--s-3) 7px 32px;
  border: 1px solid var(--rule);
  border-radius: var(--r-full);
  background: var(--surface-sunken);
  color: var(--text);
  font-size: var(--t-sm);
  font-family: var(--font-body);
  transition: border-color var(--dur) var(--ease);
}

.topsearch__input::placeholder { color: var(--text-muted); }

.topsearch__input:focus {
  border-color: var(--celeste);
  background: var(--surface);
}

.topsearch__input:focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: 1px;
}

.iconbtn {
  display: grid;
  place-items: center;
  min-width: 34px;
  height: 34px;
  padding: 0 var(--s-2);
  border: 1px solid var(--rule);
  border-radius: var(--r-md);
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  transition: color var(--dur) var(--ease), border-color var(--dur) var(--ease);
}

.iconbtn:hover {
  color: var(--text);
  border-color: var(--rule-strong);
}

.iconbtn__label {
  font-family: var(--font-mono);
  font-size: var(--t-xs);
  font-weight: 600;
  letter-spacing: 0.06em;
}

.iconbtn--menu { display: none; }

.loginbtn {
  display: inline-flex;
  align-items: center;
  height: 34px;
  padding: 0 var(--s-4);
  border-radius: var(--r-md);
  font-size: var(--t-sm);
  white-space: nowrap;
}

.drawer__sub--btn {
  width: 100%;
  border: 0;
  background: transparent;
  text-align: left;
  font: inherit;
  cursor: pointer;
}

/* ---- Mobile drawer ---- */
.drawer {
  background: var(--surface) !important;
  border-left: 1px solid var(--rule) !important;
}

.drawer__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s-3);
  padding: var(--s-4);
  border-bottom: 1px solid var(--rule);
}

.drawer__brand {
  display: flex;
  align-items: center;
  gap: var(--s-2);
  min-width: 0;
  text-decoration: none;
  color: var(--text);
}

.drawer__name {
  font-family: var(--font-display);
  font-weight: 800;
  font-stretch: 118%;
  font-size: 0.875rem;
  letter-spacing: -0.025em;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.drawer__x {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  flex: none;
  border: 0;
  border-radius: var(--r-md);
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
}

.drawer__x:hover { color: var(--text); background: var(--surface-sunken); }

.drawer__search {
  position: relative;
  display: flex;
  align-items: center;
  margin: var(--s-4);
}

.drawer__searchicon {
  position: absolute;
  left: 10px;
  color: var(--text-muted);
  pointer-events: none;
}

.drawer__searchinput {
  width: 100%;
  padding: 9px var(--s-3) 9px 34px;
  border: 1px solid var(--rule);
  border-radius: var(--r-md);
  background: var(--surface-sunken);
  color: var(--text);
  font-family: var(--font-body);
  font-size: var(--t-sm);
}

.drawer__searchinput:focus {
  border-color: var(--celeste);
  background: var(--surface);
}

.drawer__nav {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 0 var(--s-3);
}

.drawer__link {
  display: flex;
  align-items: center;
  gap: var(--s-3);
  padding: var(--s-3);
  border-radius: var(--r-md);
  color: var(--text-muted);
  text-decoration: none;
  font-weight: 500;
  font-size: var(--t-base);
}

.drawer__link:hover { background: var(--surface-sunken); color: var(--text); }

.drawer__link--active {
  color: var(--text);
  background: var(--surface-sunken);
  box-shadow: inset 3px 0 0 var(--sol);
}

.drawer__ext { margin-left: auto; opacity: 0.6; }

/* Grouped sections in the drawer: the head looks like any other `.drawer__link`. */
.drawer__summary { display: flex; align-items: center; gap: var(--s-3); }

.drawer__group :deep(.collapse__head) {
  padding: var(--s-3);
  border-radius: var(--r-md);
  color: var(--text-muted);
  font-weight: 500;
}

.drawer__group :deep(.collapse__head:hover) { background: var(--surface-sunken); color: var(--text); }
.drawer__group :deep(.collapse__body) { padding: 0; }

.drawer__children {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 2px 0 var(--s-2) var(--s-4);
  padding-left: var(--s-2);
  border-left: 1px solid var(--rule);
}

.drawer__child { font-size: var(--t-sm); }

/* Section heading inside a multi-section drawer group (Señales, Investigaciones).
   Mono + tracking marks it as a label rather than another tappable row. */
.drawer__grouphead {
  margin: var(--s-3) 0 var(--s-1);
  font-family: var(--font-mono);
  font-size: var(--t-xs);
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text-muted);
}

.drawer__grouphead:first-child { margin-top: var(--s-1); }

.drawer__foot {
  margin-top: auto;
  padding: var(--s-4);
  border-top: 1px solid var(--rule);
}

.drawer__sub {
  display: block;
  padding: var(--s-2) var(--s-1);
  font-size: var(--t-sm);
  color: var(--celeste-deep);
  text-decoration: none;
}

.drawer__prefs {
  display: flex;
  flex-direction: column;
  gap: var(--s-1);
  margin-top: var(--s-2);
}

/* Opt-in actions pinned to the top of the drawer (tour, support). Boxed so
   they read as actions, not nav, and stay reachable without scrolling the
   long section list below. */
.drawer__quick {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: var(--s-3) var(--s-4) 0;
  padding: var(--s-1) var(--s-2);
  border: 1px solid var(--rule);
  border-radius: var(--r-md);
  background: var(--surface-sunken);
}

.drawer__pref {
  display: flex;
  align-items: center;
  gap: var(--s-2);
  padding: var(--s-2) var(--s-1);
  border: 0;
  background: transparent;
  color: var(--text-muted);
  font-family: var(--font-body);
  font-size: var(--t-sm);
  text-align: left;
  cursor: pointer;
}

.drawer__pref:hover { color: var(--text); }

/* ---- Footer ---- */
/* An ink band closes the page. `--ink` has no dark-mode override, so this
   surface reads identically in both themes and every value below comes from
   the closed ink scale (14.2:1 / 9.5:1 / 6.7:1 / 7.1:1 against it). The
   hairline is not decoration: in dark mode `--ink` and `--bg` sit at 1.2:1,
   and without it the band's top edge dissolves. */
.foot {
  margin-top: var(--s-9);
  border-top: 1px solid var(--ink-rule);
  background: var(--ink);
  color: var(--ink-fg);
}

/* Four zones across the band: who publishes it, the two ways in, and the
   record's provenance. The ledger takes the last track rather than sitting
   under the brand — at 1400px a right-hugged pair of link columns left a
   void through the middle of the footer. */
.foot__inner {
  display: grid;
  grid-template-columns:
    minmax(0, 1.15fr) minmax(0, 0.8fr) minmax(0, 0.8fr) minmax(19rem, 1.35fr);
  grid-template-areas: "ident explore site data";
  gap: var(--s-6) var(--s-7);
  padding-block: var(--s-7) var(--s-6);
}

.foot__ident {
  grid-area: ident;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--s-3);
  /* A measure for the identity block, not for the page. */
  max-width: 24rem;
}

/* El buzón del sitio va debajo de la marca: está en todas las páginas sin sumar una columna. */
.foot__feedback { margin-top: var(--s-2); }

.foot__explore { grid-area: explore; }
.foot__site { grid-area: site; }
.foot__data { grid-area: data; }

.foot__brand {
  display: flex;
  align-items: center;
  gap: var(--s-3);
  color: inherit;
  text-decoration: none;
}

/* The mark's own field IS `--ink` — on this surface only its gold rules would
   survive. Raise the field one step so the tile reads as a stamp. Specificity
   deliberately exceeds BrandMark's own dark-theme override. */
.foot .foot__brand :deep(.brandmark__field) { fill: var(--ink-2); }

.foot__brandtext {
  display: flex;
  flex-direction: column;
  gap: 2px;
  line-height: 1.2;
}

.foot__name {
  font-family: var(--font-display);
  font-weight: 800;
  font-stretch: 118%;
  font-size: var(--t-lg);
  letter-spacing: -0.025em;
  color: var(--ink-fg-strong);
}

.foot__tag {
  font-size: var(--t-sm);
  color: var(--ink-fg-dim);
}

/* Column labels. Mono + tracking marks them as field labels rather than
   another tappable row — the same grammar as the drawer and menu headings. */
.foot__head {
  margin: 0 0 var(--s-2);
  font-family: var(--font-mono);
  font-size: var(--t-xs);
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--ink-fg-faint);
}

.foot__col {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

/* WCAG 2.2 SC 2.5.8: a standalone link is a control and needs a 24×24 hit
   area. The box grows; the type does not move. */
.foot__link {
  display: inline-flex;
  align-items: center;
  gap: var(--s-2);
  min-height: 26px;
  font-size: var(--t-sm);
  color: var(--ink-fg-dim);
  text-decoration: none;
  transition: color var(--dur) var(--ease);
}

.foot__link:hover {
  color: var(--ink-fg-strong);
  text-decoration: underline;
  text-underline-offset: 3px;
}

.foot__link:focus-visible,
.foot__legal a:focus-visible,
.foot__brand:focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: 3px;
  border-radius: var(--r-sm);
}

/* Inside a ledger value the link IS the value, so it sits tighter than a
   column row — but it is still a standalone control, so it keeps the 24px
   target (SC 2.5.8). The row is 36px, so nothing grows. */
.foot__link--inline {
  min-height: 24px;
  gap: var(--s-1);
  color: var(--ink-link);
}

/* The glyph belongs to the word before it, so it keeps less than the row's
   own icon gap — measured on the rendered row, not guessed. */
.foot__ext {
  margin-inline-start: -3px;
  opacity: 0.6;
  transition: transform var(--dur) var(--ease), opacity var(--dur) var(--ease);
}

.foot__link:hover .foot__ext {
  opacity: 1;
  transform: translate(1px, -1px);
}

/* The provenance ledger: a raised cell on ink, bordered rather than shadowed. */
.ledger {
  width: 100%;
  border: 1px solid var(--ink-rule);
  border-radius: var(--r-lg);
  background: var(--ink-fill);
  padding-block: var(--s-1);
}

.ledger__rows { margin: 0; }

.ledger__row {
  display: grid;
  grid-template-columns: 6.5rem minmax(0, 1fr);
  gap: var(--s-3);
  padding: var(--s-2) var(--s-4);
  border-top: 1px solid var(--ink-rule-soft);
}

.ledger__row:first-child { border-top: 0; }

.ledger__k {
  align-self: center;
  font-family: var(--font-mono);
  font-size: var(--t-xs);
  letter-spacing: 0.04em;
  color: var(--ink-fg-faint);
}

.ledger__v {
  margin: 0;
  min-width: 0;
  font-size: var(--t-sm);
  color: var(--ink-fg-dim);
  overflow-wrap: anywhere;
}

.ledger__v--mono {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
}

/* Fine print, on its own rule so it reads as the record's footer note rather
   than competing with the nav above it. */
.foot__bottom { border-top: 1px solid var(--ink-rule-soft); }

.foot__bottominner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--s-2) var(--s-5);
  padding-block: var(--s-4);
}

/* El botón del asistente queda fijo abajo a la derecha: los enlaces legales terminan arriba de él. */
@media (width <= 768px) {
  .foot__bottominner { padding-bottom: calc(52px + var(--s-6)); }
}

.foot__disclaimer {
  margin: 0;
  font-size: var(--t-xs);
  color: var(--ink-fg-faint);
}

.foot__legal {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s-4);
}

.foot__legal a {
  display: inline-flex;
  align-items: center;
  min-height: 24px;
  font-size: var(--t-xs);
  color: var(--ink-fg-faint);
  text-decoration: none;
  transition: color var(--dur) var(--ease);
}

.foot__legal a:hover {
  color: var(--ink-fg);
  text-decoration: underline;
  text-underline-offset: 3px;
}

@media (prefers-reduced-motion: reduce) {
  .foot__link,
  .foot__legal a,
  .foot__ext { transition: none; }

  .foot__link:hover .foot__ext { transform: none; }
}

/* ---- Responsive ---- */
/* Nav spacing and the search width are held constant across every width
   where the horizontal bar shows (≥900px). A spacing *step* inside that
   range would make widening the window drop a section into the "Más" menu
   — a bigger screen showing fewer links. Uniform metrics keep the overflow
   count strictly monotonic in width. */

/* The footer's own steps are independent of the bar's. First the ledger drops
   beneath the identity block — it needs 19rem before its label/value rows start
   fighting — while the two link columns keep their track and span both rows.
   Then, on a phone, the columns pair up under the identity block. */
@media (max-width: 1180px) {
  .foot__inner {
    grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr) minmax(0, 1fr);
    grid-template-areas:
      "ident explore site"
      "data  explore site";
    row-gap: var(--s-5);
  }

  .foot__data { align-self: start; }
}

/* Below ~1050 the identity track is under ~330px, which is where the ledger
   starts hyphenating "catalogodatos.gub.uy" — measured, not guessed. From here
   the band stacks: identity, then the two link columns as a pair, then the
   ledger at its own measure. */
@media (max-width: 1050px) {
  .foot__inner {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-template-areas:
      "ident   ident"
      "explore site"
      "data    data";
    gap: var(--s-6);
  }

  .foot__ident,
  .foot__data { max-width: 34rem; }
}

@media (max-width: 900px) {
  .topnav { display: none; }
  .iconbtn--menu { display: grid; }
  /* Brand width stays constant above 900px (keeps the fit monotonic); the
     tagline only drops once the drawer, not the bar, owns navigation. */
  .brand__tag { display: none; }
}

/* Con el buscador la barra mide 735 px, y el menú lateral ya trae otro. Entre 621 y 735 px el botón
   «Ingresar» salía cortado y toda página se corría de costado: una tableta chica, o 200 % de zoom. */
@media (max-width: 768px) {
  .topsearch { display: none; }
}

@media (max-width: 620px) {
  .brand__name { font-size: 0.875rem; }
  .brand { flex: 1 1 auto; }
  .brand, .brand__text { min-width: 0; }
  .brand__name {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* 96px above the footer plus the page's own bottom padding left a
     ~160px void on phones. Halve the footer's own contribution. */
  .foot { margin-top: var(--s-6); }
  .foot__inner {
    padding-block: var(--s-6) var(--s-5);
    gap: var(--s-5);
  }

  /* The drawer carries the theme and language controls on a phone, so
     the bar keeps only the brand and the menu. This is also what was
     pushing 27px of horizontal overflow at 360px. */
  .topbar__actions .iconbtn:not(.iconbtn--menu) { display: none; }
  .topbar__inner { gap: var(--s-2); }
}

/* Below ~400px the 6.5rem label track leaves the value too little room for
   "Compras Estatales (OCDS)", so the ledger reads as stacked label-over-value. */
@media (max-width: 400px) {
  .ledger__row {
    grid-template-columns: minmax(0, 1fr);
    gap: 2px;
  }
}

@media (max-width: 340px) {
  /* Keep the menu, brand mark and account action inside the narrowest
     supported viewport. The link keeps its accessible name via aria-label. */
  .brand__text { display: none; }
}

/* Letra al doble en el navegador, o un teléfono de menos de 352 px (DESIGN.md, «Large text»). */
@media (max-width: 22rem) {
  .foot { overflow-wrap: anywhere; }
}
</style>

<!-- Top-bar dropdowns (overflow "Más", account, language) teleport to the overlay
     container, outside this component's scoped styles — so this block is global.
     Vuetify's list default renders item text at 16px, a size jump over the 13px
     bar links; pin them to --t-sm so an opened menu reads as one system with the
     bar it drops from. -->
<style>
.navmenu .v-list-item-title {
  font-size: var(--t-sm);
  font-weight: 500;
  letter-spacing: normal;
}

.navmenu .v-list-item {
  min-height: 38px;
  padding: var(--s-1) var(--s-4);
}

.navmenu .v-list-item__prepend > .v-icon {
  font-size: 20px;
  opacity: 0.85;
  margin-inline-end: 0;
}

/* Vuetify reserves a 40px spacer after a prepend icon. Together with the
   previous icon margin this left a 40px visual hole before every label.
   Keep the framework's prepend slot, but size its spacer to our rhythm. */
.navmenu .v-list-item__prepend > .v-list-item__spacer {
  width: var(--s-3);
}

/* Section headings in the grouped menus (Qué revisar, Investigaciones).
   Vuetify's own subheader inset is wiped by the global `* { padding: 0 }`
   reset, which left these labels flush against the menu edge while every item
   below them sits at --s-4. Match that inset, and mirror the drawer's heading
   treatment so the two surfaces read as one system. */
.navmenu .v-list-subheader {
  min-height: 0;
  padding: var(--s-3) var(--s-4) var(--s-1);
  font-family: var(--font-mono);
  font-size: var(--t-xs);
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text-muted);
  opacity: 1;
}
</style>
