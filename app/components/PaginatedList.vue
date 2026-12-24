<script setup lang="ts">
/**
 * The one paginated list.
 *
 * Wrap any list's results in this and pagination becomes a solved problem
 * everywhere at once: a sticky pager pins below the app header, a matching
 * one sits at the foot, and every page change scrolls the results back to
 * the top. No page wires an anchor, a scroll target, or two pager
 * instances by hand — this owns all of that, so the behaviour can only
 * ever live in one place.
 *
 * It holds a zero-height anchor at the top of the results and hands its id
 * to both pagers as their scroll target; `<DataPager>` does the scroll, so
 * a page still using the pager directly keeps working unchanged.
 *
 * Bind `v-model:page`. The pagers render only when `totalPages > 1`, so a
 * single-page or empty list shows nothing. The default slot is the results
 * (table, cards, loading + empty states — whatever the page renders); it
 * sits between the two bars.
 *
 *   <PaginatedList v-model:page="page" :total-pages="totalPages">
 *     …table / cards / loading + empty states…
 *   </PaginatedList>
 */
const props = withDefaults(defineProps<{
  page: number
  totalPages: number
  /** Render the bottom pager too. */
  foot?: boolean
  /**
   * Forwarded to `<DataPager>`: the query key that carries the page number.
   * Pass `null` when the host page keeps `page` in local state only, so the
   * pagers stay buttons instead of promising a URL that would not restore.
   */
  pageQueryKey?: string | null
  /** Se pasa a `<DataPager>`: los enlaces del pager llevan `rel="nofollow"`. */
  nofollow?: boolean
}>(), {
  foot: true,
  pageQueryKey: 'page',
  nofollow: false,
})

const emit = defineEmits<{ 'update:page': [value: number] }>()

const { t } = useI18n()

/**
 * Una página que la lista no tiene: un enlace viejo o un número escrito a mano. La lista llega vacía
 * y su mensaje («no hay resultados con esos filtros») miente. Con `totalPages` en 1 el total puede
 * no haber llegado, así que ahí decide la página.
 */
const beyond = computed(() => props.totalPages > 1 && props.page > props.totalPages)

// SSR-stable id so the pagers can bring the results anchor back under the
// header on a page change (see DataPager's scrollTargetId).
const anchorId = useId()
</script>

<template>
  <div class="plist">
    <!-- Zero-height scroll target; scroll-margin clears the sticky header. -->
    <div
      :id="anchorId"
      class="plist__anchor"
      aria-hidden="true"
    />

    <DataPager
      v-if="totalPages > 1"
      :page="page"
      :total-pages="totalPages"
      :page-query-key="pageQueryKey"
      :nofollow="nofollow"
      sticky
      :scroll-target-id="anchorId"
      @update:page="emit('update:page', $event)"
    />

    <StatePanel
      v-if="beyond"
      :title="t('common.pageBeyond.title', { page: formatNumber(page) })"
      :body="t('common.pageBeyond.body', { last: formatNumber(totalPages) })"
      :action-label="t('common.pageBeyond.action')"
      @action="emit('update:page', totalPages)"
    />
    <slot v-else />

    <DataPager
      v-if="foot && totalPages > 1 && !beyond"
      class="plist__foot"
      :page="page"
      :total-pages="totalPages"
      :page-query-key="pageQueryKey"
      :nofollow="nofollow"
      :scroll-target-id="anchorId"
      @update:page="emit('update:page', $event)"
    />
  </div>
</template>

<style scoped>
/* Alto del paginador pegajoso más su separación: ver `scroll-margin-block` en main.scss. */
.plist { width: 100%; --sticky-extra: 64px; }

.plist__anchor {
  scroll-margin-top: calc(var(--header-h) + var(--s-3));
}

/* Parent-scoped class lands on the foot <DataPager>'s root. */
.plist__foot { margin-top: var(--s-5); }
</style>
