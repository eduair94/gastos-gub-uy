<script setup lang="ts">
/**
 * Investigación propia: en qué rubros ofertan pocas empresas y además entra gente nueva.
 *
 * Página estática. Datos y prosa viven en ~/data/investigaciones-nichos, con la fecha de medición
 * y la forma de repetirla.
 */
import { invContent } from '~/data/investigaciones'
import {
  ALIMENTOS,
  CHANCES,
  NICHOS_CHICOS,
  NICHOS_FALSOS,
  NICHOS_FIRMES,
  NICHOS_PARCIALES,
  ORGANISMOS,
  PRECIO,
  UNIVERSO,
  nichosContent,
} from '~/data/investigaciones-nichos'

const PATH = '/investigaciones/nichos-para-venderle-al-estado'

const { locale, t } = useI18n()
const localePath = useLocalePath()
const c = computed(() => invContent(locale.value))
const cx = computed(() => nichosContent(locale.value))
const lang = computed(() => locale.value === 'en' ? 'en' as const : 'es' as const)

const personLd = usePersonLd()
const orgLd = useOrgLd()
const breadcrumbLd = useBreadcrumbLd([
  { name: 'Investigaciones', path: '/investigaciones' },
  { name: cx.value.title },
])

useSeo(() => ({
  title: t('seo.invTitle.nichos-para-venderle-al-estado'),
  description: cx.value.dek.slice(0, 155),
  path: PATH,
  type: 'article',
  kicker: 'Investigación',
  jsonLd: [
    {
      '@context': 'https://schema.org',
      '@type': 'Article',
      'headline': cx.value.title,
      'description': cx.value.dek.slice(0, 155),
      'author': personLd,
      'publisher': orgLd,
    },
    breadcrumbLd,
  ],
}))

const pct = (n: number, digits = 0) => `${formatDecimal(n, digits)}${lang.value === 'en' ? '%' : ' %'}`

/** Un valor, o el rango cuando la fila junta rubros distintos. */
const rango = ([a, b]: [number, number], fmt: (n: number) => string) =>
  a === b ? fmt(a) : cx.value.rango.replace('{a}', fmt(a)).replace('{b}', fmt(b))

const heroTiles = computed(() => [
  { value: pct(100 * UNIVERSO.unSoloOferente, 1), label: cx.value.tiles.uno, sub: cx.value.tiles.unoSub },
  { value: pct(100 * UNIVERSO.unoODos, 1), label: cx.value.tiles.dos, sub: cx.value.tiles.dosSub },
])

const precioBars = computed(() => PRECIO.map(p => ({ label: cx.value.precioRows[p.key], value: p.pct, color: 'celeste' })))
const precioColumns = computed(() => [
  { key: 'row', label: cx.value.precioColRow, primary: true },
  { key: 'pct', label: cx.value.precioColPct, align: 'end' as const, mono: true },
  { key: 'ci', label: cx.value.precioColCi, align: 'end' as const, mono: true },
])

const nichoColumns = computed(() => [
  { key: 'rubro', label: cx.value.colRubro, primary: true, minWidth: '260px' },
  { key: 'pocos', label: cx.value.colPocos, align: 'end' as const, minWidth: '215px' },
  { key: 'nuevos', label: cx.value.colNuevos, align: 'end' as const, mono: true },
  { key: 'llamados', label: cx.value.colLlamados, align: 'end' as const, mono: true },
  { key: 'uyu', label: cx.value.colMonto, align: 'end' as const },
  { key: 'mediano', label: cx.value.colMediano, align: 'end' as const },
])
/** La muestra chica no lleva plazo ni llamados sin adjudicar: con tan pocos casos no dicen nada. */
const nichoColumnsFull = computed(() => [
  ...nichoColumns.value,
  { key: 'dias', label: cx.value.colDias, align: 'end' as const, mono: true },
  { key: 'sinAdjudicar', label: cx.value.colSinAdj, align: 'end' as const, mono: true },
])

const nichoTables = computed(() => [
  { key: 'firmes', title: undefined, rows: NICHOS_FIRMES, columns: nichoColumnsFull.value },
  { key: 'parciales', title: cx.value.parcialTitle, rows: NICHOS_PARCIALES, columns: nichoColumnsFull.value },
  { key: 'chicos', title: cx.value.chicosTitle, rows: NICHOS_CHICOS, columns: nichoColumns.value },
])

