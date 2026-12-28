<script setup lang="ts">
/**
 * Jubilación por incapacidad y trabajo.
 *
 * El orden responde a quien llega con la pregunta: primero la respuesta según su prestación,
 * después su propio caso en el simulador, y recién ahí el país, el mundo y la evidencia.
 *
 * TRAMPA: los puntos porcentuales de `IN_EFECTOS` y los porcentajes de `IN_USO` miden cosas
 * distintas. Nunca van en el mismo gráfico.
 */
import {
  IN_ALTAS_EDAD, IN_CUOTA_ESTADO, IN_CUOTA_LEGAL, IN_CUOTA_QUIEBRE, IN_DESCUENTOS, IN_EFECTOS,
  IN_GASTO_2024, IN_MEASURED_ON, IN_PATH, IN_SERIE, IN_USO, IN_VUELTA, inContent, inSources,
} from '~/data/investigaciones-incapacidad'

const { locale, t } = useI18n()
const c = computed(() => inContent(locale.value))

const personLd = usePersonLd()
const orgLd = useOrgLd()
const breadcrumbLd = useBreadcrumbLd([
  { name: 'Investigaciones', path: '/investigaciones' },
  { name: c.value.titulo },
])

useSeo(() => ({
  title: c.value.titulo,
  description: c.value.bajada.slice(0, 155),
  path: IN_PATH,
  type: 'article',
  kicker: c.value.kicker,
  jsonLd: [
    {
      '@context': 'https://schema.org',
      '@type': 'Article',
      'headline': c.value.titulo,
      'description': c.value.bajada.slice(0, 155),
      'author': personLd,
      'publisher': orgLd,
      'dateModified': IN_MEASURED_ON,
    },
    breadcrumbLd,
  ],
}))

const ICONO = { si: 'mdi-check', gradual: 'mdi-check', parcial: 'mdi-minus-circle-outline', no: 'mdi-close' } as const

const ultimo = IN_SERIE[IN_SERIE.length - 1]!
const altasEdad = IN_ALTAS_EDAD.reduce((n, a) => n + a.n, 0)
const menores60 = IN_ALTAS_EDAD.slice(0, 4).reduce((n, a) => n + a.n, 0)
const pct = (v: number) => `${formatDecimal(v)}${locale.value === 'en' ? '%' : ' %'}`

const tiles = computed(() => [
  { key: 'stock', value: formatNumber(ultimo.jubilacion), label: c.value.cifras.tJub, sub: c.value.cifras.tJubSub },
  { key: 'altas', value: formatNumber(ultimo.altas), label: c.value.cifras.tAltas, sub: c.value.cifras.tAltasSub },
  { key: 'edad', value: pct((menores60 / altasEdad) * 100), label: c.value.cifras.tMenos60, sub: c.value.cifras.tMenos60Sub },
  { key: 'gasto', amount: IN_GASTO_2024, label: c.value.cifras.tGasto, sub: c.value.cifras.tGastoSub },
])

const anios = IN_SERIE.map(s => String(s.year))
const seriesCifras = computed(() => {
  const x = c.value.cifras
  const serie = (label: string, values: number[]) => [{ label, values, colorVar: 'celeste-deep', fallback: '#37658f' }]
  return [
    { title: x.stockTitulo, help: x.stockAyuda, series: serie(x.tJub, IN_SERIE.map(s => s.jubilacion)) },
    { title: x.altasTitulo, help: x.altasAyuda, series: serie(x.tAltasSerie, IN_SERIE.map(s => s.altas)) },
  ]
})
/** El canvas no se lee con lector de pantalla: el nombre accesible lleva los valores. */
const conValores = (titulo: string, items: { label: string, value: number }[], valor: (v: number) => string) =>
  `${titulo}. ${items.map(i => `${i.label}: ${valor(i.value)}`).join('. ')}`

