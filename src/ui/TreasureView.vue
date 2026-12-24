<script lang="ts">
import type { GameMap } from '@/engine/map'

/** 已播过开箱动画的节点：遗物选牌回来时重新挂载不再重播；按地图对象区分，新开的局或音效场景重播仍会播放 */
const opened = new WeakMap<GameMap, string>()
</script>

<script setup lang="ts">
import PixelFx from './vfx/PixelFx.vue'
import Emoji from '@/ui/Emoji.vue'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { playSfx } from '@/composables/useSfx'
import { relics as relicDefs } from '@/data/items'
import type { RunState } from '@/engine/run'
import HoverTip from './HoverTip.vue'

const props = defineProps<{ run: RunState }>()
const emit = defineEmits<{ claim: [index: number]; finish: [] }>()

/** 晃动 → 翻盖 → 遗物与金币升起；与下方 CSS 动画时长保持一致 */
const SHAKE_MS = 600
const OPEN_MS = 1500
/** 领完最后一件后，等飞走动画播完再离开 */
const LEAVE_MS = 500

const reduced =
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

type Phase = 'closed' | 'opening' | 'open'
const phase = ref<Phase>(
  reduced || opened.get(props.run.map) === props.run.current ? 'open' : 'closed',
)
const timers: ReturnType<typeof setTimeout>[] = []
const later = (ms: number, fn: () => void) => timers.push(setTimeout(fn, ms))

onMounted(() => {
  if (phase.value === 'open') return
  if (props.run.current) opened.set(props.run.map, props.run.current)
  later(SHAKE_MS, () => {
    phase.value = 'opening'
    void playSfx('run.treasure.open')
    later(OPEN_MS, () => (phase.value = 'open'))
  })
})
onBeforeUnmount(() => timers.forEach(clearTimeout))

const relic = computed(() => {
  const index = props.run.rewards.findIndex((r) => r.type === 'relic')
  const r = props.run.rewards[index]
  return r?.type === 'relic' && relicDefs[r.id] ? { index, def: relicDefs[r.id]! } : null
})
const gold = computed(() => {
  const index = props.run.rewards.findIndex((r) => r.type === 'gold')
  const r = props.run.rewards[index]
  return r?.type === 'gold' ? { index, amount: r.amount } : null
})

/** 遗物与金币并排悬在箱口上方：两件时左右分开，只剩一件时居中 */
const SPREAD = 120
const items = computed(() => {
  if (phase.value === 'closed') return []
  const both = !!relic.value && !!gold.value
  return [
    ...(relic.value ? [{ kind: 'relic' as const, dx: both ? -SPREAD : 0 }] : []),
    ...(gold.value ? [{ kind: 'gold' as const, dx: both ? SPREAD : 0 }] : []),
  ]
})

/** 金币摞：50 金 5 枚，200 金封顶 12 枚；底层宽、上层窄，堆成小丘 */
const coins = computed(() => {
  const total = Math.min(12, Math.max(5, Math.round((gold.value?.amount ?? 0) / 16)))
  const out: { x: number; y: number }[] = []
  let left = total
  for (let row = 0; left > 0; row++) {
    const n = Math.min(left, Math.max(1, 4 - row))
    for (let i = 0; i < n; i++) {
      const k = out.length
      out.push({
        x: (i - (n - 1) / 2) * 22 + (row % 2 ? 5 : 0) + ((k * 7) % 5) - 2,
        y: row * 8,
      })
    }
    left -= n
  }
  return out
})

function claim(index: number) {
  if (phase.value !== 'open') return
  emit('claim', index)
}

/** 离开宝箱房时清掉记录：之后再进同一节点（上帝模式）重新播放开箱 */
function leave() {
  opened.delete(props.run.map)
  emit('finish')
}

// 奖励领完（且没有待处理的药水弹窗）后自动离开；遗物选牌返回时重新挂载也会触发
let finishing = false
watch(
  () => props.run.rewards.length === 0 && !props.run.potionOffer?.length,
  (done) => {
    if (!done || finishing) return
    finishing = true
    later(phase.value === 'open' ? LEAVE_MS : 0, leave)
  },
  { immediate: true },
)
</script>

