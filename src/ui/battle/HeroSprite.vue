<script setup lang="ts">
import { tracks, type HeroClip } from './heroMotion'
import { computed } from 'vue'
const props = defineProps<{ clip?: HeroClip; name: string; id: string }>()
const emit = defineEmits<{ finish: [key: number] }>()
const current = computed(
  () => props.clip ?? { key: 0, action: 'idle' as const, from: 0, to: 9, ms: 1600 },
)
function finished(event: AnimationEvent) {
  emit('finish', Number((event.currentTarget as HTMLElement).dataset.clip))
}
</script>

<template>
  <span
    :key="current.key"
    class="hero-sprite"
    :class="{ saint: id === 'swordSaint', doctor: id === 'plagueDoctor' }"
    role="img"
    :aria-label="name"
    :data-action="current.action"
    :data-clip="current.key"
    :style="{
      '--start': `${-200 * current.from}px`,
      '--end': `${-200 * current.to}px`,
      backgroundPositionY: `${-176 * tracks[current.action]}px`,
      animationDuration: `${current.ms}ms`,
      animationTimingFunction: `steps(${current.to - current.from + 1}, jump-none)`,
      animationIterationCount: clip ? 1 : 'infinite',
    }"
    @animationend="finished"
  />
</template>

<style scoped>
/* 原 128×128 立绘向左扩 24px、向下扩 16px，保持脚底与特效锚点不变。 */
.hero-sprite {
  position: absolute;
  left: -24px;
  bottom: -16px;
  width: 200px;
  height: 176px;
  background: url('@/assets/characters/warrior/actions.png') no-repeat;
  image-rendering: pixelated;
  pointer-events: none;
  animation-name: hero-frames;
  animation-fill-mode: both;
}
.saint {
  background-image: url('@/assets/characters/swordSaint/actions.png');
}
.doctor {
  background-image: url('@/assets/characters/plagueDoctor/actions.png');
}
@keyframes hero-frames {
  from {
    background-position-x: var(--start);
  }
  to {
    background-position-x: var(--end);
  }
}
</style>
