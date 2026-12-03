<script setup lang="ts">
import Emoji from '@/ui/Emoji.vue'
import { cheatsEnabled } from '@/composables/useGodMode'
import { willSplit } from '@/engine/effects'
import AimArrow from './AimArrow.vue'
import CardAddFx from './CardAddFx.vue'
import EnemyView from './EnemyView.vue'
import HandView from './HandView.vue'
import PileButton from './PileButton.vue'
import PendingPicker from './PendingPicker.vue'
import PileModal from './PileModal.vue'
import StatusIcons from './StatusIcons.vue'
import SpearFx from './SpearFx.vue'
import LifeOverloadFx from './LifeOverloadFx.vue'
import MentalOverloadFx from './MentalOverloadFx.vue'
import BattleCheatPanel from './battle/BattleCheatPanel.vue'
import BattleFloaters from './battle/BattleFloaters.vue'
import { useBattleCinema } from './battle/useBattleCinema'
import { useBattleFx } from './battle/useBattleFx'
import { useCardDrag } from './battle/useCardDrag'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { fxReset, lag, whenFxIdle } from '@/composables/useFx'
import { currentIntent, intentIndexAt } from '@/engine/intents'
import type { Action, BattleState } from '@/engine/types'

const props = defineProps<{
  state: BattleState
  readonly?: boolean
  aim?: number | null
  /** 有遗物时顶部状态栏多一行，作弊按钮要相应下移 */
  hasRelics?: boolean
}>()
const emit = defineEmits<{ action: [action: Action]; continue: [] }>()

const cards = () => props.state.cards

// 舞台与角色的 DOM 引用：模板里用 ref="..." 绑定，必须声明在本组件
const root = ref<HTMLElement | null>(null)
const playerEl = ref<HTMLElement | null>(null)
const blockEl = ref<HTMLElement | null>(null)
const energyEl = ref<HTMLElement | null>(null)
const vignette = ref<HTMLElement | null>(null)

const fx = useBattleFx({ cards, root, playerEl, blockEl, energyEl, vignette })
const { toStage, floaters, addedCards } = fx
const { mentalFx, overloadFx, spearFx, resetCinema } = useBattleCinema({ cards, fx })
const { HAND_TOP, drag, hoverEnemy, pickMode, pickable, dragAimsEnemy, onPress, livingCount } =
  useCardDrag({
    state: () => props.state,
    readonly: () => !!props.readonly,
    toStage,
    emit: (action) => emit('action', action),
  })

const openPile = ref<'draw' | 'discard' | 'exhaust' | null>(null)
const pileView = computed(() => {
  switch (openPile.value) {
    case 'draw':
      return { title: '抽牌堆', pile: props.state.drawPile }
    case 'discard':
      return { title: '弃牌堆', pile: props.state.discardPile }
    case 'exhaust':
      return { title: '消耗牌堆', pile: props.state.exhaustPile }
    default:
      return null
  }
})

/** 只有玩家回合才能操作：敌人演出期间结束回合、作弊按钮都禁用 */
const canAct = computed(() => props.state.phase === 'player' && !props.state.pending)

const COMMAND_OPTIONS = [
  { choice: 'block', label: '格挡 6' },
  { choice: 'attack', label: '攻击 6' },
  { choice: 'devote', label: '奉献 6' },
] as const
const minionsAt = (enemyIndex: number) =>
  (props.state.minions ?? []).filter((m) => m.hp > 0 && m.enemyIndex === enemyIndex)
const commandCards = computed(() =>
  (props.state.minions ?? [])
    .map((m, index) => ({ index, hp: m.hp }))
    .filter((m) => m.hp > 0 && !(props.state.commanded ?? []).includes(m.index)),
)

/** 胜负界面要等演出队列放空：状态里早已分出胜负，但最后一击的动画必须先演完 */
const lostShown = ref(props.state.phase === 'lost')
let phaseToken = 0
watch(
  () => props.state.phase,
  async (phase) => {
    const token = ++phaseToken
    if (phase !== 'won' && phase !== 'lost') {
      lostShown.value = false
      return
    }
    await whenFxIdle()
    if (token !== phaseToken || props.state.phase !== phase) return
    resetCinema()
    if (phase === 'won' && !props.readonly) emit('continue')
    else if (phase === 'lost') lostShown.value = true
  },
  { immediate: true },
)

function intentOf(enemy: BattleState['enemies'][number], enemyIndex: number) {
  return lag.intentPreview[enemyIndex] ?? currentIntent(enemy, enemies.value) ?? null
}

