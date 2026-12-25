<script setup lang="ts">
import { noticeFor } from '#shared/newsletter/notices'
import { knownModel } from '#shared/utils/newsletter-model'

const { t, locale } = useI18n()
const { counted } = useCounted()
const localePath = useLocalePath()
const route = useRoute()

interface Expense {
  rank: number
  releaseId: string
  title: string
  buyerName?: string
  supplierNames: string[]
  amountUyu: number
  publishedAt: string
}

interface Finding {
  anomalyId: string
  releaseId: string
  type: string
  severity: 'low' | 'medium' | 'high' | 'critical'
  description: string
  buyerName?: string
  supplierName?: string
  itemDescription?: string
  detectedValue: number
  expectedMin: number
  expectedMax: number
  currency?: string
  zScore?: number
  aiExplainable?: 'yes' | 'no' | 'uncertain'
  aiCategory?: string
}

/** A spending topic's movement inside the week (shared/spending-topics.ts). */
interface TopicHighlight {
  topicKey: string
  slug: string
  label: string
  newContracts: number
  newTotalUyu: number
  items: {
    ocid: string
    releaseId?: string
    title: string
    buyerName?: string
    amountUyu: number
    hasAmount: boolean
  }[]
}

interface Issue {
  weekKey: string
  slug: string
  title: string
  excerpt: string
  periodStart: string
  periodEnd: string
  publishedAt: string
  eligibleExpenseCount: number
  totalAmountUyu: number
  topExpenses: Expense[]
  anomalySummary: {
    total: number
    highCritical: number
    unexplained: number
    dataErrors: number
    pendingAiReview: number
    bySeverity: { low: number, medium: number, high: number, critical: number }
  }
  anomalyFindings: Finding[]
  topicHighlights?: TopicHighlight[]
  analysis: { headline: string, overview: string[], spendingPatterns: string[], cautions: string[] }
  ai: { model: string, generatedAt: string }
  methodology: { expenseScope: string, anomalyDisclaimer: string }
}

const slug = String(route.params.slug ?? '')
const { data: response, error } = await useFetch<{ data: Issue }>(`/api/blog/${encodeURIComponent(slug)}`)
// Un fallo transitorio de la API sale como 5xx, no como 404. Ver app/utils/fetch-error.ts.
throwDetailFetchError(error.value, !!response.value?.data, t('newsletter.notFound'))
const issue = computed(() => response.value!.data)
const notice = noticeFor(slug)

/**
 * La edición diaria tiene otra forma que la semanal y por eso la página se bifurca.
 *
 * La diaria no trae `analysis`, ni `anomalySummary`, ni `methodology`: lleva las notas del día.
 * Los `computed` de la rama semanal —`overview` sobre todo— son perezosos, así que mientras la
 * rama diaria no los use en su plantilla, nunca se evalúan y nada revienta.
 */
const isDaily = computed(() => (issue.value as unknown as { kind?: string }).kind === 'daily')
const dailyNotes = computed(() => (issue.value as unknown as { notes?: Array<Record<string, string | number>> }).notes ?? [])
const withdrawnNotes = computed(() => (issue.value as unknown as { withdrawnNotes?: number }).withdrawnNotes ?? 0)
const dailyStamp = computed(() => (issue.value as unknown as { dayKey?: string }).dayKey ?? '')
const expensesDay = computed(() => (issue.value as unknown as { expensesDay?: string }).expensesDay ?? '')
const newAnomalies = computed(() => Number((issue.value as unknown as { newAnomalies?: number }).newAnomalies ?? 0))

const formatter = computed(() => new Intl.DateTimeFormat(locale.value === 'en' ? 'en-GB' : 'es-UY', {
  timeZone: 'America/Montevideo',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
}))
const period = computed(() => `${formatter.value.format(new Date(issue.value.periodStart))} — ${formatter.value.format(new Date(new Date(issue.value.periodEnd).getTime() - 1))}`)

/**
 * The lede, minus whatever the hero already said.
 *
 * The generator writes the excerpt and the first overview paragraph from the
 * same prompt, so on most issues they come back identical — and the reader met
 * the sentence in the hero, scrolled past a section rule, and met it again
 * word for word. Same information, shown once; if that empties the lede, the
 * original stands.
 */
