<script setup lang="ts">
/**
 * El único colapsable del sitio: un `v-expansion-panels` de Vuetify con el estilo de la casa.
 *
 * Nunca escribas `<details>` ni `<v-expansion-panel>` en una página: `check:layout` lo rechaza.
 * Cada panel se abre solo. Para una lista, repetí el componente con `v-for`.
 *
 * El contenido cerrado está en el HTML del servidor. `lazy` lo saca de ahí hasta la primera apertura.
 *
 * El sangrado lateral sale de `--collapse-inset`, que vale 0. Un panel pegado a un borde le da un valor.
 */
withDefaults(defineProps<{
  title?: string | undefined
  /** `sm` es el detalle secundario dentro de un registro. */
  size?: 'md' | 'sm' | undefined
  /** Sin la línea de arriba, para un panel que ya tiene marco. */
  plain?: boolean | undefined
  lazy?: boolean | undefined
}>(), { title: undefined, size: 'md', plain: false, lazy: false })

const open = defineModel<boolean>('open', { default: false })
</script>

<template>
  <v-expansion-panels
    :model-value="open ? 'panel' : undefined"
    class="collapse"
    :class="[`collapse--${size}`, { 'collapse--ruled': !plain }]"
    flat
    static
    tile
    :hover="false"
    :eager="!lazy"
    @update:model-value="open = $event === 'panel'"
  >
    <v-expansion-panel
      class="collapse__panel"
      value="panel"
    >
      <v-expansion-panel-title class="collapse__head">
        <span class="collapse__title"><slot name="title">{{ title }}</slot></span>
        <template #actions="{ expanded }">
          <v-icon
            class="collapse__caret"
            :class="{ 'collapse__caret--open': expanded }"
            icon="mdi-chevron-down"
            size="20"
          />
        </template>
      </v-expansion-panel-title>
      <v-expansion-panel-text class="collapse__text">
        <div class="collapse__body">
          <slot />
        </div>
      </v-expansion-panel-text>
    </v-expansion-panel>
  </v-expansion-panels>
</template>

<style scoped>
/* Vuetify vive en `@layer`: una clase sola alcanza para ganarle. */
.collapse { z-index: auto; }
.collapse--ruled { border-top: 1px solid var(--rule); }
/* Dos paneles seguidos son una lista: el margen entre hermanos de la página abre un hueco. */
.collapse + .collapse { margin-top: 0; }
.collapse__panel { min-width: 0; background: transparent; color: inherit; }

.collapse__head {
  gap: var(--s-3);
  min-height: 48px;
  padding: var(--s-3) var(--collapse-inset, 0);
  color: var(--text);
  font-size: var(--t-base);
  font-weight: 600;
  line-height: 1.4;
}

.collapse--sm .collapse__head {
  min-height: 44px;
  padding-block: var(--s-2);
  color: var(--text-muted);
  font-size: var(--t-sm);
}

.collapse__head:hover,
.collapse--sm .collapse__head:hover { color: var(--celeste-deep); }

/* El foco lo dibuja la regla global. El borde de Vuetify quedaba doble. */
.collapse__head::after { display: none; }

.collapse__title { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; }

/* El dibujo de la flecha no llega al borde del ícono: el margen lo alinea con la línea de arriba. */
.collapse__caret { margin-inline-end: -5px; color: var(--text-muted); transition: transform var(--dur) var(--ease); }
.collapse__caret--open { transform: rotate(180deg); }

/* `min-width: 0` deja que una tabla ancha se desplace adentro y no ensanche la página. */
.collapse__text :deep(.v-expansion-panel-text__wrapper) { min-width: 0; padding: 0; }
.collapse__body { padding: var(--s-1) var(--collapse-inset, 0) var(--s-5); }
.collapse--sm .collapse__body { padding-bottom: var(--s-4); }
</style>
