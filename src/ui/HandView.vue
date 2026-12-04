<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import CardView from './CardView.vue'
import { progressOf } from '@/engine/enchant'
import { previewDamage } from '@/engine/preview'
import { displayCost } from '@/engine/swordSaint'
import { cardPlayBlock } from '@/engine/cardRules'
import type { BattleState, CardDef } from '@/engine/types'

const props = defineProps<{
  hand: string[]
  cards: Readonly<Record<string, CardDef>>
  /** 战斗状态：费用显示（剑意 / 剑流免费）与进化计数 */
  state: BattleState
  energy: number
  /** 正在被拖拽的手牌下标，用于淡化原位置的卡牌 */
  draggingIndex?: number | null
  /** 选牌模式下可选的手牌下标：高亮 */
  pickIndexes?: number[]
  /** 玩家状态：用于把卡面数值换算成最终值 */
  playerStatuses?: Record<string, number>
  /** 拖拽中指向的敌人状态：只作用于被拖拽的那张牌 */
  targetStatuses?: Record<string, number>
  /** 拖拽中指向的敌人下标 */
  targetIndex?: number
}>()
const emit = defineEmits<{ press: [handIndex: number, event: PointerEvent] }>()

// 新进入手牌的牌（抽牌 / 复制 / 发现 / 回收）统一播放入场动画。
// 手牌 key 含下标，打出一张牌会让后面的牌换 key，所以不用 Transition，
// 而是对比前后手牌（按牌 id 的多重集合）找出新增的牌，再对对应牌槽做 WAAPI 动画。
const rootEl = ref<HTMLElement | null>(null)
watch(
  () => [...props.hand],
  async (now, before) => {
    const pool = new Map<string, number>()
    for (const id of before ?? []) pool.set(id, (pool.get(id) ?? 0) + 1)
    const fresh: number[] = []
    // 从后往前匹配：同 id 的重复牌里，新增的总是排在末尾
    for (let i = now.length - 1; i >= 0; i--) {
      const left = pool.get(now[i]!) ?? 0
      if (left > 0) pool.set(now[i]!, left - 1)
      else fresh.unshift(i)
    }
    if (!fresh.length) return
    await nextTick()
    fresh.forEach((index, k) => {
      const el = rootEl.value?.querySelector<HTMLElement>(`[data-hand-slot="${index}"] .card`)
      el?.animate(
        [
          { opacity: 0, transform: 'translateY(-90px) scale(0.45)' },
          { opacity: 1, transform: 'translateY(8px) scale(1.06)', offset: 0.7 },
          { opacity: 1, transform: 'translateY(0) scale(1)' },
        ],
        {
          duration: 420,
          delay: k * 80,
          easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
          fill: 'backwards',
        },
      )
    })
  },
  { immediate: true },
)

const items = computed(() =>
  props.hand.flatMap((id, index) => {
    const card = props.cards[id]
    if (!card) return []
    const cost = displayCost(props.state, card)
    return [
      {
        card,
        index,
        cost,
        progress: props.state.evolveCounts?.[id] ?? progressOf(id),
        // 只有被拖拽的牌知道瞄准的是哪个敌人；其余牌按无目标预览
        damages: previewDamage(
          props.state,
          card,
          props.draggingIndex === index ? props.targetIndex : undefined,
          props.energy,
        ),
        playable:
          !card.unplayable &&
          !cardPlayBlock(props.state, card) &&
          (cost === 'X' || cost <= props.energy),
        blockedReason: cardPlayBlock(props.state, card),
      },
    ]
  }),
)

/** 小幅弧状铺开：以整排中心为轴，越靠边转得越多、压得越低（中间最高，最多歪 6°、下沉 10px） */
const FAN_MAX_DEG = 6
const FAN_SAG_PX = 10
function fanOf(i: number, n: number) {
  if (n <= 1) return undefined
  const c = (i - (n - 1) / 2) / ((n - 1) / 2) // -1 最左 … 1 最右
  return {
    '--angle': `${(c * FAN_MAX_DEG).toFixed(2)}deg`,
    '--sag': `${(c * c * FAN_SAG_PX).toFixed(1)}px`,
  }
}
</script>

