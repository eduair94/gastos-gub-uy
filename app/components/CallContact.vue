<script setup lang="ts">
// The contracting unit's contact. Public data republished from the official site
// that published the call (`site`), shown verbatim.
interface Contact { name?: string, telephone?: string, faxNumber?: string, email?: string }
const props = withDefaults(
  defineProps<{ contact?: Contact | null, organism?: string | null, site?: string }>(),
  { contact: null, organism: null, site: 'comprasestatales.gub.uy' },
)
const { t } = useI18n()

const has = computed(() => {
  const c = props.contact
  return !!(c && (c.email || c.telephone || c.name))
})

// tel: needs the raw number; strip the "INT 151/152" annotation for the link
// but keep the full string on screen.
const telHref = computed(() => {
  const raw = props.contact?.telephone ?? ''
  const digits = raw.replace(/[^\d+]/g, '')
  return digits ? `tel:${digits}` : ''
})
</script>

<template>
  <section
    v-if="has"
    class="panel calldetail__section cc"
  >
    <h2 class="u-eyebrow">
      {{ t('contactPanel.title') }}
    </h2>
    <ul class="cc__list">
      <li
        v-if="contact?.name"
        class="cc__row"
      >
        <v-icon
          size="16"
          class="cc__icon"
        >
          mdi-account-outline
        </v-icon>
        <span class="cc__val">{{ contact.name }}</span>
      </li>
      <li
        v-if="organism"
        class="cc__row"
      >
        <v-icon
          size="16"
          class="cc__icon"
        >
          mdi-office-building-outline
        </v-icon>
        <span class="cc__val u-truncate">{{ organism }}</span>
      </li>
      <li
        v-if="contact?.email"
        class="cc__row"
      >
        <v-icon
          size="16"
          class="cc__icon"
        >
          mdi-email-outline
        </v-icon>
        <a
          class="cc__val cc__link u-truncate"
          :href="`mailto:${contact.email}`"
          :aria-label="t('contactPanel.srEmail', { v: contact.email })"
        >{{ contact.email }}</a>
        <CopyButton
          class="cc__copy"
          :value="contact.email"
          :label="t('contactPanel.copyEmail')"
        />
      </li>
      <li
        v-if="contact?.telephone"
        class="cc__row"
      >
        <v-icon
          size="16"
          class="cc__icon"
        >
          mdi-phone-outline
        </v-icon>
        <a
          v-if="telHref"
          class="cc__val cc__link u-truncate"
          :href="telHref"
          :aria-label="t('contactPanel.srPhone', { v: contact.telephone })"
        >{{ contact.telephone }}</a>
        <span
          v-else
          class="cc__val u-truncate"
        >{{ contact.telephone }}</span>
        <CopyButton
          class="cc__copy"
          :value="contact.telephone"
          :label="t('contactPanel.copyPhone')"
        />
      </li>
    </ul>
    <p class="cc__note">
      {{ t('contactPanel.note', { site }) }}
    </p>
  </section>
</template>

<style scoped>
/* Own the inner padding + header spacing outright. The parent pages style
   `.calldetail__section` in their own scoped blocks, which reaches this
   component's root but never its inner <h2> (Vue scoping), so the header sat
   flush and — on the contract page, where `.calldetail__section` isn't defined
   at all — so did the whole card. Keeping it self-contained makes it correct on
   every page. Inter-card spacing is left to the parent layout (flex gap on the
   llamado aside; the `.block + .block` rhythm on the contract aside). */
.cc { padding: var(--s-5); }
.cc > h2 { margin: 0 0 var(--s-3); }
.cc__list { list-style: none; margin: 0; padding: 0; border: 1px solid var(--rule); border-radius: var(--r-md); overflow: hidden; }
.cc__row { display: flex; align-items: center; gap: var(--s-2); padding: var(--s-2) var(--s-3); font-size: var(--t-sm); }
.cc__row + .cc__row { border-top: 1px solid var(--rule); }
.cc__icon { color: var(--celeste-deep); flex: none; }
.cc__val { min-width: 0; }
.cc__link { color: var(--celeste-deep); text-decoration: none; }
.cc__link:hover { text-decoration: underline; }
.cc__copy { margin-left: auto; }
.cc__note { margin: var(--s-2) 0 0; font-size: var(--t-xs); color: var(--text-muted); }
</style>
