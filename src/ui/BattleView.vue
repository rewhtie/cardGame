<script setup lang="ts">

import PixelFx from './vfx/PixelFx.vue'
import StatusAura from './vfx/StatusAura.vue'
import { characterSprite } from './characterSprites'
import { usePixels } from './battle/usePixels'
import Emoji from '@/ui/Emoji.vue'
import { cheatsEnabled } from '@/composables/useGodMode'
import { useStageLayout } from '@/composables/useStageLayout'
import { characterById } from '@/data/characters'
import { willSplit } from '@/engine/effects'
import { describeHandCard } from './handCard'
import AimArrow from './AimArrow.vue'
import CardAddFx from './CardAddFx.vue'
import CardView from './CardView.vue'
import CharacterView from './CharacterView.vue'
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
import { DESIGN_SIZE } from '@/settings/settings'
import type { Action, BattleState } from '@/engine/types'

const props = defineProps<{
  state: BattleState
  /** 职业 id：决定玩家立绘 / 占位符；不传回退到默认职业 */
  character?: string
  readonly?: boolean
  aim?: number | null
  /** 有遗物时顶部状态栏多一行，作弊按钮要相应下移 */
  hasRelics?: boolean
}>()
const emit = defineEmits<{ action: [action: Action]; continue: [] }>()

const cards = () => props.state.cards
const character = computed(() => characterById(props.character))

// 舞台与角色的 DOM 引用：模板里用 ref="..." 绑定，必须声明在本组件
const root = ref<HTMLElement | null>(null)
const playerEl = ref<HTMLElement | null>(null)
const blockEl = ref<HTMLElement | null>(null)
const energyEl = ref<HTMLElement | null>(null)
const vignette = ref<HTMLElement | null>(null)

const fx = useBattleFx({ cards, root, playerEl, blockEl, energyEl, vignette })
const { toStage, floaters, addedCards } = fx

const { HAND_TOP, drag, hoverEnemy, preview, closePreview, pickMode, pickable, dragAimsEnemy, onPress, livingCount } =
  useCardDrag({
    state: () => props.state,
    readonly: () => !!props.readonly,
    toStage,
    emit: (action) => emit('action', action),
  })

/** 手机横屏的紧凑画布：战斗里要收紧顶栏让位、站位间距，见下方模板与样式 */
const { compact, designHeight } = useStageLayout()

/**
 * 画布真的被压矮了才收紧间距。
 * 平板横屏也会命中紧凑模式，但那里 720 装得下，designHeight 仍是 720，不该白白收紧。
 */
const tight = computed(() => compact.value && designHeight.value < DESIGN_SIZE.height)

/** 舞台底部给铭牌的预留：紧凑模式少留一点，把高度还给立绘 */
const plateGap = computed(() => {
  if (tight.value) return commandCards.value.length ? '56px' : '84px'
  return commandCards.value.length ? '60px' : '100px'
})

/** 长按预览的牌：与手牌渲染共用 describeHandCard，卡面数字完全一致 */
const previewItem = computed(() => {
  const p = preview.value
  if (!p) return null
  const id = props.state.hand[p.index]
  const card = id ? props.state.cards[id] : undefined
  if (!id || !card) return null
  return describeHandCard({
    state: props.state,
    card,
    index: p.index,
    handId: id,
    energy: props.state.player.energy,
  })
})
/** 预览牌按画布高度放大：卡面 208px 高，目标占视口 70%，夹在 1.8–3 倍之间 */
const previewScale = computed(() =>
  Math.min(3, Math.max(1.8, (designHeight.value * 0.7) / 208)),
)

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
const pixels = usePixels(fx, () => props.state, () => character.value.id, () => enemies.value)
const { bursts, backdrop } = pixels
const { mentalFx, overloadFx, spearFx, resetCinema } = useBattleCinema({ cards, fx, pixels })
const shownBlock = computed(() => props.state.player.block + lag.playerBlock)
const playerHp = computed(() => Math.max(0, props.state.player.hp + lag.playerHp))

/** 错峰站位：相邻两只怪物整列错开一档高度，血条才不会连成一条线。
 *  抬太高会顶到状态栏（舞台留给立绘的余量只有 30 出头），所以取 32px。 */