<template>
  <!-- 收起时牌面只露出上半张（底行高度即手牌区高度）；鼠标只把指着的那一张升起。
       整排永远不展开：拖拽出牌时其余牌照样收起，只有被拖的那张留在原位升起并压暗。
       放不下时各牌槽等比收窄，卡面叠放，悬浮的牌置顶显示全貌。
       -mb-6 把整排下移一个 pb-6：牌槽（悬浮判定）才能落在屏幕最底下那 104px，正好等于露出的半张牌 -->
  <div
    ref="rootEl"
    data-hand-root
    class="hand-root h-28 -mb-6 flex-1 min-w-0 flex items-end justify-center gap-3 touch-none"
  >
    <!-- 牌槽不动，只做悬浮 / 按下的判定与起点：牌在里面的 .hand-lift 上升降。
         判定区跟着牌跑会来回闪；按下放在牌槽上，牌升起后露出的下沿也还能抓起来 -->
    <div
      v-for="(item, i) in items"
      :key="`${item.index}-${item.card.id}`"
      :data-hand-slot="item.index"
      :title="item.blockedReason"
      class="hand-slot relative z-0 basis-36 shrink min-w-0 last:shrink-0 hover:z-10"
      :class="{ dragging: draggingIndex === item.index }"
      @pointerdown.prevent="(e: PointerEvent) => emit('press', item.index, e)"
    >
      <div class="hand-lift" :style="fanOf(i, items.length)">
        <CardView
          :card="item.card"
          :playable="item.playable"
          :cost="item.cost"
          :progress="item.progress"
          :statuses="playerStatuses"
          :damages="item.damages"
          :target-statuses="draggingIndex === item.index ? targetStatuses : undefined"
          :class="[
            draggingIndex === item.index ? 'opacity-30' : '',
            pickIndexes?.includes(item.index) ? 'pick-ring' : '',
          ]"
        />
      </div>
    </div>
  </div>
</template>

<style scoped>
.pick-ring {
  filter: drop-shadow(0 0 14px #fbbf24);
  transform: translateY(-12px);
}

/* 悬浮判定区固定在「收起时露出的上半张」上（601..720，高 119px = 104 + 15）；
   牌在它内部升降，判定区本身不动，指针才不会因为牌升起而落到牌外、来回闪 */
.hand-slot {
  height: 7.4375rem;
}

/* 收起：整张牌往下沉 8rem，露出的正好是上半张。
   展开位停在 bottom: 2.4375rem（屏幕底 720 - 24 - 15），比原先高 15px，露出一整张再多一点；
   牌顶 473 仍在拉牌锚点 HAND_TOP = 470 下方。弧形位移 --sag / --angle 由模板逐张给出 */
.hand-lift {
  position: absolute;
  left: 0;
  bottom: 2.4375rem;
  transform-origin: 50% 100%;
  transform: translateY(calc(var(--sag, 0px) + 8rem)) rotate(var(--angle, 0deg));
  /* 收起时留一点延迟：鼠标从一张牌滑到下一张、路过牌缝时不会瞬间缩回去 */
  transition: transform 0.22s cubic-bezier(0.2, 0.8, 0.2, 1) 0.14s;
  will-change: transform;
}
/* 悬浮的那张升起；拖拽中的那张留在升起位（鼠标离开手牌区也不缩回去，否则像被牌甩开） */
.hand-slot:hover .hand-lift,
.hand-slot.dragging .hand-lift {
  transform: translateY(var(--sag, 0px)) rotate(var(--angle, 0deg));
  transition-delay: 0s;
}

@media (prefers-reduced-motion: reduce) {
  .hand-lift {
    transition: none;
  }
}
</style>