const edadBars = computed(() => IN_ALTAS_EDAD.map(a => ({ label: a.key, value: a.n, color: a.menor50 ? 'celeste' : 'neutral' })))

const cuotaSeries = computed(() => [
  { label: c.value.herramientas.cuotaLey, values: IN_CUOTA_ESTADO.map(() => IN_CUOTA_LEGAL), colorVar: 'text-muted', fallback: '#536672', dashed: true },
  { label: c.value.herramientas.cuotaAntes, values: IN_CUOTA_ESTADO.map(([y, v]) => (y < IN_CUOTA_QUIEBRE ? v : null)), colorVar: 'celeste-deep', fallback: '#37658f' },
  { label: c.value.herramientas.cuotaDespues, values: IN_CUOTA_ESTADO.map(([y, v]) => (y >= IN_CUOTA_QUIEBRE ? v : null)), colorVar: 'verde', fallback: '#37705a' },
])

const pais = (key: string) => c.value.mundo.paises[key] ?? key
const descBars = computed(() => IN_DESCUENTOS.map(d => ({ label: pais(d.key), value: d.pct, color: d.uy ? 'celeste' : 'neutral' })))
const vueltaBars = computed(() => IN_VUELTA.map(d => ({ label: pais(d.key), value: d.years, color: 'celeste' })))
const usoBars = computed(() => IN_USO.map(d => ({ label: c.value.evidencia.uso[d.key] ?? d.key, value: d.pct, color: 'celeste' })))

const efectos = computed(() => IN_EFECTOS.map(e => ({
  key: e.key,
  label: c.value.evidencia.efectos[e.key]!.nombre,
  sub: c.value.evidencia.efectos[e.key]!.sub,
  value: e.pp,
  color: 'var(--celeste-deep)',
  ...(e.ee && { lo: e.pp - 1.96 * e.ee, hi: e.pp + 1.96 * e.ee }),
})))

const filasPropuesta = computed(() => (['cambia', 'norma', 'respaldo', 'riesgo'] as const)
  .map((key, i) => ({ key, label: c.value.propuestas.filas[i]! })))
</script>