/** 界面显示值 = 真实状态 + 演出滞后量：事件的动画没演完，对应数值先不落地 */
const enemies = computed(() =>
  props.state.enemies.map((e, i) => {
    const turns = Math.max(0, (e.turns ?? 0) - (lag.intent[i] ?? 0))
    return {
      ...e,
      hp: e.hp + (lag.enemyHp[i] ?? 0),
      pendingExplosion:
        e.hp + (lag.enemyHp[i] ?? 0) > 0
          ? undefined
          : (lag.explosionPreview[i] ?? e.pendingExplosion),
      block: e.block + (lag.enemyBlock[i] ?? 0),
      statuses: {
        ...e.statuses,
        stunned: Math.max(0, (e.statuses.stunned ?? 0) + (lag.enemyStunned[i] ?? 0)),
      } as Record<string, number>,
      turns,
      intentIndex: intentIndexAt(e.def, turns),
    }
  }),
)
const shownBlock = computed(() => props.state.player.block + lag.playerBlock)

// 读档 / 重开：旧战斗没播完的飘字和遮罩立刻作废（队列本身由 resetFx 清空）
watch(fxReset, () => {
  resetCinema()
  phaseToken++
  lostShown.value = false
  fx.resetVisuals()
})
onBeforeUnmount(() => {
  phaseToken++
  fx.resetVisuals()
})
</script>

