<script setup lang="ts">
import PixelIcon from './pixel/PixelIcon.vue'
const icons = { draw: 'card', discard: 'discard', exhaust: 'fire', map: 'map' } as const
defineProps<{
  kind: 'draw' | 'discard' | 'exhaust' | 'map'
  /** 角标数字；地图按钮不传则不显示角标 */
  count?: number
  label: string
  /** 悬浮文字位置，默认在上方 */
  tip?: 'top' | 'bottom'
  /** 40px 小尺寸，与设置按钮一致 */
  small?: boolean
  /** 去掉边框（含悬浮高亮边框） */
  borderless?: boolean
}>()
</script>

<template>
  <button
    type="button"
    class="pile px-button"
    :class="[kind, { small, borderless }]"
    :aria-label="`${label}${count !== undefined ? ` ${count}` : ''}`"
  >
    <PixelIcon :name="icons[kind]" />
    <span v-if="count !== undefined" class="count">{{ count }}</span>
    <span class="label" :class="{ below: tip === 'bottom' }">{{ label }}</span>
  </button>
</template>
<style scoped>
.pile {
  display: grid;
  place-items: center;
  width: 56px;
  height: 56px;
  padding: 0;
  background: var(--slate);
  border-color: var(--bronze);
}
.pile.small {
  width: 40px;
  height: 40px;
}
.pile.borderless:not(:hover, :focus-visible) {
  background: none;
  border-color: transparent;
  box-shadow: none;
}
.pile svg {
  width: 32px;
  height: 32px;
  color: #87cafa;
}
.pile.small svg {
  width: 28px;
  height: 28px;
}
.discard svg {
  color: #e1c7a0;
}
.exhaust svg {
  color: #ff925b;
}
.map svg {
  color: #87d5ac;
}
.count {
  position: absolute;
  top: -5px;
  right: -7px;
  font-size: 13px;
  font-weight: 800;
  min-width: 21px;
  padding: 0 3px;
  line-height: 18px;
  color: var(--ink);
  text-shadow: none;
  background: var(--gold);
  border: 2px solid var(--ink);
}
.label {
  display: none;
  position: absolute;
  bottom: calc(100% + 8px);
  padding: 3px 6px;
  font-size: 13px;
  white-space: nowrap;
  pointer-events: none;
  background: var(--abyss);
  color: var(--paper);
  border: 2px solid var(--bronze);
}
.label.below {
  bottom: auto;
  top: calc(100% + 8px);
}
.pile:is(:hover, :focus-visible) .label {
  display: block;
}
</style>