const falsosColumns = computed(() => [
  { key: 'rubro', label: cx.value.colRubro, primary: true, minWidth: '260px' },
  { key: 'pocos', label: cx.value.colPocos, align: 'end' as const, mono: true },
  { key: 'nuevos', label: cx.value.colNuevos, align: 'end' as const, mono: true },
  { key: 'n', label: cx.value.colMedidos, align: 'end' as const, mono: true },
])

const foodTiles = computed(() => [
  { amount: ALIMENTOS.carne, label: cx.value.carneLabel, sub: cx.value.alimentosSub },
  { amount: ALIMENTOS.frutas, label: cx.value.frutasLabel, sub: cx.value.alimentosSub },
])

const orgColumns = computed(() => [
  { key: 'name', label: cx.value.colOrg, primary: true, minWidth: '220px' },
  { key: 'pocos', label: cx.value.colPocos, align: 'end' as const, mono: true },
  { key: 'esperado', label: cx.value.colEsperado, align: 'end' as const, mono: true },
  { key: 'n', label: cx.value.colMedidos, align: 'end' as const, mono: true },
])

const chanceColumns = computed(() => [
  { key: 'row', label: cx.value.colAntig, primary: true },
  { key: 'todas', label: cx.value.colTodas, align: 'end' as const, mono: true },
  { key: 'contraUna', label: cx.value.colContraUna, align: 'end' as const, mono: true },
])

const methodTiles = computed(() => [
  { value: pct(52), label: cx.value.metodoTiles.sinCodigo },
  { value: pct(57), label: cx.value.metodoTiles.publicado },
])

const sourceGroups = computed(() => [
  {
    title: cx.value.srcOficial,
    items: [
      { label: cx.value.srcDatos, url: 'https://catalogodatos.gub.uy' },
      { label: cx.value.srcFichas, url: 'https://www.comprasestatales.gub.uy/consultas/' },
    ],
  },
  {
    title: cx.value.srcSitio,
    items: [
      { label: cx.value.srcCatalogo, to: localePath('/analytics/competencia') },
      { label: cx.value.srcCompetencia, to: localePath('/investigaciones/competencia-aparente') },
    ],
  },
])
</script>