const STAGGER_PX = 32
/** 视觉顺序：order 取 -actionPriority，数值越大越靠左，错峰按这个顺序交替取 */
const rankOf = computed(() => {
  const order = props.state.enemies
    .map((e, i) => ({ i, p: e.def.actionPriority ?? 0 }))
    .sort((a, b) => b.p - a.p || a.i - b.i)
  const rank = new Map<number, number>()
  order.forEach((x, k) => rank.set(x.i, k))
  return rank
})
/** 第 i 只敌人往上抬多少：奇数位抬一档，偶数位留在原地（正数 = 抬高，用 margin-bottom 顶起来） */
const staggerOf = (i: number) => ((rankOf.value.get(i) ?? i) % 2 ? STAGGER_PX : 0)
/** 视觉最左那一列不加左外边距，其余列靠 margin-left 依次排开（负值就是互相叠压） */
const isLeftmost = (i: number) => (rankOf.value.get(i) ?? i) === 0

/**
 * 怪物区：最多占屏幕 55%（1280 × 0.55 = 704px）。幽灵分裂成 6 只幽魂时，
 * 单列 208 的步距会把整排顶到角色身上，所以列间距允许压成负数——模型左右叠在一起成一簇，
 * 全部收在右侧这一块里。叠放不看间距、只看层级：铭牌（血条 / buff）压在模型下层，
 * 悬浮或拖拽瞄准的那一列整列抬到最上层（见 .enemy-slot），被压住的内容悬浮一下就能读全。
 */