<template>
  <div class="inv">
    <InvCover
      tone="celeste"
      :kicker="c.kicker"
      :title="c.titulo"
      :dek="c.bajada"
      :fields="[
        { label: t('inv.file.alcance'), value: c.scope },
        { label: t('inv.file.periodo'), value: '1979 – 2026' },
        { value: c.origin },
      ]"
      :chips="c.chips"
    />

    <InvSection
      alt
      :title="c.respuestas.titulo"
      :dek="c.respuestas.dek"
    >
      <ul class="in-rows">
        <li
          v-for="x in c.respuestas.tarjetas"
          :key="x.nombre"
          class="in-row"
          :class="`is-${x.r}`"
        >
          <p class="in-big">
            <v-icon
              :icon="ICONO[x.r]"
              size="28"
              aria-hidden="true"
            />{{ x.chip }}
          </p>
          <div>
            <h3>{{ x.nombre }}</h3>
            <p class="in-soft">
              {{ x.quien }}
            </p>
          </div>
          <div>
            <p>{{ x.texto }}</p>
            <p class="in-law">
              {{ x.norma }}
            </p>
          </div>
        </li>
      </ul>

      <InvFinding
        :kicker="c.respuestas.hallazgoKicker"
        :body="c.respuestas.hallazgo"
      />

      <ChartBlock
        :title="c.respuestas.hiloTitulo"
        :help="c.respuestas.hiloAyuda"
        :level="3"
      >
        <ul class="in-list">
          <li
            v-for="d in c.respuestas.dichos"
            :key="d.id"
          >
            <span
              class="in-ans"
              :class="`is-${d.r}`"
            ><v-icon
              :icon="ICONO[d.r]"
              size="20"
              aria-hidden="true"
            />{{ d.veredicto }}</span>
            <strong>«{{ d.dicho }}»</strong>
            <span class="in-soft">{{ d.porque }}</span>
          </li>
        </ul>
      </ChartBlock>
    </InvSection>

    <InvSection
      id="simulador"
      :title="c.sim.titulo"
      :dek="c.sim.dek"
    >
      <IncapacidadSimulator :text="c.sim" />
    </InvSection>

    <InvSection
      alt
      :title="c.cifras.titulo"
      :dek="c.cifras.dek"
    >
      <InvTiles
        :columns="4"
        :items="tiles"
      />

      <div class="in-grid in-grid--2">
        <ChartBlock
          v-for="g in seriesCifras"
          :key="g.title"
          :title="g.title"
          :help="g.help"
          :level="3"
        >
          <TrendLines
            :labels="anios"
            :series="g.series"
            format="count"
            :height="240"
            :label="g.title"
          />
        </ChartBlock>
      </div>

      <ChartBlock
        :title="c.cifras.edadTitulo"
        :help="c.cifras.edadAyuda"
        :level="3"
      >
        <InvHBars
          :items="edadBars"
          format="count"
          :label="conValores(c.cifras.edadTitulo, edadBars, formatNumber)"
        />
        <template #meta>
          <InvLegend
            :items="[
              { label: c.cifras.edadLeyenda[0], color: 'var(--celeste)' },
              { label: c.cifras.edadLeyenda[1], color: 'var(--grafito)' },
            ]"
          />
        </template>
      </ChartBlock>

      <div class="inv-prose">
        <p>{{ c.cifras.lectura }}</p>
      </div>
    </InvSection>

    <InvSection
      :title="c.herramientas.titulo"
      :dek="c.herramientas.dek"
    >
      <ul class="in-list in-list--tools">
        <li
          v-for="h in c.herramientas.filas"
          :key="h.id"
        >
          <strong>{{ h.nombre }}</strong>
          <span>{{ h.da }}</span>
          <span class="in-soft">{{ h.alcance }}</span>
          <span
            class="in-ans"
            :class="`is-${h.r}`"
          ><v-icon
            :icon="ICONO[h.r]"
            size="20"
            aria-hidden="true"
          />{{ h.sirve }}</span>
        </li>
      </ul>
      <p class="in-fuente">
        {{ c.herramientas.fuente }}
      </p>

      <ChartBlock
        :title="c.herramientas.cuotaTitulo"
        :help="c.herramientas.cuotaAyuda"
        :level="3"
      >
        <TrendLines
          :labels="IN_CUOTA_ESTADO.map(([y]) => String(y))"
          :series="cuotaSeries"
          format="plain"
          :decimals="2"
          unit="%"
          :height="260"
          :label="c.herramientas.cuotaTitulo"
        />
      </ChartBlock>
    </InvSection>

    <InvSection
      alt
      :title="c.mundo.titulo"
      :dek="c.mundo.dek"
    >
      <div class="in-panel in-panel--4">
        <section
          v-for="g in c.mundo.grupos"
          :key="g.titulo"
          :class="`is-${g.r}`"
        >
          <h3 class="in-ans">
            <v-icon
              :icon="ICONO[g.r]"
              size="20"
              aria-hidden="true"
            />{{ g.titulo }}
          </h3>
          <ul class="in-countries">
            <li
              v-for="p in g.paises"
              :key="p.nombre"
              :class="{ 'is-uy': p.uy }"
            >
              <strong>{{ p.nombre }}</strong>
              <span>{{ p.regla }}</span>
            </li>
          </ul>
        </section>
      </div>

      <div class="in-grid in-grid--2">
        <ChartBlock
          :title="c.mundo.descTitulo"
          :help="c.mundo.descAyuda"
          :level="3"
        >
          <InvHBars
            :items="descBars"
            format="percent"
            :label="conValores(c.mundo.descTitulo, descBars, pct)"
          />
        </ChartBlock>
        <ChartBlock
          :title="c.mundo.vueltaTitulo"
          :help="c.mundo.vueltaAyuda"
          :level="3"
        >
          <InvHBars
            :items="vueltaBars"
            format="count"
            :label="conValores(c.mundo.vueltaTitulo, vueltaBars, formatNumber)"
          />
        </ChartBlock>
      </div>

      <InvFinding
        :kicker="c.mundo.colombiaKicker"
        :body="c.mundo.colombia"
      />
    </InvSection>

    <InvSection
      :title="c.evidencia.titulo"
      :dek="c.evidencia.dek"
    >
      <ChartBlock
        :title="c.evidencia.chartTitulo"
        :help="c.evidencia.chartAyuda"
        :level="3"
        :scroll="false"
      >
        <InvEffectDots
          :items="efectos"
          :min="-5"
          :max="15"
          :label="c.evidencia.chartTitulo"
        />
        <template #meta>
          <InvLegend
            :items="[{ label: c.evidencia.leyendaIntervalo, color: 'var(--celeste-deep)', shape: 'line' }]"
          />
        </template>
      </ChartBlock>

      <div class="in-panel in-panel--2">
        <section
          v-for="lado in [
            { r: 'si' as const, titulo: c.evidencia.funcionoTitulo, casos: c.evidencia.funciono },
            { r: 'no' as const, titulo: c.evidencia.falloTitulo, casos: c.evidencia.fallo },
          ]"
          :key="lado.r"
          :class="`is-${lado.r}`"
        >
          <h3 class="in-ans">
            <v-icon
              :icon="ICONO[lado.r]"
              size="20"
              aria-hidden="true"
            />{{ lado.titulo }}
          </h3>
          <ul class="in-countries">
            <li
              v-for="x in lado.casos"
              :key="x.lugar"
            >
              <strong>{{ x.lugar }}</strong>
              <span>{{ x.texto }}</span>
            </li>
          </ul>
        </section>
      </div>

      <ChartBlock
        :title="c.evidencia.usoTitulo"
        :help="c.evidencia.usoAyuda"
        :level="3"
      >
        <InvHBars
          :items="usoBars"
          format="percent"
          :label="conValores(c.evidencia.usoTitulo, usoBars, pct)"
        />
      </ChartBlock>

      <InvFinding
        :kicker="c.evidencia.lecturaKicker"
        :body="c.evidencia.lectura"
      />
    </InvSection>

    <InvSection
      alt
      :title="c.propuestas.titulo"
      :dek="c.propuestas.dek"
    >
      <ol class="in-props">
        <li
          v-for="(p, i) in c.propuestas.items"
          :key="p.titulo"
          class="in-prop"
        >
          <span
            class="in-num"
            aria-hidden="true"
          >{{ i + 1 }}</span>
          <div class="in-prop__head">
            <h3>{{ p.titulo }}</h3>
            <span
              class="inv-badge"
              :class="p.ley ? 'inv-badge--nd' : 'inv-badge--ok'"
            >{{ p.ley ? c.propuestas.conLey : c.propuestas.sinLey }}</span>
          </div>
          <dl>
            <div
              v-for="f in filasPropuesta"
              :key="f.key"
            >
              <dt>{{ f.label }}</dt>
              <dd>{{ p[f.key] }}</dd>
            </div>
          </dl>
        </li>
      </ol>
    </InvSection>

    <InvSection
      :title="c.linea.titulo"
      :dek="c.linea.dek"
    >
      <v-timeline
        side="end"
        align="start"
        density="compact"
        dot-color="primary"
        size="x-small"
        truncate-line="both"
      >
        <v-timeline-item
          v-for="h in c.linea.hitos"
          :key="h.cuando"
        >
          <div class="in-hito">
            <p class="in-law">
              {{ h.cuando }}
            </p>
            <h3>{{ h.titulo }}</h3>
            <p class="in-soft">
              {{ h.texto }}
            </p>
          </div>
        </v-timeline-item>
      </v-timeline>
    </InvSection>

    <InvSection
      alt
      :title="c.hoy.titulo"
      :dek="c.hoy.dek"
    >
      <ol class="in-steps">
        <li
          v-for="(p, i) in c.hoy.pasos"
          :key="p.t"
        >
          <span
            class="in-num"
            aria-hidden="true"
          >{{ i + 1 }}</span>
          <div>
            <h3>{{ p.t }}</h3>
            <p class="in-soft">
              {{ p.d }}
            </p>
          </div>
        </li>
      </ol>
    </InvSection>

    <InvSection
      :title="c.huecos.titulo"
      :dek="c.huecos.dek"
    >
      <ul class="in-gaps">
        <li
          v-for="x in c.huecos.items"
          :key="x"
        >
          <v-icon
            icon="mdi-help-circle-outline"
            size="20"
            aria-hidden="true"
          />
          <span>{{ x }}</span>
        </li>
      </ul>
    </InvSection>

    <InvSection alt>
      <LeakTip
        :subject="c.titulo"
        :path="IN_PATH"
        :facts="c.leak"
      />
    </InvSection>

    <InvSection :title="c.fuentesTitulo">
      <details
        v-for="g in inSources(locale)"
        :key="g.title"
        class="in-src"
      >
        <summary>{{ g.title }} ({{ g.items.length }})</summary>
        <InvSources :items="g.items" />
      </details>
    </InvSection>
  </div>