const norm = (v: string) => v.replace(/\s+/g, ' ').trim().toLowerCase()
const overview = computed(() => {
  const excerpt = norm(issue.value.excerpt)
  const kept = issue.value.analysis.overview.filter(p => norm(p) !== excerpt)
  return kept.length ? kept : issue.value.analysis.overview
})

function severityLabel(severity: Finding['severity']): string {
  return t(`newsletter.severity.${severity}`)
}

function aiReviewLabel(finding: Finding): string {
  if (finding.aiCategory === 'error-carga' || finding.aiCategory === 'moneda-erronea') return t('newsletter.review.dataError')
  if (finding.aiExplainable === 'no') return t('newsletter.review.unexplained')
  if (finding.aiExplainable === 'yes') return t('newsletter.review.explained')
  return t('newsletter.review.pending')
}

const siteUrl = useRuntimeConfig().public.siteUrl as string
useSeo(() => ({
  title: issue.value.title,
  description: issue.value.excerpt,
  path: `/blog/${issue.value.slug}`,
  type: 'article',
  noindex: isDaily.value && !dailyNotes.value.length,
  jsonLd: [{
    '@context': 'https://schema.org',
    '@type': 'Article',
    'headline': issue.value.title,
    'description': issue.value.excerpt,
    'datePublished': issue.value.publishedAt,
    'dateModified': issue.value.publishedAt,
    'mainEntityOfPage': `${siteUrl}/blog/${issue.value.slug}`,
    'author': { '@type': 'Organization', 'name': 'Con la tuya, contribuyente' },
  }],
}))
</script>

