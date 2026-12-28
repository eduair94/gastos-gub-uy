<script setup lang="ts">
/**
 * Simulador: jubilación por incapacidad más salario, con la regla de hoy y con la que ya
 * tiene la pensión por invalidez.
 *
 * La cuenta vive en `~/data/investigaciones-incapacidad` y tiene test. Acá sólo se dibuja.
 * El SVG usa coordenadas de 0 a 100 y las etiquetas son HTML: un texto dentro de un SVG
 * escalado queda ilegible a 360px.
 */
import type { InText } from '~/data/investigaciones-incapacidad'
import { IN_JUBILACION_PROMEDIO, reglaActual, reglaGradual } from '~/data/investigaciones-incapacidad'

const props = defineProps<{ text: InText['sim'] }>()

const { locale } = useI18n()

const PASO = 1000
const MAX_JUBILACION = 100000
const MAX_SALARIO = 150000

const jubilacion = ref(Math.round(IN_JUBILACION_PROMEDIO / PASO) * PASO)
const salario = ref(25000)

const gradual = computed(() => reglaGradual(jubilacion.value, salario.value))
const actual = computed(() => reglaActual(jubilacion.value, salario.value))
const money = (v: number) => formatMoney(v, 'UYU')

const filas = computed(() => [
  { key: 'no', label: props.text.noTrabaja, prestacion: jubilacion.value, salario: 0, total: jubilacion.value },
  { key: 'hoy', label: props.text.hoy, prestacion: actual.value - salario.value, salario: salario.value, total: actual.value },
  { key: 'regla', label: props.text.regla, prestacion: gradual.value.prestacion, salario: salario.value, total: gradual.value.total },
])
const maxFila = computed(() => Math.max(...filas.value.map(f => f.total)))
const ancho = (v: number) => `${((v / maxFila.value) * 100).toFixed(2)}%`

const frase = computed(() => {
  if (!salario.value) return props.text.cero
  const dif = actual.value - jubilacion.value
  if (!dif) return props.text.igual
  return (dif < 0 ? props.text.pierde : props.text.gana).replace('{x}', money(Math.abs(dif)))
})

/** Techo de la curva: el mayor total posible con esta jubilación, para que el eje no salte al mover el salario. */
const techo = computed(() => Math.ceil(Math.max(reglaGradual(jubilacion.value, MAX_SALARIO).total, MAX_SALARIO) / 50000) * 50000)
const x = (v: number) => (v / MAX_SALARIO) * 100
const y = (v: number) => 100 - (v / techo.value) * 100
const puntos = Array.from({ length: MAX_SALARIO / 2500 + 1 }, (_, i) => i * 2500)
const curvaRegla = computed(() => puntos.map(w => `${x(w).toFixed(2)},${y(reglaGradual(jubilacion.value, w).total).toFixed(2)}`).join(' '))
/** Hoy el ingreso cae de la jubilación al salario apenas se trabaja: el primer tramo es vertical. */
const curvaHoy = computed(() => `0,${y(jubilacion.value).toFixed(2)} 0,100 100,${y(MAX_SALARIO).toFixed(2)}`)
const marcasY = computed(() => Array.from({ length: techo.value / 50000 + 1 }, (_, i) => i * 50000))
const marca = (v: number) => (v ? `${v / 1000}${locale.value === 'en' ? 'k' : ' mil'}` : '0')
const curvaResumen = computed(() => filas.value.map(f => `${f.label}: ${money(f.total)}`).join('. '))
</script>

<template>
  <div class="sim">
    <div class="sim__controls">
      <div>
        <div class="sim__ctl">
          <span id="sim-jub">{{ text.jubilacion }}</span>
          <b>{{ money(jubilacion) }}</b>
        </div>
        <v-slider
          v-model="jubilacion"
          :min="10000"
          :max="MAX_JUBILACION"
          :step="PASO"
          color="primary"
          hide-details
          aria-labelledby="sim-jub"
        />
      </div>
      <div>
        <div class="sim__ctl">
          <span id="sim-sal">{{ text.salario }}</span>
          <b>{{ money(salario) }}</b>
        </div>
        <v-slider
          v-model="salario"
          :min="0"
          :max="MAX_SALARIO"
          :step="PASO"
          color="primary"
          hide-details
          aria-labelledby="sim-sal"
        />
      </div>
    </div>

    <p
      class="sim__say"
      aria-live="polite"
    >
      {{ frase }}
    </p>

    <dl class="sim__bars">
      <div
        v-for="f in filas"
        :key="f.key"
        class="sim__row"
      >
        <dt>{{ f.label }}</dt>
        <dd>
          <span class="sim__track">
            <i
              v-if="f.prestacion > 0"
              class="is-jub"
              :style="{ width: ancho(f.prestacion) }"
            />
            <i
              v-if="f.salario > 0"
              class="is-sal"
              :style="{ width: ancho(f.salario) }"
            />
          </span>
          <b>{{ money(f.total) }}</b>
        </dd>
      </div>
    </dl>
    <p class="sim__key">
      <span><i class="is-jub" />{{ text.parteJubilacion }}</span>
      <span><i class="is-sal" />{{ text.parteSalario }}</span>
    </p>

    <h3 class="sim__h">
      {{ text.curvaTitulo }}
    </h3>
    <p class="sim__help">
      {{ text.curvaAyuda }}
    </p>
    <div
      class="sim__plot"
      role="img"
      :aria-label="`${text.curvaTitulo}. ${curvaResumen}`"
    >
      <span
        v-for="v in marcasY"
        :key="v"
        class="sim__y"
        :style="{ top: `${y(v)}%` }"
      >{{ marca(v) }}</span>
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <line
          v-for="v in marcasY"
          :key="v"
          class="is-grid"
          x1="0"
          x2="100"
          :y1="y(v)"
          :y2="y(v)"
        />
        <line
          class="is-now"
          :x1="x(salario)"
          :x2="x(salario)"
          y1="0"
          y2="100"
        />
        <polyline
          class="is-hoy"
          :points="curvaHoy"
        />
        <polyline
          class="is-regla"
          :points="curvaRegla"
        />
      </svg>
      <i
        class="sim__pt is-hoy"
        :style="{ left: `${x(salario)}%`, top: `${y(actual)}%` }"
      />
      <i
        class="sim__pt is-regla"
        :style="{ left: `${x(salario)}%`, top: `${y(gradual.total)}%` }"
      />
    </div>
    <div
      class="sim__x"
      aria-hidden="true"
    >
      <span>0</span><span>{{ text.ejeX }}</span><span>{{ marca(MAX_SALARIO) }}</span>
    </div>
    <p class="sim__key">
      <span><i class="is-hoy" />{{ text.hoy }}</span>
      <span><i class="is-regla" />{{ text.regla }}</span>
    </p>
    <p class="sim__help">
      {{ text.supuesto }}
    </p>
  </div>
