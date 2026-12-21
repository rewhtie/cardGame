<script setup lang="ts">
import { ref, watch } from 'vue'
import { quality } from '@/vfx/game'
import { hitTime, nativeAnchor } from '@/vfx/layout'
import { defaults } from '@/vfx/library'
import type { Visual } from '@/vfx/rules'
import { actorMask, loadEffect, nativePlayer } from '@/vfx/renderer'
const props = withDefaults(
  defineProps<{
    fx: Visual
    actor?: string
    size?: number
    flip?: boolean
    loop?: boolean
    full?: boolean
    impact?: boolean
    duration?: number
    delay?: number
    ambient?: boolean
  }>(),
  { actor: '', size: 2, duration: 0, delay: 0 },
)
const emit = defineEmits<{ done: [] }>()
const canvas = ref<HTMLCanvasElement>()
// 只监听素材本身；父组件更新血条不应从头播放同一个循环。
watch(
  [
    canvas,
    quality,
    () => JSON.stringify(props.fx),
    () => props.actor,
    () => props.flip,
    () => props.size,
    () => props.duration,
    () => props.delay,
  ],
  ([el, q], _, invalidate) => {
    if (!el) return
    let stale = false,
      raf = 0,
      timer = 0
    invalidate(() => {
      stale = true
      cancelAnimationFrame(raf)
      clearTimeout(timer)
    })
    el.hidden = true
    if (!q || (q === 1 && props.ambient)) {
      if (!props.loop) emit('done')
      return
    }
    const finish = () => {
      if (!stale) {
        el.hidden = true
        emit('done')
      }
    }
    async function start(node: HTMLCanvasElement) {
      const { id, settings } =
        typeof props.fx === 'string' ? { id: props.fx, settings: defaults } : props.fx
      const effect = await loadEffect(id)
      if (stale) return
      const {
        size: [w, h],
        actor,
        duration,
        fps,
      } = effect.meta
      const mask = actor && props.actor ? await actorMask(props.actor) : undefined
      if (stale) return
      const paint = nativePlayer(effect, node, mask)
      const k = props.size * settings.scale
      const flip = !!props.flip !== settings.flip
      const center =
        props.full || (!actor && effect.act?.target === undefined && !id.startsWith('impacts/'))
      const [dx, dy] = nativeAnchor(effect.meta, effect.act?.target?.x, flip, center)
      const hit = props.impact ? effect.act?.hits?.[0] : undefined
      Object.assign(node.style, {
        width: props.full ? '100%' : `${w * k}px`,
        height: props.full ? '100%' : `${h * k}px`,
        transform: `translate(${(-100 * dx) / w}%,${(-100 * dy) / h}%) scaleX(${flip ? -1 : 1})`,
        filter: settings.hue ? `hue-rotate(${settings.hue}deg)` : 'none',
      })
      const length = (props.duration || duration * 1000) / settings.speed
      const interval = 1000 / Math.min(fps, props.ambient ? 15 : q === 1 ? 18 : 30)
      const begin = performance.now()
      let last = -Infinity,
        played = 0
      function tick(now: number) {
        if (stale) return
        const elapsed = now - begin
        if (!props.loop && elapsed >= length) return finish()
        try {
          if (now - last >= interval - 1) {
            const t = hitTime(elapsed / length, duration, hit)
            if (last === -Infinity || t > played)
              paint(Math.max(1 / 120, Math.min(t - played, last === -Infinity ? 1.5 : 0.35)))
            played = t
            last = now
            node.style.opacity = String(props.loop ? 1 : Math.min(1, (1 - elapsed / length) * 5))
            node.hidden = false
          }
          raf = requestAnimationFrame(tick)
        } catch {
          finish()
        }
      }
      tick(begin)
    }
    timer = window.setTimeout(() => void start(el).catch(finish), props.delay)
  },
  { flush: 'post' },
)
</script>
<template>
  <canvas
    ref="canvas"
    class="pixel-fx"
    :data-fx-id="typeof fx === 'string' ? fx : fx.id"
    aria-hidden="true"
    hidden
  />
</template>
<style scoped>
.pixel-fx {
  position: absolute;
  left: 50%;
  top: 50%;
  pointer-events: none;
  image-rendering: pixelated;
  max-width: none;
  max-height: none;
  z-index: 2;
}
</style>