<template>
  <div class="issuepage">
    <header class="issuehero">
      <div class="u-container issuehero__inner">
        <NuxtLink
          :to="localePath('/blog')"
          class="issuehero__back"
        >
          <v-icon size="16">
            mdi-arrow-left
          </v-icon>
          {{ t('newsletter.archiveTitle') }}
        </NuxtLink>
        <div class="issuehero__register u-mono">
          <span v-if="isDaily">{{ t('newsletter.dailyStamp') }} / {{ dailyStamp }}</span>
          <span v-else>{{ t('newsletter.weeklyStamp') }} / {{ issue.weekKey }}</span>
          <span>{{ period }}</span>
        </div>
        <h1>{{ issue.title }}</h1>
        <p class="issuehero__excerpt">
          {{ issue.excerpt }}
        </p>
        <div class="issuehero__meta">
          <span v-if="!isDaily && knownModel(issue.ai)">{{ t('newsletter.generatedWith', { model: knownModel(issue.ai) }) }}</span>
          <span>{{ t('newsletter.published', { date: formatter.format(new Date(issue.publishedAt)) }) }}</span>
        </div>
      </div>
    </header>

    <!-- La edición diaria: las notas del día, cada una con su enlace a la nota completa. -->
    <article
      v-if="isDaily"
      class="u-container issuebody"
    >
      <section class="lede">
        <div class="ai-note">
          <strong>{{ t('newsletter.aiLabel') }}</strong>
          <span>{{ t('newsletter.aiDisclosure') }}</span>
        </div>
      </section>

      <p v-if="withdrawnNotes">
        {{ t('dailyNote.withdrawnInIssue') }}
      </p>

      <section
        v-if="dailyNotes.length"
        class="dailynotes"
      >
        <article
          v-for="note in dailyNotes"
          :key="String(note.slug)"
          class="dailynote"
        >
          <NuxtLink
            class="dailynote__t"
            :to="localePath(`/investigaciones/diario/${note.slug}`)"
          >
            {{ note.title }}
          </NuxtLink>
          <p class="dailynote__d">
            {{ note.dek }}
          </p>
          <p class="dailynote__m">
            {{ note.measured }}
          </p>
          <NuxtLink
            class="dailynote__cta"
            :to="localePath(`/investigaciones/diario/${note.slug}`)"
          >
            {{ t('newsletter.readFull') }}
          </NuxtLink>
        </article>
      </section>

      <section
        v-if="expensesDay && issue.topExpenses?.length"
        class="dailytop"
      >
        <h2>{{ t('newsletter.dailyRankingTitle', { date: formatter.format(new Date(`${expensesDay}T12:00:00Z`)) }) }}</h2>
        <ol>
          <li
            v-for="expense in issue.topExpenses"
            :key="expense.ocid"
          >
            <NuxtLink
              v-if="expense.releaseId"
              class="dailytop__t"
              :to="localePath(`/contracts/${expense.releaseId}`)"
            >
              {{ expense.title }}
            </NuxtLink>
            <span
              v-else
              class="dailytop__t"
            >{{ expense.title }}</span>
            <span class="dailytop__b">{{ expense.buyerName }}</span>
            <MoneyAmount :amount="expense.amountUyu" />
          </li>
        </ol>
      </section>

      <p class="dailyanoms">
        {{ t('newsletter.dailyAnomalies', { n: formatNumber(newAnomalies) }, newAnomalies) }}
      </p>
    </article>

    <article
      v-else
      class="u-container issuebody"
    >
      <section
        v-if="notice"
        class="lede"
      >
        <h2>{{ notice.title }}</h2>
        <p
          v-for="paragraph in notice.paragraphs"
          :key="paragraph"
        >
          {{ paragraph }}
        </p>
        <NuxtLink :to="localePath(notice.path)">
          {{ notice.linkLabel }}
        </NuxtLink>
      </section>

      <section class="lede">
        <p
          v-for="paragraph in overview"
          :key="paragraph"
        >
          {{ paragraph }}
        </p>
        <div class="ai-note">
          <strong>{{ t('newsletter.aiLabel') }}</strong>
          <span>{{ t('newsletter.aiDisclosure') }}</span>
        </div>
      </section>

      <section class="factsline">
        <div class="factsline__money">
          <span class="u-eyebrow">{{ t('newsletter.weekTotal') }}</span>
          <MoneyAmount
            :amount="issue.totalAmountUyu"
            size="xl"
          />
        </div>
        <dl>
          <div>
            <dt>{{ t('newsletter.awards') }}</dt>
            <dd class="u-mono">
              {{ formatNumber(issue.eligibleExpenseCount) }}
            </dd>
          </div>
          <div>
            <dt>{{ t('newsletter.anomalySignals') }}</dt>
            <dd class="u-mono">
              {{ formatNumber(issue.anomalySummary.total) }}
            </dd>
          </div>
          <div>
            <dt>{{ t('newsletter.highCritical') }}</dt>
            <dd class="u-mono">
              {{ formatNumber(issue.anomalySummary.highCritical) }}
            </dd>
          </div>
        </dl>
      </section>

      <section class="section">
        <div class="section__head">
          <p class="u-eyebrow">
            {{ t('newsletter.rankingEyebrow') }}
          </p>
          <h2>{{ t('newsletter.rankingTitle') }}</h2>
          <p>{{ t('newsletter.rankingLead') }}</p>
        </div>
        <ol class="ledger">
          <li
            v-for="expense in issue.topExpenses"
            :id="`gasto-${expense.rank}`"
            :key="expense.releaseId"
            class="ledger__row"
          >
            <span class="ledger__rank u-mono">{{ String(expense.rank).padStart(2, '0') }}</span>
            <div class="ledger__identity">
              <NuxtLink :to="localePath(`/contracts/${expense.releaseId}`)">
                {{ expense.title }}
              </NuxtLink>
              <span>{{ expense.buyerName || t('newsletter.notReported') }}</span>
              <span>{{ expense.supplierNames.join(', ') || t('newsletter.notReported') }}</span>
            </div>
            <MoneyAmount
              :amount="expense.amountUyu"
              compact
              size="md"
            />
          </li>
        </ol>
      </section>

      <section class="section">
        <div class="section__head">
          <p class="u-eyebrow">
            {{ t('newsletter.patternsEyebrow') }}
          </p>
          <h2>{{ t('newsletter.patternsTitle') }}</h2>
        </div>
        <ul class="patterns">
          <li
            v-for="pattern in issue.analysis.spendingPatterns"
            :key="pattern"
          >
            {{ pattern }}
          </li>
        </ul>
      </section>

      <section class="section anomaly">
        <div class="section__head">
          <p class="u-eyebrow">
            {{ t('newsletter.anomaliesEyebrow') }}
          </p>
          <h2>{{ t('newsletter.anomaliesTitle') }}</h2>
          <p>{{ issue.methodology.anomalyDisclaimer }}</p>
        </div>
        <dl class="anomaly__summary">
          <div>
            <dt>{{ t('newsletter.unexplained') }}</dt>
            <dd>{{ formatNumber(issue.anomalySummary.unexplained) }}</dd>
          </div>
          <div>
            <dt>{{ t('newsletter.dataErrors') }}</dt>
            <dd>{{ formatNumber(issue.anomalySummary.dataErrors) }}</dd>
          </div>
          <div>
            <dt>{{ t('newsletter.pendingAi') }}</dt>
            <dd>{{ formatNumber(issue.anomalySummary.pendingAiReview) }}</dd>
          </div>
        </dl>
        <ul class="findings">
          <li
            v-for="finding in issue.anomalyFindings"
            :key="finding.anomalyId"
          >
            <div class="finding__top">
              <span
                class="finding__severity"
                :class="`finding__severity--${finding.severity}`"
              >{{ severityLabel(finding.severity) }}</span>
              <span class="finding__review">{{ aiReviewLabel(finding) }}</span>
            </div>
            <NuxtLink
              :to="localePath(`/contracts/${finding.releaseId}`)"
              class="finding__title"
            >
              {{ finding.itemDescription || finding.description }}
            </NuxtLink>
            <p>{{ finding.buyerName || t('newsletter.notReported') }} · {{ finding.supplierName || t('newsletter.notReported') }}</p>
            <div class="finding__range">
              <span>{{ t('newsletter.detected') }}</span>
              <MoneyAmount
                :amount="finding.detectedValue"
                :currency="finding.currency || 'UYU'"
                compact
                size="sm"
              />
              <span>{{ t('newsletter.expected') }}</span>
              <MoneyAmount
                :amount="finding.expectedMin"
                :currency="finding.currency || 'UYU'"
                compact
                size="sm"
              />
              <span>—</span>
              <MoneyAmount
                :amount="finding.expectedMax"
                :currency="finding.currency || 'UYU'"
                compact
                size="sm"
              />
            </div>
          </li>
        </ul>
      </section>

      <!-- Spending topics. Rendered only when the week moved one: a permanent
           "0 new contracts" block teaches the reader to skip the section. -->
      <section
        v-if="issue.topicHighlights?.length"
        class="section"
      >
        <div class="section__head">
          <p class="u-eyebrow">
            {{ t('newsletter.topicsEyebrow') }}
          </p>
          <h2>{{ t('newsletter.topicsTitle') }}</h2>
          <p class="section__note">
            {{ t('newsletter.topicsNote') }}
          </p>
        </div>
        <div
          v-for="topic in issue.topicHighlights"
          :key="topic.topicKey"
          class="topic"
        >
          <h3>
            <NuxtLink :to="localePath(`/analytics/${topic.slug}`)">
              {{ topic.label }}
            </NuxtLink>
          </h3>
          <p>{{ counted('newContracts', topic.newContracts) }}</p>
          <ul class="findings">
            <li
              v-for="item in topic.items"
              :key="item.ocid"
            >
              <NuxtLink
                v-if="item.releaseId"
                :to="localePath(`/contracts/${item.releaseId}`)"
                class="finding__title"
              >
                {{ item.title }}
              </NuxtLink>
              <span
                v-else
                class="finding__title"
              >{{ item.title }}</span>
              <p>{{ item.buyerName || t('newsletter.notReported') }}</p>
              <MoneyAmount
                :amount="item.hasAmount ? item.amountUyu : null"
                compact
                size="sm"
              />
            </li>
          </ul>
        </div>
      </section>

      <section class="section methodology">
        <div class="section__head">
          <p class="u-eyebrow">
            {{ t('newsletter.methodologyEyebrow') }}
          </p>
          <h2>{{ t('newsletter.methodologyTitle') }}</h2>
        </div>
        <p>{{ issue.methodology.expenseScope }}</p>
        <ul>
          <li
            v-for="caution in issue.analysis.cautions"
            :key="caution"
          >
            {{ caution }}
          </li>
        </ul>
      </section>

      <NewsletterSubscription />
    </article>
  </div>
