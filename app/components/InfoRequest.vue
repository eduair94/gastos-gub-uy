<script setup lang="ts">
/**
 * "Pedí los documentos de esta compra" — writes an access-to-information request (Ley 18.381).
 *
 * The person picks the documents and gets the letter. quesabes.uy receives it prefilled when the body
 * has a page there. In every case the text can be copied. The letter and the list of bodies live in
 * shared/info-request.ts.
 *
 * `siteRequest` is the request this site already made about the purchase, when there is one.
 */
import type { PublicInfoRequest } from '#shared/info-requests/views'
import {
  buildInfoRequest,
  INFO_REQUEST_TOPIC_KEYS,
  type InfoRequestPurchase,
  type InfoRequestTopic,
  infoRequestUrl,
} from '#shared/info-request'

const props = defineProps<{
  purchase: InfoRequestPurchase
  buyerId?: string | undefined
  siteRequest?: PublicInfoRequest | null | undefined
  /** The page shows the agency's quotes next to the price alert when there is one. */
  showReply?: boolean
}>()

const { t } = useI18n()
const { track } = useAnalytics()
const localePath = useLocalePath()

const open = ref(false)
const topics = ref<InfoRequestTopic[]>(['resolucion', 'ofertas'])

const request = computed(() => buildInfoRequest(props.purchase, topics.value))
const sendUrl = computed(() => infoRequestUrl(props.buyerId, request.value))
const fullText = computed(() => `${request.value.title}\n\n${request.value.body}`)

watch(open, (value) => {
  if (value) track('info_request_open')
})
</script>

<template>
  <section class="panel block">
    <div class="panel__head">
      <h2>{{ t('infoRequest.title') }}</h2>
    </div>
    <div class="panel__body">
      <div
        v-if="siteRequest"
        class="ir__site"
      >
        <p>
          <strong>{{ t('infoRequest.site.asked', { authority: siteRequest.authorityName, date: formatDate(siteRequest.sentAt) }) }}</strong>
        </p>
        <p>
          {{ t(`infoRequest.site.${siteRequest.status === 'sent' && siteRequest.expired ? 'expired' : siteRequest.status}`, { date: formatDate(siteRequest.dueAt) }) }}
          <a
            v-if="siteRequest.externalUrl"
            :href="siteRequest.externalUrl"
            target="_blank"
            rel="noopener external"
          >{{ t('infoRequest.site.link') }}</a>
          <NuxtLink
            v-if="siteRequest.noteId"
            :to="localePath(`/investigaciones/sin-respuesta/${siteRequest.noteId}`)"
          >{{ t('infoRequest.site.note') }}</NuxtLink>
          <NuxtLink :to="localePath('/analytics/pedidos-informacion')">{{ t('infoRequest.site.all') }}</NuxtLink>
        </p>
        <OfficialReply
          v-if="showReply"
          :request="siteRequest"
        />
      </div>
      <p class="ir__p">
        {{ t('infoRequest.dek') }}
      </p>
      <CollapsePanel
        v-model:open="open"
        lazy
        :title="t('infoRequest.open')"
      >
        <div class="ir">
          <fieldset class="ir__topics">
            <legend>{{ t('infoRequest.topicsLabel') }}</legend>
            <label
              v-for="k in INFO_REQUEST_TOPIC_KEYS"
              :key="k"
              class="ir__topic"
            >
              <input
                v-model="topics"
                type="checkbox"
                :value="k"
              >
              {{ t(`infoRequest.topic.${k}`) }}
            </label>
          </fieldset>

          <p
            v-if="!topics.length"
            class="ir__p"
            role="status"
          >
            {{ t('infoRequest.pickOne') }}
          </p>
          <template v-else>
            <label
              class="ir__label"
              for="info-request-text"
            >{{ t('infoRequest.textLabel') }}</label>
            <textarea
              id="info-request-text"
              class="ir__text"
              readonly
              rows="12"
              lang="es"
              :value="fullText"
            />

            <div class="ir__actions">
              <a
                v-if="sendUrl"
                :href="sendUrl"
                target="_blank"
                rel="noopener external"
                class="ir__btn ir__btn--primary u-cta"
                @click="track('info_request_send')"
              >
                <v-icon size="18">mdi-open-in-new</v-icon>
                {{ t('infoRequest.send') }}
              </a>
              <CopyButton
                :value="fullText"
                :label="t('infoRequest.copy')"
                field="info_request"
                show-label
                class="ir__copy"
              />
            </div>
            <ul class="ir__notes">
              <li>{{ sendUrl ? t('infoRequest.noteSend') : t('infoRequest.noteNoPage') }}</li>
              <li>{{ t('infoRequest.noteIdentity') }}</li>
              <li>{{ t('infoRequest.noteDeadline') }}</li>
              <li>
                <a
                  href="https://www.gub.uy/unidad-acceso-informacion-publica/como-solicitar-informacion-publica"
                  target="_blank"
                  rel="noopener external"
                >{{ t('infoRequest.official') }}</a>
              </li>
            </ul>
          </template>
        </div>
      </CollapsePanel>
    </div>
  </section>
</template>

<style scoped>
.ir__p { margin: 0 0 var(--s-3); max-width: 72ch; font-size: var(--t-sm); line-height: 1.55; }
.ir__site {
  display: grid;
  gap: var(--s-1);
  max-width: 72ch;
  margin-bottom: var(--s-4);
  padding: var(--s-3);
  border: 1px solid var(--rule);
  border-radius: var(--r-md);
  background: var(--surface-sunken);
  font-size: var(--t-sm);
  line-height: 1.55;
}
.ir__site p { margin: 0; }
.ir__site a { color: var(--celeste-deep); }

.ir { display: grid; gap: var(--s-3); min-width: 0; }

.ir__topics { display: grid; gap: var(--s-1); margin: 0; padding: 0; border: 0; }
.ir__topics legend,
.ir__label { margin-bottom: var(--s-1); font-size: var(--t-sm); font-weight: 600; }

.ir__topic {
  display: flex;
  align-items: center;
  gap: var(--s-2);
  min-height: 32px;
  font-size: var(--t-sm);
  cursor: pointer;
}

.ir__text {
  width: 100%;
  padding: var(--s-3);
  resize: vertical;
  border: 1px solid var(--rule);
  border-radius: var(--r-md);
  background: var(--surface-sunken);
  color: var(--text);
  font-size: var(--t-sm);
  line-height: 1.55;
}

.ir__text:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }

.ir__actions { display: flex; flex-wrap: wrap; gap: var(--s-3); }

.ir__btn {
  display: inline-flex;
  align-items: center;
  gap: var(--s-2);
  min-height: 40px;
  padding-inline: var(--s-4);
  border: 1px solid var(--rule-strong);
  border-radius: var(--r-md);
  background: var(--surface);
  color: var(--text);
  font-size: var(--t-sm);
  font-weight: 600;
  text-decoration: none;
  cursor: pointer;
}

.ir__btn:hover { border-color: var(--celeste); }
.ir__btn--primary { border-color: var(--cta-fill); background: var(--cta-fill); color: var(--cta-fg); }
.ir__copy { min-height: 40px; padding-inline: var(--s-4); font-size: var(--t-sm); }

.ir__notes {
  display: grid;
  gap: var(--s-1);
  max-width: 76ch;
  margin: 0;
  padding-left: var(--s-5);
  font-size: var(--t-xs);
  line-height: 1.5;
  color: var(--text-muted);
}
.ir__notes a { color: var(--celeste-deep); }
</style>