const ENEMY_AREA_W = 704
const ENEMY_COL_W = 160
const ENEMY_GAP_W = 48
const ENEMY_PLATE_W = 192
const enemyLayout = computed(() => {
  // 按真正还站在场上的列数算：分裂出的幽魂死掉直接消失，不该继续按 6 只的密度叠着
  const n = Math.max(
    1,
    enemies.value.filter((e) => !(e.vanishOnDeath && e.hp <= 0)).length,
  )
  // 放得下就用正常间距；放不下就摊薄成负间距，总宽恒为 704
  const gap = n > 1 ? Math.min(ENEMY_GAP_W, (ENEMY_AREA_W - n * ENEMY_COL_W) / (n - 1)) : 0
  // 铭牌跟着列距走：间距宽时给满 192，列被压扁时收到列宽 160，不会比模型还宽
  return { gap, plate: Math.min(ENEMY_PLATE_W, Math.max(ENEMY_COL_W, ENEMY_COL_W + gap)) }
})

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
    class="relative w-full h-full overflow-hidden flex flex-col px-6 pb-6 theme-bg text-slate-100"
    :class="tight ? 'pt-32' : 'pt-36'"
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

    <div v-if="backdrop" :key="backdrop.key" class="absolute inset-0 pointer-events-none opacity-35" aria-hidden="true">
      <PixelFx :fx="backdrop.id" full ambient :duration="backdrop.duration" @done="backdrop = undefined" />
    </div>

    <!-- 2D 横版舞台：玩家顶到左边、怪物顶到右边，中间留出对峙的空当，双方脚落在同一条线上；
         铭牌绝对定位在模型下方，不参与高度。
         底部预留 `--plate-gap` 给铭牌用：留太多，怪物一列（意图 + 立绘）会从舞台顶部溢到状态栏下面。
         有指挥牌时舞台被压低，预留同步缩短，怪物意图才始终停在状态栏下方 -->
    <div
      class="stage relative flex-1 min-h-0 flex items-end justify-between gap-8 px-20"
      :style="{ '--plate-gap': plateGap, '--plate-lift': tight ? '1rem' : '2.25rem' }"
    >

      <div class="fighter shrink-0">
        <div ref="playerEl" class="relative">
          <StatusAura v-if="playerHp>0" :statuses="state.player.statuses" :actor="characterSprite(character.id)" />
          <CharacterView :id="character.id" :name="character.name" :icon="character.icon" />
        </div>
        <div class="fighter-plate w-48">
          <div class="flex items-center justify-between gap-2 text-sm">
            <span class="font-bold">{{ character.name }}</span>
            <span class="whitespace-nowrap"
              ><Emoji e="❤" /> {{ playerHp }}/{{ state.player.maxHp }}</span
            >
          </div>
          <div class="relative w-full h-2.5">
            <div class="w-full h-full bg-slate-700 rounded overflow-hidden">
              <div
                class="h-full transition-[width] duration-300"
                :class="shownBlock > 0 ? 'bg-sky-400' : 'bg-red-500'"
                :style="{ width: `${(playerHp / Math.max(1, state.player.maxHp)) * 100}%` }"
              />
            </div>
            <!-- 护盾与敌人同款：挂在血条右侧；空格挡时只隐去，节点保留给格挡特效做锚点。
                 外圈负责垂直居中，内圈接特效的 transform（glow 会覆盖 transform，两个职责必须分开） -->
            <div class="absolute left-full -ml-3 top-1/2 -translate-y-1/2">
              <div
                ref="blockEl"
                class="relative w-10 h-10 drop-shadow-[0_0_6px_rgba(56,189,248,0.8)] transition-opacity duration-150"
                :class="shownBlock > 0 ? 'opacity-100' : 'opacity-0 pointer-events-none'"
              >
                <span class="absolute inset-0 flex items-center justify-center text-4xl leading-none"
                  ><Emoji e="🛡"
                /></span>
                <span
                  class="absolute inset-0 flex items-center justify-center text-xs leading-none font-black text-white [text-shadow:0_0_4px_#0c4a6e,0_0_4px_#0c4a6e]"
                  style="top: 9px"
                  >{{ shownBlock }}</span
                >
              </div>
            </div>
          </div>
          <StatusIcons :statuses="state.player.statuses" />
        </div>
      </div>

      <!-- 怪物一列靠右站：最多占 55%（44rem）屏幕宽，数量多时列距压成负值、模型直接叠成一簇，
           不越过中线压到角色身上；相邻两列整列上下错开一档，血条才不会连成一条线。
           叠放的可读性交给层级：铭牌在模型下面，悬浮 / 瞄准的那一列整列抬到最上层 -->
      <div class="flex items-end justify-end min-w-0" :style="{ maxWidth: '44rem' }">
        <!-- 召唤 / 分裂出的敌人（及分裂掉的本体）死后不留尸体；按演出后的血量判断，死亡动画播完才消失 -->
        <div
          v-for="(enemy, i) in enemies"
          v-show="!(enemy.vanishOnDeath && enemy.hp <= 0)"
          :key="i"
          class="enemy-slot shrink-0"
          :class="{ raised: hoverEnemy === i || aim === i }"
          :data-enemy-index="i"
          :data-untargetable="(enemy.statuses.guarded ?? 0) > 0 || undefined"
          :style="{
            order: -(enemy.def.actionPriority ?? 0),
            width: `${ENEMY_COL_W}px`,
            '--plate-w': `${enemyLayout.plate}px`,
            marginLeft: isLeftmost(i) ? '0px' : `${enemyLayout.gap}px`,
            /* 错峰用 margin-bottom 而不是 transform：transform 会生成层叠上下文，
               整列的层级就被关在自己里面，没法做到「我的模型压你的铭牌」 */
            marginBottom: `${staggerOf(i)}px`,
          }"
        >
          <EnemyView
            :enemy="enemy"
            :intent="intentOf(enemy, i)"
            :splitting="state.phase === 'player' && willSplit(enemy, livingCount)"
            :cards="state.cards"
            :player-statuses="state.player.statuses"
            :player-block="state.player.block"
            :hovered="hoverEnemy === i || aim === i"
            :minions="minionsAt(i)"
          />
        </div>
      </div>
    </div>

    <div
      v-if="pickMode"
      class="absolute left-1/2 top-[44%] z-20 -translate-x-1/2 px-5 py-2 rounded-lg bg-black/75 text-amber-200 pointer-events-none"
    >
      选择手牌中的一张状态牌消耗（点别处取消）
    </div>

    <!-- 指挥牌：每只存活随从每回合一张，不入任何牌堆（舞台的 --plate-gap 会跟着它缩短） -->
    <div v-if="commandCards.length" class="flex justify-center gap-4 shrink-0">
      <div
        v-for="c in commandCards"
        :key="c.index"
        class="flex items-center gap-2 rounded-lg border border-emerald-400/60 bg-emerald-950/95 px-3 py-1 text-sm shadow-lg pointer-events-auto"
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

    <!-- 底部行固定高度 = 手牌收起时露出的高度：手牌往下沉一半、悬浮才升起，舞台因此多出 112px -->
    <div class="flex items-end justify-between h-28 shrink-0">
      <!-- 左下角：回合 / 能量 / 抽牌堆（间距用 gap-1 才能正好塞进 112px） -->
      <div class="w-40 shrink-0 flex flex-col items-start gap-1">
        <div class="text-sm text-slate-400">回合 {{ state.turn }}</div>
        <!-- 能量只留数字：横条没必要，回能飘字仍以这块为落点 -->
        <div ref="energyEl" class="flex items-center gap-2 text-lg font-bold text-amber-300">
          <Emoji e="⚡" />
          <span class="energy-num">{{ state.player.energy }}/{{ state.player.maxEnergy }}</span>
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

      <div class="w-40 shrink-0 flex flex-col items-end gap-2">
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

    <!-- 长按放大预览：手机上没法悬浮，按住手牌 420ms 摊开放大，点任意处关闭。
         铺满整屏并吃掉点击，关闭预览的那一下不会误打到手牌 -->
    <div
      v-if="previewItem"
      class="absolute inset-0 z-40 flex items-center justify-center bg-black/80"
      @pointerdown.stop="closePreview"
    >
      <div :style="{ transform: `scale(${previewScale})` }">
        <CardView
          :card="previewItem.card"
          :playable="previewItem.playable"
          :cost="previewItem.cost"
          :progress="previewItem.progress"
          :statuses="state.player.statuses"
          :damages="previewItem.damages"
        />
      </div>
      <div class="absolute bottom-6 left-1/2 -translate-x-1/2 text-sm text-slate-400">
        点击任意处关闭
      </div>
    </div>

    <!-- 受击红色暗角 -->
    <div
      ref="vignette"
      class="absolute inset-0 pointer-events-none z-30 opacity-0"
      style="box-shadow: inset 0 0 140px 40px rgba(239, 68, 68, 0.75)"
    />
    <!-- 飘字与斩击特效 -->

    <div v-for="b in bursts" :key="b.key" class="pixel-impact" :style="{left:b.x+'px',top:b.y+'px','--dx':b.dx+'px','--dy':b.dy+'px',animationDuration:b.duration+'ms'}">
      <PixelFx impact :fx="b.fx" :actor="b.actor" :flip="b.flip" :size="b.size" :duration="b.duration" @done="pixels.remove(b.key)" />
    </div>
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
      <PixelFx fx="spawn/soul-rise" :actor="characterSprite(character.id)" style="top: 30%" />
      <div class="text-5xl font-bold">战败…</div>
      <button class="btn-primary" @click="emit('continue')">继续</button>
    </div>
  </div>