</template>

<style scoped>
.issuepage { padding-bottom: var(--s-9); }
/* Primary text is `--text`, never `--ink`. `--ink` is a dark SURFACE and keeps
   its dark value in both themes, so using it as an ink painted these links
   #0f2233 on a #12283a card in dark mode — 1.07:1, twenty-one invisible
   contract titles on this page alone. `--text` is the pair that flips. */
.issuehero { background: var(--ink); color: var(--ink-fg); border-bottom: 1px solid var(--ink-rule); }
.issuehero__inner { padding-block: var(--s-6) clamp(var(--s-7), 7vw, var(--s-9)); }
.issuehero__back { display: inline-flex; align-items: center; gap: var(--s-1); color: var(--ink-fg-dim); font-size: var(--t-sm); text-decoration: none; }
.issuehero__back:hover { color: var(--ink-fg); }
.issuehero__register { display: flex; flex-wrap: wrap; justify-content: space-between; gap: var(--s-3); margin-top: var(--s-5); padding-block: var(--s-2); border-block: 1px solid var(--ink-rule); color: var(--ink-fg-dim); font-size: var(--t-xs); text-transform: uppercase; }
.issuehero h1 { max-width: 22ch; margin: var(--s-5) 0 var(--s-3); font-family: var(--font-display); font-size: clamp(var(--t-2xl), 5vw, var(--t-3xl)); line-height: 1.07; text-wrap: balance; color: #fff; }
.issuehero__excerpt { max-width: 70ch; color: var(--ink-fg-dim); font-size: var(--t-lg); line-height: 1.55; }
.issuehero__meta { display: flex; flex-wrap: wrap; gap: var(--s-2) var(--s-5); margin-top: var(--s-5); color: var(--ink-fg-dim); font-size: var(--t-sm); }
.issuebody { display: grid; gap: var(--s-8); max-width: 1040px; padding-top: var(--s-7); }
.lede { max-width: 780px; font-size: var(--t-lg); line-height: 1.75; }
.lede > p { margin: 0 0 var(--s-4); }
.ai-note { display: flex; gap: var(--s-3); padding: var(--s-4); border-left: 3px solid var(--celeste-deep); background: var(--surface-sunken); color: var(--text); font-size: var(--t-sm); line-height: 1.55; }
.ai-note strong { flex: none; color: var(--text); }
.factsline { display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(280px, .7fr); gap: var(--s-6); padding: var(--s-5); border: 1px solid var(--rule-strong); background: var(--surface); }
.factsline__money { display: grid; gap: var(--s-2); }
.factsline dl { display: grid; gap: var(--s-2); margin: 0; }
.factsline dl div { display: flex; align-items: baseline; justify-content: space-between; gap: var(--s-3); padding-bottom: var(--s-2); border-bottom: 1px solid var(--rule); }
.factsline dt { color: var(--text-muted); font-size: var(--t-sm); }
.factsline dd { margin: 0; font-size: var(--t-lg); font-weight: 700; }
.section { min-width: 0; }
.section__head { max-width: 760px; margin-bottom: var(--s-5); }
.section__head h2 { margin: var(--s-2) 0 var(--s-3); font-family: var(--font-display); font-size: var(--t-2xl); line-height: 1.15; }
.section__head > p:not(.u-eyebrow) { color: var(--text-muted); line-height: 1.6; }
.ledger { list-style: none; margin: 0; padding: 0; border-top: 1px solid var(--rule-strong); }
.ledger__row { display: grid; grid-template-columns: 42px minmax(0, 1fr) auto; align-items: start; gap: var(--s-4); padding: var(--s-5) 0; border-bottom: 1px solid var(--rule); }
.ledger__rank { color: var(--text-muted); font-size: var(--t-sm); }
.ledger__identity { display: grid; gap: var(--s-1); min-width: 0; }
.ledger__identity a { color: var(--text); font-weight: 700; line-height: 1.35; text-decoration: none; }
.ledger__identity a:hover { color: var(--celeste-deep); text-decoration: underline; }
.ledger__identity span { color: var(--text-muted); font-size: var(--t-sm); line-height: 1.45; }
.patterns { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--s-3); list-style: none; margin: 0; padding: 0; }
.patterns li { padding: var(--s-4); border: 1px solid var(--rule); background: var(--surface); line-height: 1.55; }
.anomaly { padding: var(--s-5); border: 1px solid var(--rule-strong); background: var(--surface-sunken); }
.anomaly__summary { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--s-3); margin: 0 0 var(--s-5); }
.anomaly__summary div { padding: var(--s-3); border: 1px solid var(--rule); background: var(--surface); }
.anomaly__summary dt { color: var(--text-muted); font-size: var(--t-sm); }
.anomaly__summary dd { margin: var(--s-1) 0 0; font-family: var(--font-mono); font-size: var(--t-xl); }
.findings { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--s-3); list-style: none; margin: 0; padding: 0; }
.findings li { min-width: 0; padding: var(--s-4); border: 1px solid var(--rule); background: var(--surface); }
.finding__top { display: flex; flex-wrap: wrap; justify-content: space-between; gap: var(--s-2); margin-bottom: var(--s-3); font-size: var(--t-xs); }
.finding__severity { padding: 2px var(--s-2); border-radius: var(--r-sm); background: var(--surface-sunken); }
.finding__severity--high, .finding__severity--critical { color: var(--alerta); }
.finding__review { color: var(--text-muted); }
.finding__title { color: var(--text); font-weight: 700; line-height: 1.4; text-decoration: none; }
.finding__title:hover { color: var(--celeste-deep); text-decoration: underline; }
.findings p { margin: var(--s-2) 0 0; color: var(--text-muted); font-size: var(--t-sm); line-height: 1.45; }
.finding__range { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s-1) var(--s-2); margin-top: var(--s-3); padding-top: var(--s-3); border-top: 1px solid var(--rule); color: var(--text-muted); font-size: var(--t-sm); }
.methodology { padding-top: var(--s-5); border-top: 1px solid var(--rule-strong); }
.methodology > p, .methodology li { color: var(--text-muted); line-height: 1.6; }
/* La edición diaria. Una nota por bloque, cada una con su enlace propio. */
.dailynotes { display: grid; gap: var(--s-6); }
.dailynote { padding-bottom: var(--s-5); border-bottom: 1px solid var(--rule); }
.dailynote__t { display: block; font-size: var(--t-lg); font-weight: 700; line-height: 1.3; color: var(--ink); text-decoration: none; }
.dailynote__t:hover { text-decoration: underline; }
.dailynote__d { margin: var(--s-2) 0 var(--s-2); line-height: 1.6; }
.dailynote__m { margin: 0 0 var(--s-3); color: var(--text-muted); line-height: 1.6; font-size: var(--t-sm); }
.dailynote__cta { font-weight: 700; }
.dailytop { margin-top: var(--s-7); }
.dailytop ol { display: grid; gap: var(--s-3); margin: var(--s-4) 0 0; padding-left: var(--s-5); }
.dailytop li { display: grid; gap: 2px; }
.dailytop__t { font-weight: 600; }
.dailytop__b { color: var(--text-muted); font-size: var(--t-sm); }
.dailyanoms { margin-top: var(--s-6); color: var(--text-muted); line-height: 1.6; font-size: var(--t-sm); }

@media (max-width: 760px) {
  .factsline, .patterns, .findings { grid-template-columns: minmax(0, 1fr); }
  .anomaly__summary { grid-template-columns: minmax(0, 1fr); }
  .ledger__row { grid-template-columns: 32px minmax(0, 1fr); }
  .ledger__row > :last-child { grid-column: 2; }
  .ai-note { flex-direction: column; }
}
</style>
