<script setup lang="ts">
/**
 * Efectos medidos por varios estudios sobre un mismo eje: un punto por estudio y, si se
 * conoce, su intervalo de confianza.
 *
 * Es HTML y no canvas: cada valor está escrito al lado de su punto, se lee sin JavaScript
 * y no necesita tooltip. Un estudio sin `lo`/`hi` no dibuja intervalo, porque inventarlo
 * sería publicar una precisión que nadie midió.
 */
const props = withDefaults(defineProps<{
  items: { key: string, label: string, sub?: string, value: number, lo?: number, hi?: number, color: string }[]
  min?: number
  max: number
  step?: number
  /** Nombre accesible de la lista. */
  label: string
}>(), { min: 0, step: 5 })

const { t } = useI18n()

const pos = (v: number) => `${(((v - props.min) / (props.max - props.min)) * 100).toFixed(2)}%`
const ticks = computed(() => {
  const out: number[] = []
  for (let v = Math.ceil(props.min / props.step) * props.step; v <= props.max; v += props.step) out.push(v)
  return out
})
const signed = (v: number) => `${v > 0 ? '+' : ''}${formatDecimal(v)}`
</script>

<template>
  <div class="efx">
    <ul
      class="efx__list"
      :aria-label="label"
    >
      <li
        v-for="it in items"
        :key="it.key"
        class="efx__row"
      >
        <div class="efx__name">
          <strong>{{ it.label }}</strong>
          <span v-if="it.sub">{{ it.sub }}</span>
        </div>
        <div
          class="efx__plot"
          aria-hidden="true"
        >
          <i
            v-for="v in ticks"
            :key="v"
            class="efx__grid"
            :class="{ 'is-zero': v === 0 }"
            :style="{ left: pos(v) }"
          />
          <i
            v-if="it.lo !== undefined && it.hi !== undefined"
            class="efx__ci"
            :style="{ left: pos(it.lo), width: `calc(${pos(it.hi)} - ${pos(it.lo)})`, background: it.color }"
          />
          <i
            class="efx__dot"
            :style="{ left: pos(it.value), background: it.color }"
          />
        </div>
        <div class="efx__val">
          <b>{{ signed(it.value) }}</b>
          <span v-if="it.lo !== undefined && it.hi !== undefined">{{ t('inv.interval', { lo: formatDecimal(it.lo), hi: formatDecimal(it.hi) }) }}</span>
        </div>
      </li>
    </ul>
    <div
      class="efx__row efx__axis"
      aria-hidden="true"
    >
      <span />
      <div class="efx__plot">
        <span
          v-for="v in ticks"
          :key="v"
          :style="{ left: pos(v) }"
        >{{ v }}</span>
      </div>
      <span />
    </div>
  </div>
</template>

<style scoped lang="scss">
.efx { min-width: 0; }
.efx__list { list-style: none; margin: 0; padding: 0; }

.efx__row {
  display: grid;
  grid-template-columns: minmax(0, 15rem) minmax(0, 1fr) 7.5rem;
  gap: var(--s-4);
  align-items: center;
  padding-inline: var(--s-3);
}

.efx__name { display: grid; padding-block: var(--s-3); line-height: 1.35; }
.efx__name span { font-size: var(--t-sm); color: var(--text-muted); }

.efx__plot { position: relative; align-self: stretch; min-height: 2.5rem; }
.efx__plot i { position: absolute; }
.efx__grid { top: 0; bottom: 0; width: 1px; background: var(--rule); }
.efx__grid.is-zero { background: var(--text-muted); }
.efx__ci { top: calc(50% - 1px); height: 2px; border-radius: 1px; }

.efx__dot {
  top: 50%;
  width: 14px;
  height: 14px;
  border: 2px solid var(--surface);
  border-radius: 50%;
  transform: translate(-50%, -50%);
}

.efx__val { display: grid; font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
.efx__val span { font-size: var(--t-xs); color: var(--text-muted); }

.efx__axis .efx__plot { min-height: 1.5rem; }

.efx__axis .efx__plot span {
  position: absolute;
  font-family: var(--font-mono);
  font-size: var(--t-xs);
  color: var(--text-muted);
  transform: translateX(-50%);
}

/* En el teléfono el nombre y el valor van arriba, y el eje toma todo el ancho. */
@media (max-width: 720px) {
  .efx__row { grid-template-columns: minmax(0, 1fr) auto; gap: 0 var(--s-3); }
  .efx__name { padding-bottom: 0; }
  .efx__val { text-align: end; }
  .efx__plot { grid-column: 1 / -1; order: 3; min-height: 2rem; }
  .efx__axis > span { display: none; }
}
</style>