</template>

<style scoped lang="scss">
.in-grid, .in-rows, .in-list, .in-props, .in-steps, .in-gaps, .in-countries { margin: 0; padding: 0; list-style: none; }

.in-grid { display: grid; gap: var(--s-6); }
.in-grid, .in-panel { margin-top: var(--s-6); }
.inv-head + .in-panel { margin-top: 0; }
.in-panel + * { margin-top: var(--s-6); }
.in-grid > *, .in-panel > * { min-width: 0; }

h3 { margin: 0; font-size: var(--t-md); line-height: 1.3; text-wrap: balance; }
.in-soft { margin: 0; color: var(--text-muted); }

.in-law {
  margin: 0;
  font-family: var(--font-mono);
  font-size: var(--t-sm);
  color: var(--text-muted);
}

/* El color repite lo que ya dicen el ícono y la palabra. */
.is-si { --in-tone: var(--verde); }
.is-gradual { --in-tone: var(--celeste-deep); }
.is-parcial { --in-tone: var(--text-muted); }
.is-no { --in-tone: var(--alerta); }

.in-ans {
  display: inline-flex;
  align-items: flex-start;
  gap: var(--s-2);
  font-weight: 600;
  line-height: 1.35;
}

.in-ans .v-icon, .in-big .v-icon { flex: none; color: var(--in-tone); }