</template>

<style scoped lang="scss">
.sim {
  min-width: 0;
  padding: var(--s-5);
  background: var(--surface);
  border: 1px solid var(--rule);
  border-radius: var(--r-lg);
}

.sim__controls { display: grid; gap: var(--s-4) var(--s-7); }

.sim__ctl {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--s-1) var(--s-3);
}

.sim b {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
  color: var(--money);
}

.sim__say {
  margin: var(--s-4) 0;
  font-size: var(--t-lg);
  font-weight: 600;
  line-height: 1.3;
}

.sim__bars { display: grid; gap: var(--s-3); margin: 0; }
.sim__row dt { font-size: var(--t-sm); color: var(--text-muted); }

.sim__row dd {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 6.5rem;
  gap: var(--s-3);
  align-items: center;
  margin: 0;
}

.sim__row dd b { text-align: end; }
.sim__track { display: flex; gap: 2px; height: 22px; }
.sim__track i { display: block; border-radius: 0 var(--r-sm) var(--r-sm) 0; }

/* Las dos partes son plata: las dos van en oro. La trama distingue el salario sin otro color. */
.is-jub { background: var(--money-rule); }

.is-sal {
  background: repeating-linear-gradient(135deg, var(--money-rule) 0 2px, var(--money-track) 2px 6px);
  box-shadow: inset 0 0 0 1px var(--money-rule);
}

.sim__key {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s-2) var(--s-4);
  margin: var(--s-3) 0 0;
  font-size: var(--t-sm);
  color: var(--text-muted);
}

.sim__key span { display: inline-flex; align-items: center; gap: var(--s-2); }
.sim__key i { flex: none; width: 14px; height: 14px; border-radius: var(--r-sm); }
.sim__key i.is-hoy, .sim__key i.is-regla { height: 3px; border-radius: 0; }

.sim__h { margin: var(--s-6) 0 0; font-size: var(--t-md); }
.sim__help { margin: var(--s-2) 0 0; font-size: var(--t-sm); color: var(--text-muted); max-width: 74ch; }

.sim__plot { position: relative; height: 240px; margin: var(--s-4) var(--s-2) 0 3.5rem; }
.sim__plot svg { display: block; width: 100%; height: 100%; overflow: visible; }
.sim__plot svg * { fill: none; vector-effect: non-scaling-stroke; }
.is-grid { stroke: var(--rule); stroke-width: 1; }
.is-now { stroke: var(--text-muted); stroke-width: 1; stroke-dasharray: 3 3; }
polyline.is-hoy { stroke: var(--alerta); stroke-width: 2; }
polyline.is-regla { stroke: var(--celeste-deep); stroke-width: 2; }
i.is-hoy { background: var(--alerta); }
i.is-regla { background: var(--celeste-deep); }

.sim__y {
  position: absolute;
  right: calc(100% + var(--s-2));
  font-family: var(--font-mono);
  font-size: var(--t-xs);
  color: var(--text-muted);
  white-space: nowrap;
  transform: translateY(-50%);
}

.sim__pt {
  position: absolute;
  width: 12px;
  height: 12px;
  border: 2px solid var(--surface);
  border-radius: 50%;
  transform: translate(-50%, -50%);
}

.sim__x {
  display: flex;
  justify-content: space-between;
  margin: var(--s-2) var(--s-2) 0 3.5rem;
  font-family: var(--font-mono);
  font-size: var(--t-xs);
  color: var(--text-muted);
}

@media (min-width: 720px) {
  .sim__controls { grid-template-columns: 1fr 1fr; }
  .sim__row { display: grid; grid-template-columns: 15rem minmax(0, 1fr); gap: var(--s-4); align-items: center; }
}
</style>
