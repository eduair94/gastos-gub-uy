<!--
  «Uruguay a la vista»: una línea arriba de la barra que dice que este sitio es uno de cuatro y lleva
  a los otros tres. Mismas palabras, orden y símbolo en los cuatro; la letra y los colores son de cada uno
  (utils/siteFamily.ts). No queda fija y sale en el HTML del servidor, así que no mueve nada. Son
  nombres propios: no se traducen.
-->
<script setup lang="ts">
import { FAMILY_NAME, FAMILY_PAGE, FAMILY_SITES } from '~/utils/siteFamily'
</script>

<template>
  <nav
    class="family"
    :aria-label="FAMILY_NAME"
    translate="no"
  >
    <ul class="family__list u-container">
      <li>
        <a
          :href="FAMILY_PAGE"
          class="family__item family__item--name"
        >
          <!-- Medio sol sobre el horizonte. -->
          <svg
            viewBox="0 0 24 24"
            width="18"
            height="18"
            aria-hidden="true"
          >
            <path d="M2 18h20M6 18a6 6 0 0 1 12 0M12 5v3M4 9l2 2M20 9l-2 2" />
          </svg>
          {{ FAMILY_NAME }}
        </a>
      </li>
      <li
        v-for="site in FAMILY_SITES"
        :key="site.id"
      >
        <span
          v-if="site.id === 'conlatuya'"
          class="family__item family__item--current"
          aria-current="true"
        >{{ site.name }}</span>
        <a
          v-else
          :href="site.href"
          class="family__item"
        >{{ site.name }}</a>
      </li>
    </ul>
  </nav>
</template>

<style scoped>
.family {
  background: var(--surface-sunken);
  border-bottom: 1px solid var(--rule);
}

.family__list {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  /* Un teléfono de 360 tiene 336px: con 8px el último nombre caía a otro renglón. */
  gap: 0 var(--s-1);
  margin-block: 0;
  padding-inline: var(--s-3);
  list-style: none;
}

.family__item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 44px;
  color: var(--text);
  font-size: 0.75rem;
  line-height: 1.4;
  text-decoration: none;
  white-space: nowrap;
}

a.family__item:hover {
  text-decoration: underline;
}

.family__item--name {
  font-weight: 700;
}

/* El sitio actual: una marca además del color. */
.family__item--current {
  box-shadow: inset 0 -3px 0 var(--celeste-deep);
}

/* Con cuatro nombres la fila no entra en un teléfono, y otro renglón arriba de todo le saca 44px a la
   página. El que se va es el sitio actual, que la barra nombra justo debajo. */
@media (max-width: 599.98px) {
  li:has(> .family__item--current) {
    display: none;
  }
}

svg {
  flex: none;
  fill: none;
  stroke: currentcolor;
  stroke-width: 2;
  stroke-linecap: round;
}

@media (min-width: 600px) {
  .family__list {
    justify-content: flex-start;
    column-gap: var(--s-5);
    padding-inline: clamp(var(--s-4), 3vw, var(--s-6));
  }

  .family__item {
    font-size: 0.8125rem;
  }
}
</style>