/* Una pregunta, cuatro respuestas: la respuesta es lo que se lee de lejos. */
.in-row {
  display: grid;
  gap: var(--s-2);
  padding-block: var(--s-5);
  border-top: 1px solid var(--rule);
}

.in-row p { margin: 0; line-height: 1.5; }

.in-row .in-big {
  display: flex;
  align-items: flex-start;
  gap: var(--s-2);
  font-family: var(--font-display);
  font-size: var(--t-xl);
  font-weight: 700;
  line-height: 1.15;
  text-wrap: balance;
}

.in-row .in-law { margin-top: var(--s-1); }

/* Filas de lectura rápida. En el teléfono cada fila es un bloque corto, sin rótulos repetidos. */
.in-list > li {
  display: grid;
  gap: var(--s-1);
  padding-block: var(--s-4);
  line-height: 1.45;
}

.in-list > li + li { border-top: 1px solid var(--rule); }

/* Va después de la lista: el margen de arriba lo pone la última fila. */
.in-fuente { margin: 0 0 var(--s-6); max-width: var(--inv-measure); font-size: var(--t-sm); color: var(--text-muted); }

.in-src { border-top: 1px solid var(--rule); }
.in-src + .in-src { margin-top: 0; }
.in-src summary { display: list-item; padding-block: var(--s-4); font-weight: 600; cursor: pointer; }
.in-src[open] { padding-bottom: var(--s-5); }

