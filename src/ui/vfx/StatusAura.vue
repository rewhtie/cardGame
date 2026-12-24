<script setup lang="ts">
import { computed } from 'vue'
import { activeAuras, auras, quality, ruleFor } from '@/vfx/game'
import PixelFx from './PixelFx.vue'
const props = defineProps<{ statuses: Record<string, number>; actor: string | undefined }>()
const ids = computed(() => activeAuras(props.statuses, quality.value === 2 ? 2 : quality.value))
</script>
<template>
  <span v-if="ids.length" class="aura" aria-hidden="true"
    ><PixelFx
      v-for="id in ids"
      :key="id"
      :fx="ruleFor('status', id).aura ?? auras[id]!"
      :actor="actor"
      :size="2.8"
      loop
  /></span>
</template>
<style scoped>
.aura {
  position: absolute;
  inset: -5px;
  /* 头顶光环、眩晕星星可以超出模型，左右和脚下仍按原边界裁切。 */
  clip-path: inset(-100% 0 0);
  opacity: 0.44;
  pointer-events: none;
  z-index: 2;
}
</style>