<template>
  <section class="pixel px-room treasure" :class="`is-${phase}`">
    <div class="stage">
      <div class="plinth" />
      <svg
        class="chest"
        viewBox="0 0 64 48"
        width="320"
        height="240"
        aria-hidden="true"
        shape-rendering="crispEdges"
      >
        <!-- 箱盖背面与衬里 -->
        <g class="inside">
          <path fill="#0c0913" d="M5 28V6h3V3h48v3h3v22z" />
          <path fill="#aa6232" d="M7 26V7h2V5h46v2h2v19z" />
          <path fill="#571829" d="M10 8h44v17H10z" />
          <path fill="#812436" d="M12 9h40v3H12zM14 13h3v9h-3zM47 13h3v9h-3z" />
          <path fill="#f6983a" d="M7 22h50v5H7z" />
          <path fill="#ffe68e" d="M10 23h44v3H10z" />
        </g>
        <!-- 木板、铜包边、铆钉 -->
        <path fill="#0c0913" d="M3 25h58v19H3z" />
        <path fill="#794028" d="M5 27h54v14H5z" />
        <path fill="#432032" d="M5 30h54v1H5zM5 35h54v1H5zM5 39h54v2H5z" />
        <path fill="#b46637" d="M6 28h38v1H6zM15 31h24v1H15zM41 36h8v1h-8z" />
        <g class="lid">
          <path fill="#0c0913" d="M2 27V17h2v-4h3v-3h50v3h3v4h2v10z" />
          <path fill="#a64f2c" d="M4 24v-6h2v-4h3v-2h46v2h3v4h2v6z" />
          <path fill="#d77d3f" d="M9 13h46v2H9zM6 16h52v2H6z" />
          <path fill="#652837" d="M5 19h54v1H5zM4 22h56v2H4z" />
          <path
            v-for="x in [8, 49]"
            :key="x"
            :transform="`translate(${x} 11)`"
            fill="#eb9d41"
            d="M0 1h7v12H0zM2 3v8h3V3z"
            fill-rule="evenodd"
          />
        </g>
        <g v-for="x in [8, 49]" :key="x" :transform="`translate(${x} 26)`">
          <path fill="#512338" d="M-1 0h9v17h-9z" />
          <path fill="#ba692d" d="M0 0h7v16H0z" />
          <path fill="#ffcf66" d="M0 0h2v15H0zM3 2h2v2H3zM3 11h2v2H3z" />
        </g>
        <path fill="#e9a142" d="M4 25h56v2H4zM5 40h54v2H5z" />
        <path fill="#ffe589" d="M4 25h48v1H4zM5 40h22v1H5z" />
        <g class="lock">
          <path fill="#180f20" d="M24 21h16v11h-3v3H27v-3h-3z" />
          <path fill="#e99635" d="M26 23h12v8h-2v2h-8v-2h-2z" />
          <path fill="#ffe486" d="M26 23h12v2H28v6h-2z" />
          <path fill="#391728" d="M30 25h4v4h-1v2h-2v-2h-1z" />
        </g>
      </svg>
      <div v-if="phase === 'opening'" class="burst">
        <PixelFx fx="pickups/collect-burst" :size="3" :duration="550" />
      </div>
      <TransitionGroup name="take">
        <div v-for="it in items" :key="it.kind" class="prize" :style="{ '--dx': `${it.dx}px` }">
          <HoverTip
            v-if="it.kind === 'relic' && relic"
            :icon="relic.def.icon"
            :name="relic.def.name"
            :text="relic.def.text"
            :lore="relic.def.lore"
            tag="遗物"
          >
            <button
              class="prize-btn px-button"
              :disabled="phase !== 'open'"
              :aria-label="`拿走 ${relic.def.name}`"
              @click="claim(relic.index)"
            >
              <span class="relic-icon"><Emoji :e="relic.def.icon" /></span
              ><span>{{ relic.def.name }}</span>
            </button>
          </HoverTip>
          <button
            v-else-if="it.kind === 'gold' && gold"
            class="prize-btn px-button"
            :disabled="phase !== 'open'"
            :aria-label="`拿走 ${gold.amount} 金币`"
            @click="claim(gold.index)"
          >
            <span class="stack"
              ><i
                v-for="(c, i) in coins"
                :key="i"
                :style="{ left: `${c.x}px`, bottom: `${c.y}px` }"
            /></span>
            <span>{{ gold.amount }} 金币</span>
          </button>
        </div>
      </TransitionGroup>
    </div>
    <button v-if="phase === 'open'" class="px-button leave" @click="leave">离开</button>
  </section>