<template>
  <div class="inv">
    <InvCover
      :fields="[
        { label: t('inv.file.alcance'), value: cx.fileScope },
        { label: t('inv.file.organismos'), value: cx.fileOrg },
        { label: t('inv.file.periodo'), value: cx.filePeriod },
        { value: c.common.source },
      ]"
      :kicker="cx.kicker"
      :title="cx.title"
      :dek="cx.dek"
      :chips="cx.chips"
    />

    <!-- Precio según la cantidad de oferentes -->
    <InvSection
      alt
      :title="cx.precioTitle"
      :dek="cx.precioDek"
    >
      <ChartBlock
        framed
        :level="3"
        :title="cx.precioChart"
        :meta="cx.precioMeta"
      >
        <InvHBars
          :items="precioBars"
          format="percent"
          :label="cx.precioChart"
        />
      </ChartBlock>

      <InvSplit>
        <InvLedger
          :columns="precioColumns"
          :rows="PRECIO"
          row-key="key"
          :min-width="420"
        >
          <template #cell:row="{ row }">
            {{ cx.precioRows[row.key as keyof typeof cx.precioRows] }}
          </template>
          <template #cell:pct="{ row }">
            +{{ pct(row.pct, 1) }}
          </template>
          <template #cell:ci="{ row }">
            {{ rango([row.lo, row.hi], n => pct(n, 1)) }}
          </template>
        </InvLedger>
        <div class="inv-prose nv-after">
          <p
            v-for="p in cx.precioNote"
            :key="p"
          >
            {{ p }}
          </p>
        </div>
        <template #aside>
          <InvTiles
            :columns="2"
            :items="heroTiles"
          />
        </template>
      </InvSplit>
    </InvSection>

    <!-- Los rubros -->
    <InvSection
      :title="cx.firmesTitle"
      :dek="cx.firmesDek"
    >
      <template
        v-for="tabla in nichoTables"
        :key="tabla.key"
      >
        <h3
          v-if="tabla.title"
          class="inv-subhead"
        >
          {{ tabla.title }}
        </h3>
        <InvLedger
          :columns="tabla.columns"
          :rows="tabla.rows"
          :row-key="(row) => row.name.es"
          :min-width="tabla.key === 'chicos' ? 860 : 1040"
        >
          <template #cell:rubro="{ row }">
            {{ row.name[lang] }}
            <span class="nv-sub">{{ row.detail[lang] }}</span>
            <NuxtLink
              v-if="row.ejemplo"
              class="nv-link nv-ej"
              :to="localePath(`/contracts/adjudicacion-${row.ejemplo}`)"
            >
              {{ cx.ejemplo }} →
            </NuxtLink>
          </template>
          <template #cell:pocos="{ row }">
            <span class="u-mono">{{ pct(row.pocos) }}</span>
            <span class="nv-sub">{{ cx.ciWord.replace('{lo}', row.lo).replace('{hi}', row.hi).replace('{n}', row.n) }}</span>
          </template>
          <template #cell:nuevos="{ row }">
            {{ rango(row.nuevos, n => pct(n)) }}
          </template>
          <template #cell:uyu="{ row }">
            <MoneyAmount
              :amount="row.uyu"
              size="sm"
              compact
            />
          </template>
          <template #cell:mediano="{ row }">
            <MoneyAmount
              :amount="row.mediano[0]"
              size="sm"
              compact
            />
            <template v-if="row.mediano[1] !== row.mediano[0]">
              {{ cx.hasta }}
              <MoneyAmount
                :amount="row.mediano[1]"
                size="sm"
                compact
              />
            </template>
          </template>
          <template #cell:dias="{ row }">
            {{ rango(row.dias, formatNumber) }}
          </template>
          <template #cell:sinAdjudicar="{ row }">
            {{ rango(row.sinAdjudicar, n => pct(n)) }}
          </template>
        </InvLedger>
      </template>

      <p class="inv-note">
        {{ cx.tablaNote }}
      </p>
    </InvSection>

    <!-- Los que parecen nicho -->
    <InvSection
      alt
      :title="cx.falsosTitle"
      :dek="cx.falsosDek"
    >
      <InvLedger
        :columns="falsosColumns"
        :rows="NICHOS_FALSOS"
        :row-key="(row) => row.name.es"
      >
        <template #cell:rubro="{ row }">
          {{ row.name[lang] }}
          <span class="nv-sub">{{ row.detail[lang] }}</span>
        </template>
        <template #cell:pocos="{ row }">
          {{ pct(row.pocos) }}
        </template>
        <template #cell:nuevos="{ row }">
          {{ pct(row.nuevos) }}
        </template>
      </InvLedger>
      <p class="inv-note">
        {{ cx.falsosNote }}
      </p>
    </InvSection>

    <!-- Sobreprecio -->
    <InvSection :title="cx.sobreTitle">
      <InvSplit sticky>
        <div class="inv-prose">
          <template
            v-for="s in cx.sobre"
            :key="s.h"
          >
            <h3 class="nv-h3">
              {{ s.h }}
            </h3>
            <p>{{ s.p }}</p>
          </template>
        </div>
        <template #aside>
          <InvTiles
            :columns="2"
            :items="foodTiles"
          />
        </template>
      </InvSplit>
    </InvSection>

    <!-- Organismos -->
    <InvSection
      alt
      :title="cx.orgTitle"
      :dek="cx.orgDek"
    >
      <InvLedger
        :columns="orgColumns"
        :rows="ORGANISMOS"
        row-key="id"
      >
        <template #cell:name="{ row }">
          <NuxtLink
            class="nv-link"
            :to="localePath(`/buyers/${row.id}`)"
          >
            {{ row.name }}
          </NuxtLink>
        </template>
        <template #cell:pocos="{ row }">
          {{ pct(row.pocos) }}
        </template>
        <template #cell:esperado="{ row }">
          {{ pct(row.esperado) }}
        </template>
        <template #cell:n="{ row }">
          {{ formatNumber(row.n) }}
        </template>
      </InvLedger>
      <p class="inv-note">
        {{ cx.orgNote }}
      </p>
    </InvSection>

    <!-- Chance de una empresa nueva -->
    <InvSection
      :title="cx.chanceTitle"
      :dek="cx.chanceDek"
    >
      <InvLedger
        :columns="chanceColumns"
        :rows="CHANCES"
        row-key="key"
        :min-width="480"
      >
        <template #cell:row="{ row }">
          {{ cx.chanceRows[row.key as keyof typeof cx.chanceRows] }}
        </template>
        <template #cell:todas="{ row }">
          {{ pct(row.todas) }}
        </template>
        <template #cell:contraUna="{ row }">
          {{ pct(row.contraUna) }}
        </template>
      </InvLedger>
      <p class="inv-note">
        {{ cx.chanceNote }}
      </p>
      <InvFinding
        :kicker="cx.chanceKicker"
        :body="cx.chanceFinding"
      />
    </InvSection>

    <!-- Cómo usarlo -->
    <InvSection
      alt
      :title="cx.usoTitle"
    >
      <ol class="nv-uso">
        <li
          v-for="u in cx.uso"
          :key="u.h"
        >
          <h3 class="nv-h3">
            {{ u.h }}
          </h3>
          <p>{{ u.p }}</p>
        </li>
      </ol>
      <InvActions>
        <v-btn
          :to="localePath('/llamados')"
          color="primary"
          variant="flat"
          class="text-none"
        >
          {{ cx.usoLlamados }}
        </v-btn>
        <v-btn
          :to="localePath('/products')"
          variant="outlined"
          class="text-none"
        >
          {{ cx.usoProductos }}
        </v-btn>
        <v-btn
          :to="localePath('/analytics/competencia')"
          variant="outlined"
          class="text-none"
        >
          {{ cx.usoCompetencia }}
        </v-btn>
        <v-btn
          :to="localePath('/comparativa')"
          variant="outlined"
          class="text-none"
        >
          {{ cx.usoServicios }}
        </v-btn>
      </InvActions>
    </InvSection>

    <!-- Método -->
    <InvSection :title="cx.metodoTitle">
      <InvSplit sticky>
        <ul class="inv-prose nv-metodo">
          <li
            v-for="m in cx.metodo"
            :key="m"
          >
            {{ m }}
          </li>
        </ul>
        <template #aside>
          <InvTiles
            :columns="2"
            :items="methodTiles"
          />
        </template>
      </InvSplit>
    </InvSection>

    <!-- Uruguay Leaks -->
    <InvSection alt>
      <LeakTip
        :subject="cx.title"
        :path="PATH"
        :facts="cx.leakFacts"
      />
    </InvSection>

    <InvSection :title="cx.srcTitle">
      <InvSources :groups="sourceGroups" />
    </InvSection>

    <InvSection alt>
      <InvDisclaimer
        :title="c.common.disclaimerTitle"
        :paragraphs="c.common.disclaimer"
      />
    </InvSection>
  </div>