</template>

<style scoped>
/* 舞台：底部预留铭牌高度（--plate-gap 由模板按有没有指挥牌给出）；
   再垫一道 --plate-lift（普通 2.25rem，手机紧凑 1rem），让人物 / 怪物离手牌远一点，铭牌和 buff 说明不贴着手牌。
   isolation: isolate 把舞台内各列的层级关在舞台里：抬起的怪物列压不过手牌，也压不过飘字 */
.stage {
  padding-bottom: calc(var(--plate-gap, 100px) + var(--plate-lift, 2.25rem));
  isolation: isolate;
}

/* 怪物列：默认整列处在基础层，模型压在铭牌之上（EnemyView 里模型 z-10、铭牌 z-0），
   所以叠放时邻居的立绘会盖住血条；悬浮 / 拖拽瞄准时整列抬到最上层，铭牌重新露出来。
   只改层级不改位置，指针不会因为抬起而滑到别的列，悬浮不会来回闪 */
.enemy-slot {
  transition: margin 0.5s;
}
.enemy-slot:hover,
.enemy-slot.raised {
  position: relative;
  z-index: 20;
}

/* 站位：模型参与布局，铭牌绝对定位挂在模型正下方，不占高度 */
.fighter {
  position: relative;
}
.fighter-plate {
  position: absolute;
  top: 100%;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.energy-num {
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.02em;
}
</style>
<style scoped>
.pixel-impact{position:absolute;pointer-events:none;z-index:14;width:420px;height:156px;margin:-78px 0 0 -210px;overflow:hidden;mask-image:linear-gradient(transparent,#000 12%,#000 86%,transparent);animation:pixel-travel linear both}
@keyframes pixel-travel{from{translate:var(--dx) var(--dy)}to{translate:0 0}}
</style>