</template>
<style scoped>
.treasure {
  position: relative;
  display: grid;
  place-items: center;
  padding: 108px 0 72px;
}
.stage {
  position: relative;
  width: 600px;
  height: 392px;
}
.plinth {
  position: absolute;
  bottom: 12px;
  left: 84px;
  width: 432px;
  height: 36px;
  background: #251b2d;
  border: 4px solid var(--ink);
  box-shadow:
    inset 0 5px #74505a,
    inset 0 -6px #17131e,
    0 8px #0b0914;
}
.chest {
  position: absolute;
  left: 140px;
  bottom: 10px;
  filter: drop-shadow(0 6px #100f18);
}
.inside,
.is-open .lid,
.is-open .lock {
  opacity: 0;
}
.is-opening .inside,
.is-open .inside {
  opacity: 1;
}
.is-closed .chest {
  animation: rattle 150ms steps(4) 4;
}
.is-opening .lid,
.is-opening .lock {
  animation: lift 360ms steps(6) forwards;
  transform-origin: 32px 26px;
}
.burst {
  position: absolute;
  top: 260px;
  left: 50%;
  pointer-events: none;
}
.prize {
  position: absolute;
  left: calc(50% - 99px + var(--dx));
  top: 4px;
  transition: left 0.25s steps(6);
  z-index: 1;
}
.prize-btn {
  width: 198px;
  min-height: 124px;
  padding: 12px 6px;
  display: grid;
  justify-items: center;
  align-content: center;
  gap: 8px;
  font-size: 18px;
  color: var(--gold);
  border-color: var(--bronze);
  background: var(--slate);
}
.is-opening .prize {
  animation: rise 1000ms steps(14) 320ms both;
}
.prize-btn:disabled {
  opacity: 1;
}
.relic-icon {
  font-size: 52px;
  line-height: 1.15;
}
.stack {
  display: block;
  position: relative;
  height: 60px;
}
.stack i {
  position: absolute;
  margin-left: -14px;
  width: 28px;
  height: 12px;
  background: #f4a633;
  border: 2px solid #592939;
  box-shadow:
    inset 0 3px #ffe995,
    inset 0 -3px #bd5531;
  clip-path: polygon(
    0 3px,
    4px 3px,
    4px 0,
    24px 0,
    24px 3px,
    100% 3px,
    100% 9px,
    24px 9px,
    24px 100%,
    4px 100%,
    4px 9px,
    0 9px
  );
}
.leave {
  position: absolute;
  bottom: 24px;
  min-width: 150px;
  font-size: 18px;
}
.take-leave-active {
  animation: take 0.45s steps(9) forwards;
  pointer-events: none;
}
@keyframes rattle {
  25% {
    translate: -5px 0;
  }
  75% {
    translate: 5px 0;
  }
}
@keyframes lift {
  to {
    transform: scaleY(0);
    opacity: 0;
  }
}
@keyframes rise {
  from {
    opacity: 0;
    transform: translate(calc(0px - var(--dx)), 190px) scale(0.25);
  }
  75% {
    opacity: 1;
    transform: translateY(-12px);
  }
}
@keyframes take {
  to {
    opacity: 0;
    transform: translateY(-72px) scale(0.4);
  }
}
@media (prefers-reduced-motion: reduce) {
  .prize {
    transition: none;
  }
  .take-leave-active {
    animation: none;
  }
}
</style>