</template>

<style scoped lang="scss">
/* Contexto de la celda: qué incluye el rubro, o el intervalo de la cifra. */
.nv-sub {
  display: block;
  margin-top: var(--s-1);
  font-size: 0.78rem;
  font-weight: 400;
  color: var(--text-muted);
}

.nv-link {
  display: inline-flex;
  align-items: center;
  min-height: 24px;
}

.nv-ej {
  font-size: 0.82rem;
  font-weight: 500;
}

.nv-h3 {
  margin: 0 0 var(--s-2);
  font-size: 1.08rem;
  line-height: 1.3;
}

.inv-prose p + .nv-h3 { margin-top: var(--s-6); }

.nv-after { margin-top: var(--s-5); }

/* Cuatro pasos en dos columnas: el orden importa, por eso es una lista numerada. */
.nv-uso {
  display: grid;
  gap: var(--s-6) var(--s-8);
  margin: 0 0 var(--s-6);
  padding-left: var(--s-6);

  li::marker {
    font-family: var(--font-mono);
    color: var(--text-muted);
  }

  p {
    margin: 0;
    max-width: 65ch;
  }
}

@media (min-width: 960px) {
  .nv-uso { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}

.nv-metodo {
  display: grid;
  gap: var(--s-3);
  margin: 0;
  padding-left: var(--s-5);
}
</style>