/* Un solo panel con divisiones: las columnas se comparan entre sí. */
.in-panel {
  display: grid;
  border: 1px solid var(--rule);
  background: var(--surface);
  border-radius: var(--r-lg);
  overflow: hidden;
}

.in-panel > section { padding: var(--s-5); }
.in-panel > section + section { border-top: 1px solid var(--rule); }

.in-countries { display: grid; gap: var(--s-4); margin-top: var(--s-4); }
.in-countries li { display: grid; gap: 2px; line-height: 1.45; }
.in-countries span { color: var(--text-muted); }

.in-countries .is-uy {
  margin-inline: calc(-1 * var(--s-3));
  padding: var(--s-3);
  background: var(--celeste-wash);
  border-radius: var(--r-md);
}

.in-countries .is-uy span { color: var(--text); }

.in-num {
  font-family: var(--font-display);
  font-size: var(--t-2xl);
  font-weight: 700;
  line-height: 1;
  color: var(--celeste-deep);
}

.in-prop {
  display: grid;
  grid-template-columns: 2.5rem minmax(0, 1fr);
  gap: var(--s-3) var(--s-4);
  padding-block: var(--s-6);
  border-top: 1px solid var(--rule);
}

.in-prop__head { display: grid; gap: var(--s-2); place-items: start; align-content: start; }
.in-prop__head h3 { font-size: var(--t-lg); }
.in-prop dl { display: grid; grid-column: 1 / -1; gap: var(--s-3) var(--s-6); margin: 0; }
.in-prop dt { font-size: var(--t-sm); font-weight: 600; color: var(--text-muted); }
.in-prop dd { margin: 0; line-height: 1.5; }

.in-hito { display: grid; gap: var(--s-1) var(--s-6); }
.in-hito p { margin: 0; line-height: 1.5; }

.in-steps { display: grid; gap: var(--s-5) var(--s-6); }
.in-steps li { display: grid; grid-template-columns: 2.5rem minmax(0, 1fr); gap: var(--s-4); }
.in-steps .in-soft { margin-top: var(--s-1); line-height: 1.5; }

.in-gaps { display: grid; gap: var(--s-4) var(--s-6); }
.in-gaps li { display: flex; gap: var(--s-3); line-height: 1.5; }
.in-gaps .v-icon { flex: none; margin-top: 2px; color: var(--celeste-deep); }

@media (min-width: 720px) {
  .in-grid--2, .in-panel--2, .in-panel--4, .in-steps, .in-gaps { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .in-panel--2 > section + section { border-top: 0; border-inline-start: 1px solid var(--rule); }
  .in-panel--4 > section:nth-child(2) { border-top: 0; }
  .in-panel--4 > section:nth-child(even) { border-inline-start: 1px solid var(--rule); }
  .in-prop dl { grid-template-columns: repeat(2, minmax(0, 1fr)); grid-column: 2; }
}

@media (min-width: 960px) {
  .in-list > li { grid-template-columns: 8rem minmax(0, 1fr) minmax(0, 1.3fr); gap: var(--s-5); }
  .in-list--tools > li { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .in-hito { grid-template-columns: 9rem 19rem minmax(0, 1fr); align-items: baseline; }
  .in-row { grid-template-columns: 16rem minmax(0, 1fr) minmax(0, 1.2fr); gap: var(--s-6); }
}

@media (min-width: 1200px) {
  .in-panel--4 { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .in-panel--4 .in-ans { min-height: 2.7em; }
  .in-panel--4 > section + section { border-top: 0; border-inline-start: 1px solid var(--rule); }
  .in-prop { grid-template-columns: 2.5rem 18rem minmax(0, 1fr); }
  .in-prop dl { grid-column: 3; }
}
</style>
