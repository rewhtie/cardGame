<script setup lang="ts">
import { useTemplateRef } from 'vue'
import PixelBar from '../pixel/PixelBar.vue'

defineProps<{ name: string; hp: number; maxHp: number; block: number }>()
// 格挡为零时也保留特效锚点，外层定位不受命中动画的 transform 影响。
const shield = useTemplateRef<HTMLSpanElement>('shield')
defineExpose({ shield })
</script>
<template>
  <div
    class="vitals"
    :class="{ guarded: block > 0 }"
    role="group"
    :aria-label="`${name} 生命 ${hp}/${maxHp}`"
  >
    <div class="line">
      <strong>{{ name }}</strong
      ><span>{{ hp }}/{{ maxHp }}</span
      ><slot />
    </div>
    <PixelBar :value="hp" :max="maxHp" />
    <span
      ref="shield"
      class="shield"
      :aria-hidden="block <= 0"
      :aria-label="`格挡 ${block}`"
      role="img"
    >
      <svg viewBox="0 0 18 18" shape-rendering="crispEdges" aria-hidden="true">
        <path fill="#0a1020" d="M0 1h6V0h6v1h6v11h-2v2h-3v2h-2v2H7v-2H5v-2H2v-2H0z" />
        <path fill="#98eaff" d="M1 2h6V1h4v1h6v9h-2v2h-3v2h-2v1H8v-1H6v-2H3v-2H1z" />
        <path fill="#225882" d="M2 3h6V2h2v1h6v7h-2v2h-3v2H7v-2H4v-2H2z" />
      </svg>
      <b>{{ block }}</b>
    </span>
  </div>
</template>
<style scoped>
.vitals {
  position: relative;
  background: var(--abyss);
  box-shadow: 0 2px var(--ink);
  font-size: 14px;
  font-variant-numeric: tabular-nums;
}
.line {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 0 5px;
  line-height: 21px;
  white-space: nowrap;
}
strong {
  margin-right: auto;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--paper);
}
.guarded {
  padding-right: 25px;
}
.guarded :deep(.px-bar i) {
  background: #3277ae;
  box-shadow: inset 0 2px #90e3ff;
}
.px-bar {
  height: 11px;
}
.px-bar :deep(i) {
  transition: width 220ms steps(8);
}
.shield {
  position: absolute;
  right: -7px;
  bottom: -5px;
  width: 36px;
  height: 36px;
  display: grid;
  place-items: center;
  pointer-events: none;
  opacity: 0;
}
.guarded .shield {
  opacity: 1;
}
svg,
b {
  grid-area: 1/1;
}
svg {
  width: 100%;
  height: 100%;
}
b {
  position: relative;
  color: white;
  text-shadow: 1px 2px #09152b;
  padding-bottom: 4px;
  font-size: 13px;
}
@media (prefers-reduced-motion: reduce) {
  .px-bar :deep(i) {
    transition: none;
  }
}
</style>