<template>
  <div
    ref="root"
    class="relative w-full h-full overflow-hidden flex flex-col justify-between px-6 pb-6 pt-36 theme-bg text-slate-100"
  >
    <MentalOverloadFx
      v-if="mentalFx"
      :key="mentalFx.key"
      :card="mentalFx.card"
      @done="mentalFx = null"
    />
    <LifeOverloadFx
      v-if="overloadFx"
      :key="overloadFx.key"
      :card="overloadFx.card"
      @done="overloadFx = null"
    />
    <SpearFx v-if="spearFx" :key="spearFx.key" :delay="spearFx.delay" @done="spearFx = null" />
    <CardAddFx
      v-for="item in addedCards"
      :key="item.id"
      :card="item.card"
      :to="item.to"
      :destination="item.destination"
      :delay="item.delay"
      :index="item.index"
      :total="item.total"
    />

    <BattleCheatPanel
      v-if="cheatsEnabled && !readonly"
      :state="state"
      :can-act="canAct"
      :has-relics="hasRelics"
      @action="emit('action', $event)"
    />

    <div class="flex justify-center gap-10">
      <!-- 召唤 / 分裂出的敌人（及分裂掉的本体）死后不留尸体；按演出后的血量判断，死亡动画播完才消失 -->
      <div
        v-for="(enemy, i) in enemies"
        v-show="!(enemy.vanishOnDeath && enemy.hp <= 0)"
        :key="i"
        :data-enemy-index="i"
        :data-untargetable="(enemy.statuses.guarded ?? 0) > 0 || undefined"
        :style="{ order: -(enemy.def.actionPriority ?? 0) }"
      >
        <EnemyView
          :enemy="enemy"
          :intent="intentOf(enemy, i)"
          :splitting="state.phase === 'player' && willSplit(enemy, livingCount)"
          :cards="state.cards"
          :player-statuses="state.player.statuses"
          :player-block="state.player.block"
          :hovered="hoverEnemy === i || aim === i"
        />
        <!-- 随从占据被转化的尸体位置 -->
        <div
          v-for="(m, mi) in minionsAt(i)"
          :key="'m' + mi"
          class="mt-1 text-center text-sm text-emerald-300"
        >
          <Emoji e="🌿" /> 随从 {{ m.hp }}/20
        </div>
      </div>
    </div>

    <div
      v-if="pickMode"
      class="absolute left-1/2 top-[44%] z-20 -translate-x-1/2 px-5 py-2 rounded-lg bg-black/75 text-amber-200 pointer-events-none"
    >
      选择手牌中的一张状态牌消耗（点别处取消）
    </div>

    <!-- 指挥牌：每只存活随从每回合一张，不入任何牌堆 -->
    <div v-if="commandCards.length" class="flex justify-center gap-4 shrink-0">
      <div
        v-for="c in commandCards"
        :key="c.index"
        class="flex items-center gap-2 rounded-lg border border-emerald-400/60 bg-emerald-950/60 px-3 py-1 text-sm"
      >
        <span>指挥 <Emoji e="🌿" />{{ c.hp }}</span>
        <button
          v-for="o in COMMAND_OPTIONS"
          :key="o.choice"
          class="btn-primary"
          :disabled="!canAct || readonly"
          @click="emit('action', { type: 'command', minion: c.index, choice: o.choice })"
        >
          {{ o.label }}
        </button>
      </div>
    </div>

    <!-- 底部行固定高度：左栏、打牌区都不会被内容撑开 -->
    <div class="flex items-end justify-between h-56 shrink-0">
      <div ref="playerEl" class="relative w-48 h-56 shrink-0 space-y-1 rounded-xl">
        <div class="text-sm text-slate-400">回合 {{ state.turn }}</div>
        <div
          ref="blockEl"
          :key="shownBlock"
          class="block-badge"
          :class="shownBlock > 0 ? 'block-badge-on' : 'block-badge-off'"
        >
          <span class="block-icon"><Emoji e="🛡" /></span>
          <span class="block-num">{{ shownBlock }}</span>
        </div>
        <div
          ref="energyEl"
          class="w-16 h-16 rounded-full bg-sky-500 flex items-center justify-center text-2xl font-bold"
        >
          {{ state.player.energy }}/{{ state.player.maxEnergy }}
        </div>
        <!-- 相对左栏绝对定位：贴近手牌底边（手牌下移了 22px，这里留 6px 给层数角标），向上延伸，不占布局高度；高度和列数由 StatusIcons 控制 -->
        <div class="absolute left-[4.75rem] bottom-[18px]">
          <StatusIcons :statuses="state.player.statuses" vertical />
        </div>
        <PileButton
          data-pile="draw"
          kind="draw"
          label="抽牌堆"
          :count="state.drawPile.length"
          @click="openPile = 'draw'"
        />
      </div>

      <HandView
        class="translate-y-[22px]"
        :hand="state.hand"
        :cards="state.cards"
        :state="state"
        :energy="state.player.energy"
        :dragging-index="drag?.active ? drag.index : null"
        :pick-indexes="pickable"
        :player-statuses="state.player.statuses"
        :target-statuses="hoverEnemy !== null ? state.enemies[hoverEnemy]?.statuses : undefined"
        :target-index="hoverEnemy ?? undefined"
        @press="onPress"
      />

      <div class="w-48 flex flex-col items-end gap-2">
        <div class="flex items-center gap-4">
          <PileButton
            data-pile="discard"
            kind="discard"
            label="弃牌堆"
            :count="state.discardPile.length"
            @click="openPile = 'discard'"
          />
          <PileButton
            data-pile="exhaust"
            kind="exhaust"
            label="消耗牌堆"
            :count="state.exhaustPile.length"
            @click="openPile = 'exhaust'"
          />
        </div>
        <button
          class="btn-primary"
          :disabled="!canAct || readonly"
          @click="emit('action', { type: 'endTurn' })"
        >
          结束回合
        </button>
      </div>
    </div>

    <!-- 拖拽指示：敌人牌画箭头，自身牌在越过手牌区上沿后提示可松手 -->
    <svg v-if="drag?.active" class="absolute inset-0 w-full h-full pointer-events-none z-20">
      <template v-if="dragAimsEnemy">
        <AimArrow
          :x1="drag.startX"
          :y1="drag.startY"
          :x2="drag.x"
          :y2="drag.y"
          :color="hoverEnemy !== null ? '#fbbf24' : '#b09c86'"
        />
      </template>
      <text
        v-else
        :x="drag.x"
        :y="drag.y - 20"
        text-anchor="middle"
        :fill="drag.y < HAND_TOP ? '#fbbf24' : '#b09c86'"
        font-size="20"
        font-weight="bold"
      >
        {{ drag.y < HAND_TOP ? '松手打出' : '拖到上方打出' }}
      </text>
    </svg>

    <!-- 受击红色暗角 -->
    <div
      ref="vignette"
      class="absolute inset-0 pointer-events-none z-30 opacity-0"
      style="box-shadow: inset 0 0 140px 40px rgba(239, 68, 68, 0.75)"
    />
    <!-- 飘字与斩击特效 -->

    <BattleFloaters :floaters="floaters" :cards="state.cards" />
    <PendingPicker
      v-if="!readonly"
      :state="state"
      @resolve="(picks) => emit('action', { type: 'resolve', picks })"
    />

    <PileModal
      v-if="pileView"
      :title="pileView.title"
      :pile="pileView.pile"
      :cards="state.cards"
      :evolve-counts="state.evolveCounts"
      :sorted="openPile === 'draw'"
      @close="openPile = null"
    />

    <div
      v-if="lostShown && !readonly"
      class="absolute inset-0 bg-black/70 flex flex-col items-center justify-center gap-6"
    >
      <div class="text-5xl font-bold">战败…</div>
      <button class="btn-primary" @click="emit('continue')">继续</button>
    </div>
  </div>
</template>

<style scoped>
.block-badge {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 4rem;
  height: 4rem;
}
.block-icon,
.block-num {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  line-height: 1;
}
.block-icon {
  font-size: 2.8rem;
}
.block-num {
  font-size: 1.1rem;
  font-weight: 900;
  color: #fff;
  text-shadow:
    0 0 4px #0c4a6e,
    0 0 4px #0c4a6e,
    0 2px 2px rgba(0, 0, 0, 0.8);
}
.block-badge-on {
  filter: drop-shadow(0 0 8px rgba(56, 189, 248, 0.8));
  animation: block-pop 0.4s ease-out;
}
.block-badge-off {
  opacity: 0.35;
  filter: grayscale(1);
}
@keyframes block-pop {
  0% {
    transform: scale(0.8);
  }
  50% {
    transform: scale(1.3);
  }
  100% {
    transform: scale(1);
  }
}

/* 护盾凝聚：盾牌由大缩小定格后淡出，同时两圈冲击环向外扩散 */
</style>
