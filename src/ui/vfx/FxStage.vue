<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { characterSprite } from '../characterSprites'
import { enemySprite, enemySpriteFlipped } from '../enemySprites'
import { createPlayer, loadActor, loadEffect } from '@/vfx/renderer'
import type { Settings } from '@/vfx/library'

const props = defineProps<{
  id: string
  settings: Settings
  hero: string
  enemy: string
  background: string
  paused: boolean
  replay: number
}>()
const back = ref<HTMLCanvasElement>(),
  front = ref<HTMLCanvasElement>()
const player = shallowRef<ReturnType<typeof createPlayer>>()
const layout = computed(() => player.value?.layout)
const error = ref('')
const alpha = ref(1)
const heroUrl = computed(() => characterSprite(props.hero))
const filter = computed(() => `hue-rotate(${props.settings.hue}deg)`)
const pct = (n: number, total: number) => `${(100 * n) / total}%`
const floor = computed(() => (layout.value ? pct(layout.value.floor, layout.value.height) : '78%'))
const transformOrigin = computed(() => {
  const l = layout.value
  if (!l || !props.hero) return 'center'
  return `${pct(l.x, l.width)} ${pct(l.y, l.height)}`
})

watch(
  [back, front, () => props.id, heroUrl, () => props.settings.flip, () => props.replay],
  async (_, __, invalidate) => {
    let stale = false
    invalidate(() => {
      stale = true
    })
    player.value = undefined
    error.value = ''
    if (!back.value || !front.value) return
    try {
      const [effect, actor] = await Promise.all([
        loadEffect(props.id),
        heroUrl.value ? loadActor(heroUrl.value) : undefined,
      ])
      if (stale) return
      const next = createPlayer(effect, back.value, front.value, props.settings.flip, actor)
      alpha.value = next.advance(props.paused ? effect.meta.duration * 0.3 : 1 / 60)
      player.value = next
    } catch {
      if (!stale) error.value = '预览加载失败，请点击重播或切换素材'
    }
  },
  { flush: 'post' },
)

watch(
  [player, () => props.paused],
  ([current, paused], _, invalidate) => {
    if (!current || paused) return
    let last = performance.now()
    const tick = (now: number) => {
      const elapsed = now - last
      if (elapsed >= 1000 / current.meta.fps - 1) {
        try {
          alpha.value = current.advance(Math.min(elapsed / 1000, 0.08) * props.settings.speed)
        } catch {
          error.value = '特效播放中断，请点击重播'
          return
        }
        last = now
      }
      frame = requestAnimationFrame(tick)
    }
    let frame = requestAnimationFrame(tick)
    invalidate(() => cancelAnimationFrame(frame))
  },
  { flush: 'sync' },
)
</script>

<template>
  <div class="stage" :class="background" :style="{ '--floor': floor }">
    <div v-show="player && !error" class="layers" :style="{ transformOrigin }">
      <canvas ref="back" :style="{ filter }" />
      <template v-if="layout && heroUrl">
        <img
          :src="heroUrl"
          alt="角色"
          :style="{
            left: pct(layout.heroX, layout.width),
            height: pct(38, layout.height),
            opacity: alpha,
            transform: `translate(-50%,-100%) scaleX(${layout.heroX > layout.enemyX ? -1 : 1})`,
          }"
        />
        <img
          :src="enemySprite(enemy)"
          alt="敌人"
          :style="{
            left: pct(layout.enemyX, layout.width),
            height: pct(38, layout.height),
            transform: `translate(-50%,-100%) scaleX(${enemySpriteFlipped(enemy) !== layout.heroX > layout.enemyX ? -1 : 1})`,
          }"
        />
      </template>
      <canvas ref="front" :style="{ filter }" />
    </div>
    <span v-if="error || !player" role="status">{{ error || '载入中…' }}</span>
    <small v-else
      >{{ player.meta.loop ? '循环' : '单次 · 自动重播' }} ·
      {{ Number(player.meta.duration.toFixed(2)) }} 秒</small
    >
  </div>
</template>

<style scoped>
.stage {
  position: relative;
  aspect-ratio: 16/9;
  width: 100%;
  overflow: hidden;
  isolation: isolate;
  box-shadow: 0 0 0 1px #684332;
  display: grid;
  place-items: center;
}
.stage::before {
  content: '';
  position: absolute;
  inset: var(--floor) 0 0;
  background: #100c0a55;
  border-top: 1px solid #fcebd52b;
}
.sky {
  background: radial-gradient(ellipse at bottom, #4b6281, #1e2444 55%, #080914);
}
.light {
  background: #ede1c9;
  color: #342013;
}
.dark {
  background: #090808;
}
.dark::before,
.light::before {
  display: none;
}
.layers,
canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  image-rendering: pixelated;
}
canvas {
  transform: scale(v-bind('settings.scale'));
  transform-origin: inherit;
}
img {
  position: absolute;
  top: var(--floor);
  width: auto;
  image-rendering: auto;
}
small {
  position: absolute;
  bottom: 8px;
  right: 10px;
  color: #f2e6cc;
  background: #100a08bf;
  padding: 3px 8px;
  pointer-events: none;
}
</style>
