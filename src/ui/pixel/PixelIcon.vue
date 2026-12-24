<script setup lang="ts">
const shapes = {
  heart: 'M2 2h4v1h1v1h2V3h1V2h4v1h2v6h-2v2h-2v2h-2v2H6v-2H4v-2H2V9H0V3h2zM2 4v3h2V5h2V4z',
  coin: 'M5 0h6v1h2v2h2v2h1v6h-1v2h-2v2h-2v1H5v-1H3v-2H1v-2H0V5h1V3h2V1h2zM5 3v1H4v1H3v6h1v1h1v1h6v-1h1v-1h1V5h-1V4h-1V3zM7 5h2v6H7z',
  bolt: 'M7 0h6v2h-2v2H9v2h5v2h-2v2h-2v2H8v2H6v2H3v-2h1v-3h1V9H2V7h2V5h1V3h2z',
  shield: 'M1 2h4V1h6v1h4v9h-2v2h-2v2H9v1H7v-1H5v-2H3v-2H1zM3 4v6h2v2h2v1h1V3H6v1z',
  discard: 'M3 0h10v11H3zM7 2v4H5v1h1v1h1v1h2V8h1V7h1V6H9V2zM0 10h2v3h12v-3h2v6H0z',
  map: 'M0 3h2V2h2V1h3v1h3v1h2V2h2V1h2v12h-2v1h-2v1H9v-1H6v-1H4v1H2v1H0zM2 5v7h1v-1h2V4H4v1zM7 4v8h2V5H8V4zM11 5v8h1v-1h2V4h-1v1z',
  ancient: 'M4 1h8v2h-1v2h2v2h1v5h-2v2h-1v1H5v-1H4v-2H2V7h1V5h2V3H4zM5 7v2h6V7zM6 10v2h4v-2z',
  fire: 'M6 0h2v2h2v2h1v3h1V5h1v2h1v6h-2v2H4v-2H2V8h1V6h1v3h1V5h1zM7 8v2H6v3h1v1h2v-1h1v-2H9V9H8V8z',
  shop: 'M2 2h12v2h1v2h1v3h-2v6H2V9H0V6h1V4h1zM4 4v3h2V4zM10 4v3h2V4zM4 9v4h5V9zM11 9v4h1V9z',
  chest: 'M2 2h12v2h2v10H0V4h2zM2 6v2h4v2h4V8h4V6h-4V5H6v1zM7 7h2v2H7z',
  crown: 'M0 3h2v2h2v2h1V5h1V3h1V1h2v2h1v2h1v2h1V5h2V3h2v5h-1v4H1V8H0zM7 7v3h2V7zM1 13h14v2H1z',
  question: 'M4 1h8v1h2v5h-2v2h-2v2H6V8h2V7h2V4H6v2H2V3h2zM6 13h4v3H6z',
  anvil: 'M0 4h6V2h10v5h-2v2h-3v3h2v2H4v-2h2V9H4V8H2V6H0z',

  sword: 'M13 1h2v4h-2v2h-2v2H9v2H7v2h1v2H6v-2H4v2H1v-3h2v-2H1V8h2v1h2V7h2V5h2V3h2V1zM5 9v2h2V9z',
  book: 'M1 3h6v1h2V3h6v10H9v1H7v-1H1zM3 5v6h4v1h2v-1h4V5H9v6H7V5z',
  gear: 'M6 1h4v2h2V2h2v4h2v4h-2v4h-2v-1h-2v2H6v-2H4v1H2v-4H0V6h2V2h2v1h2zM6 5v1H5v4h1v1h4v-1h1V6h-1V5z',
  play: 'M3 2h2v1h2v1h2v1h2v1h2v1h2v2h-2v1h-2v1H9v1H7v1H5v1H3z',
  card: 'M2 1h10v2h2v12H4v-2H2zM4 3v8h6V3zM6 5h2v1h1v2H8v1H6V8H5V6h1z',
  relic: 'M4 2h8v2h2v2h2v3h-2v2h-2v2h-2v2H6v-2H4v-2H2V9H0V6h2V4h2zM5 4v2H3v1h3V4zM7 8l1 5 2-5z',
  potion: 'M5 1h6v2h-1v3h2v2h2v5h-2v2H4v-2H2V8h2V6h2V3H5zM7 4v3H5v2h6V7H9V4zM5 10v2h2v-2z',
  monster: 'M1 1h2v3h2V3h6v1h2V1h2v10h-3v3H9v-2H7v2H4v-3H1zM3 6v3h3V7H5V6zM13 6h-2v1h-1v2h3z',
  status: 'M6 1h4v5h5v4h-5v5H6v-5H1V6h5z',
  fx: 'M5 1h2v4h2v2h3v2H9v2H7v4H5v-4H3V9H0V7h3V5h2zM12 1h2v2h2v1h-2v2h-2V4h-2V3h2z',
  screen: 'M1 2h14v10H9v1h3v2H4v-2h3v-1H1zM3 4v6h10V4z',
  sound: 'M1 6h3V4h2V2h2v12H6v-2H4v-2H1zM10 5h2v6h-2zM13 3h1v2h2v6h-2v2h-1z',
  exit: 'M1 1h9v3H8V3H3v10h5v-1h2v3H1zM6 7h5V4h1v1h2v2h2v2h-2v2h-2v1h-1V9H6z',
  home: 'M0 7h2V5h2V3h2V1h4v2h2v2h2v2h2v2h-2v6h-4v-5H6v5H2V9H0z',
  reset: 'M1 2h2v2h2V2h7v2h2v2h1v6h-2v2H5v-2h6v-2h2V7h-2V5H6v1H5v1h2v2H1z',
}
defineProps<{ name: keyof typeof shapes }>()
</script>
<template>
  <svg aria-hidden="true" viewBox="0 0 16 16" fill="currentColor" shape-rendering="crispEdges">
    <path fill-rule="evenodd" :d="shapes[name]" />
  </svg>
</template>
<style scoped>
svg {
  width: 1.25em;
  height: 1.25em;
  color: var(--gold);
  filter: drop-shadow(0 2px var(--ink));
  flex: none;
}
</style>
