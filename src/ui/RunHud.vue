<script setup lang="ts">
import PixelFx from './vfx/PixelFx.vue'
import { characterById } from '@/data/characters'
import { characterSprite } from './characterSprites'
import PixelIcon from './pixel/PixelIcon.vue'
import Emoji from '@/ui/Emoji.vue'
import { onBeforeUnmount, ref, watch } from 'vue'
import { potions as potionDefs, relics as relicDefs } from '@/data/items'
import { POTION_RULES, fieldHeal } from '@/engine/potions'
import { relicCounter, relicSpent } from '@/engine/relics'
import { maxPotions } from '@/engine/run'
import { playSfx } from '@/composables/useSfx'
import AimArrow from './AimArrow.vue'
import HoverTip from './HoverTip.vue'

const props = defineProps<{
  character?: string
  hp: number
  maxHp: number
  gold: number
  potions: string[]
  relics: string[]
  /** 遗物计数（战斗中为战斗内的值）*/
  relicState?: Record<string, number>
  /** 战斗中的玩家回合才能使用药水 */
  canUse?: boolean
  /** 是否在战斗界面：战斗外只能使用纯回血药水 */
  inBattle?: boolean
  /** 存活的敌人数：只剩一只时，单击投掷类药水即可直接打出 */
  livingEnemies?: number
  /** 圣痕献祭的能力牌说明，附在圣痕的提示里 */
  stigma?: string
  /** 这一局的种子；传入则显示在右上角 */
  seed?: string
}>()
const emit = defineEmits<{
  use: [index: number, target?: number]
  discard: [index: number]
  aim: [enemy: number | null]
}>()

/** 金币变化动画：数字弹一下，旁边飘出 +N / -N（key 自增以重播） */
const relicPulse = ref<Record<string, number>>({})
watch(
  () => props.relicState,
  (now, before) => {
    if (!now || !before) return
    for (const id of props.relics) {
      if ((now[id] ?? 0) !== (before[id] ?? 0))
        relicPulse.value[id] = (relicPulse.value[id] ?? 0) + 1
    }
  },
)
const goldFx = ref<{ key: number; delta: number } | null>(null)
let goldKey = 0
let goldTimer = 0
watch(
  () => props.gold,
  (now, before) => {
    if (now === before) return
    void playSfx(now > before ? 'run.gold.gain' : 'run.gold.spend')
    goldFx.value = { key: ++goldKey, delta: now - before }
    clearTimeout(goldTimer)
    goldTimer = window.setTimeout(() => (goldFx.value = null), 1000)
  },
)
onBeforeUnmount(() => clearTimeout(goldTimer))

/** 点击药水弹出的「使用 / 丢弃」菜单所指的药水栏下标 */
const menu = ref<number | null>(null)
const menuUsable = (index: number) => {
  const id = props.potions[index]
  if (!id) return false
  if (!props.inBattle) return fieldHeal(id) !== undefined
  return !!props.canUse && !needsAim(index)
}
/** 投掷类药水在多个敌人时必须拖到目标身上，菜单无法指定目标 */
const needsAim = (index: number) =>
  ruleOf(index)?.target === 'enemy' && (props.livingEnemies ?? 0) > 1
const menuUseHint = (index: number) => {
  if (menuUsable(index)) return ''
  if (!props.inBattle) return '只能在战斗中使用'
  return props.canUse && needsAim(index) ? '有多个敌人，请拖到目标身上投掷' : '现在不能使用'
}
function menuUse(index: number) {
  menu.value = null
  emit('use', index)
}
function menuDiscard(index: number) {
  menu.value = null
  emit('discard', index)
}

const copied = ref(false)
async function copySeed() {
  if (!props.seed) return
  try {
    await navigator.clipboard.writeText(props.seed)
    copied.value = true
    setTimeout(() => (copied.value = false), 1500)
  } catch {
    // 剪贴板不可用时忽略，种子仍显示在界面上
  }
}

// ---- 拖拽用药：投掷类拖到敌人身上松手；饮用类单击，或拖到手牌区上沿以上松手 ----
const DRAG_THRESHOLD = 6
/** 手牌区上沿（设计像素），与出牌一致 */
const HAND_TOP = 470

const origin = ref<HTMLElement | null>(null)
const drag = ref<{
  index: number
  startX: number
  startY: number
  pressX: number
  pressY: number
  x: number
  y: number
  active: boolean
} | null>(null)
const aimed = ref<number | null>(null)

const ruleOf = (index: number) => POTION_RULES[props.potions[index] ?? '']
const dragAimsEnemy = () => !!drag.value?.active && ruleOf(drag.value.index)?.target === 'enemy'

/** 舞台被 CSS 整体缩放，屏幕坐标需换算回设计像素 */
function toStage(clientX: number, clientY: number) {
  const el = origin.value
  if (!el) return { x: clientX, y: clientY }
  const rect = el.getBoundingClientRect()
  const k = el.offsetWidth ? rect.width / el.offsetWidth : 1
  return { x: (clientX - rect.left) / k, y: (clientY - rect.top) / k }
}

function enemyUnder(clientX: number, clientY: number): number | null {
  const hit = document.elementFromPoint(clientX, clientY)?.closest('[data-enemy-index]')
  // 被保护的敌人不能被单体药水选中
  return hit && !hit.hasAttribute('data-untargetable')
    ? Number(hit.getAttribute('data-enemy-index'))
    : null
}

function onPress(index: number, e: PointerEvent) {
  if (e.button !== 0 || !props.potions[index]) return
  const slot = (e.currentTarget as HTMLElement).getBoundingClientRect()
  const from = toStage(slot.left + slot.width / 2, slot.top + slot.height / 2)
  const p = toStage(e.clientX, e.clientY)
  drag.value = {
    index,
    startX: from.x,
    startY: from.y,
    pressX: p.x,
    pressY: p.y,
    x: p.x,
    y: p.y,
    active: false,
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onRelease)
  window.addEventListener('pointercancel', stopDrag)
}

function onMove(e: PointerEvent) {
  const d = drag.value
  if (!d) return
  const p = toStage(e.clientX, e.clientY)
  d.x = p.x
  d.y = p.y
  if (props.canUse && !d.active && Math.hypot(p.x - d.pressX, p.y - d.pressY) > DRAG_THRESHOLD)
    d.active = true
  drag.value = { ...d }
  aimed.value = dragAimsEnemy() ? enemyUnder(e.clientX, e.clientY) : null
  emit('aim', aimed.value)
}

function onRelease(e: PointerEvent) {
  const d = drag.value
  stopDrag()
  if (!d) return
  const rule = ruleOf(d.index)
  if (!d.active) {
    menu.value = menu.value === d.index ? null : d.index
    return
  }
  if (!rule) return
  if (rule.target === 'enemy') {
    const target = enemyUnder(e.clientX, e.clientY)
    if (target !== null) emit('use', d.index, target)
  } else if (toStage(e.clientX, e.clientY).y < HAND_TOP) {
    emit('use', d.index)
  }
}

function stopDrag() {
  drag.value = null
  aimed.value = null
  emit('aim', null)
  window.removeEventListener('pointermove', onMove)
  window.removeEventListener('pointerup', onRelease)
  window.removeEventListener('pointercancel', stopDrag)
}

onBeforeUnmount(stopDrag)

const hintOf = (id: string | undefined) => {
  if (!id) return undefined
  if (!props.canUse) return '点击或右键：使用或丢弃'
  return POTION_RULES[id]?.target === 'enemy'
    ? '拖到敌人身上投掷；点击或右键：使用或丢弃'
    : '拖到上方饮用；点击或右键：使用或丢弃'
}
</script>

<template>
  <div
    class="pixel run-hud absolute top-0 left-0 right-0 z-10 flex flex-col pointer-events-none text-sm"
  >
    <div class="flex items-center gap-4 min-w-0 px-4 py-1.5 pointer-events-auto">
      <img
        class="portrait"
        :src="characterSprite(characterById(character).id)"
        :alt="characterById(character).name"
      />
      <span class="stat life" role="img" :aria-label="`生命 ${hp}/${maxHp}`"
        ><PixelIcon name="heart" /> {{ hp }}/{{ maxHp }}</span
      >

      <!-- 药水栏：固定槽位，空槽显示虚线框 -->
      <span class="flex gap-1.5">
        <span v-for="i in maxPotions(relics)" :key="i" class="relative flex">
          <HoverTip
            v-if="potions[i - 1] && potionDefs[potions[i - 1]!]"
            :icon="potionDefs[potions[i - 1]!]!.icon"
            :name="potionDefs[potions[i - 1]!]!.name"
            :text="potionDefs[potions[i - 1]!]!.text"
            :hint="hintOf(potions[i - 1])"
            tag="药水"
            color="#38bdf8"
            align="left"
            :suppress="menu === i - 1"
          >
            <span
              class="flask touch-none"
              :class="[
                canUse ? 'cursor-grab' : 'cursor-pointer',
                drag?.active && drag.index === i - 1 ? 'opacity-40' : '',
              ]"
              @pointerdown="onPress(i - 1, $event)"
              @contextmenu.prevent="menu = menu === i - 1 ? null : i - 1"
              ><Emoji :e="potionDefs[potions[i - 1]!]!.icon"
            /></span>
          </HoverTip>
          <span v-else class="flask empty" />

          <template v-if="menu === i - 1 && potions[i - 1]">
            <div
              class="fixed inset-0"
              @pointerdown="menu = null"
              @contextmenu.prevent="menu = null"
            />
            <div class="menu">
              <button
                class="menu-btn"
                :disabled="!menuUsable(i - 1)"
                :title="menuUseHint(i - 1)"
                @click="menuUse(i - 1)"
              >
                使用
              </button>
              <button class="menu-btn" @click="menuDiscard(i - 1)">丢弃</button>
            </div>
          </template>
        </span>
      </span>

      <span class="stat gold-stat" role="img" :aria-label="`金币 ${gold}`">
        <PixelFx
          v-if="goldFx"
          :key="goldFx.key"
          :fx="goldFx.delta > 0 ? 'ui/coin-collect' : 'pickups/collect-burst'"
          :size="0.85"
          :duration="580"
        />
        <span :key="goldFx?.key ?? 0" :class="goldFx ? 'gold-pop' : ''"
          ><PixelIcon name="coin" /> {{ gold }}</span
        >
        <span
          v-if="goldFx"
          :key="`d${goldFx.key}`"
          class="gold-float"
          :class="goldFx.delta > 0 ? 'text-amber-300' : 'text-rose-300'"
        >
          {{ goldFx.delta > 0 ? '+' : '' }}{{ goldFx.delta }}
        </span>
      </span>

      <slot name="progress" />

      <!-- 右侧：种子，其后是插槽（地图上的牌组按钮）；右侧留出设置按钮的位置 -->
      <div class="ml-auto mr-12 flex items-center gap-4">
        <button
          v-if="seed"
          class="seed"
          :title="copied ? '已复制' : '点击复制种子，分享给朋友即可得到相同的一局'"
          @click="copySeed"
        >
          <span class="text-slate-400">种子</span>
          <b class="select-text">{{ copied ? '已复制' : seed }}</b>
        </button>
        <slot />
      </div>
    </div>

    <div v-if="relics.length" class="divider" aria-hidden="true" />

    <!-- 第二行：遗物 -->
    <div
      v-if="relics.length"
      class="flex flex-wrap items-center gap-x-2 gap-y-1.5 px-4 py-1.5 pointer-events-auto"
    >
      <template v-for="(id, n) in relics" :key="`${id}-${n}`">
        <HoverTip
          v-if="relicDefs[id]"
          :icon="relicDefs[id]!.icon"
          :name="relicDefs[id]!.name"
          :text="relicDefs[id]!.text"
          :extra="id === 'stigma' && stigma ? stigma : ''"
          :lore="relicDefs[id]!.lore"
          tag="遗物"
          align="left"
        >
          <span
            class="text-lg flex-none relic relative"
            :class="{ spent: relicSpent(id, relicState ?? {}) }"
          >
            <PixelFx
              v-if="relicPulse[id]"
              :key="relicPulse[id]"
              fx="pickups/collect-burst"
              :size="0.8"
              :duration="490"
            />
            <Emoji :e="relicDefs[id]!.icon" />
            <span v-if="relicCounter(id, relicState ?? {}) !== undefined" class="relic-count">{{
              relicCounter(id, relicState ?? {})
            }}</span>
          </span>
        </HoverTip>
      </template>
    </div>
    <!-- 舞台原点（用于换算缩放后的坐标） -->
    <div ref="origin" class="fixed inset-0 pointer-events-none" />

    <!-- 拖拽指示：投掷类画瞄准线，饮用类越过手牌区上沿后提示可松手 -->
    <svg v-if="drag?.active" class="fixed inset-0 w-full h-full pointer-events-none z-50">
      <template v-if="dragAimsEnemy()">
        <AimArrow
          :x1="drag.startX"
          :y1="drag.startY"
          :x2="drag.x"
          :y2="drag.y"
          :color="aimed !== null ? '#fbbf24' : '#38bdf8'"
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
        {{ drag.y < HAND_TOP ? '松手饮用' : '拖到上方饮用' }}
      </text>
    </svg>
  </div>
</template>

<style scoped>
/* 拖药水用舞台坐标，顶栏本身不创建 fixed 包含块。 */
.run-hud {
  background: #191620;
  border-bottom: 2px solid var(--bronze);
  box-shadow: 0 3px var(--ink);
}
.portrait,
.flask,
.relic {
  background: var(--abyss);
  border: 2px solid #6c5255;
  box-shadow:
    inset 0 3px var(--ink),
    0 2px var(--ink);
}
.portrait {
  width: 40px;
  height: 40px;
  object-fit: contain;
  border-color: var(--bronze);
}
.flask {
  width: 32px;
  height: 32px;
  display: grid;
  place-items: center;
  font-size: 20px;
  border-color: #639caf;
}
.empty {
  border: 2px dashed #564956;
  box-shadow: none;
}
.stat,
.seed {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 4px 10px;
  font-weight: 700;
  background: var(--abyss);
  color: var(--gold);
  border: 2px solid #503e4a;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.life {
  color: #ffc8ac;
}
.life svg {
  color: #ef6354;
}
.gold-stat {
  position: relative;
}
.gold-stat svg {
  display: inline-block;
  vertical-align: middle;
  margin-right: 4px;
}
.gold-pop {
  display: inline-block;
  animation: gold-pop 0.6s ease-out;
}
.gold-float {
  position: absolute;
  left: 100%;
  top: 50%;
  margin-left: 6px;
  font-weight: 900;
  white-space: nowrap;
  pointer-events: none;
  text-shadow: 0 2px 0 rgba(0, 0, 0, 0.8);
  animation: gold-float 1s ease-out forwards;
}
/* 金币跳动：连跳两下，一下比一下矮 */
@keyframes gold-pop {
  0%,
  100% {
    transform: translateY(0) scale(1);
  }
  20% {
    transform: translateY(-9px) scale(1.25);
    filter: drop-shadow(0 0 8px rgba(251, 191, 36, 0.9));
  }
  40% {
    transform: translateY(0) scale(1);
  }
  60% {
    transform: translateY(-5px) scale(1.12);
  }
  80% {
    transform: translateY(0) scale(1);
  }
}
@keyframes gold-float {
  0% {
    opacity: 0;
    transform: translate(-8px, -50%);
  }
  20% {
    opacity: 1;
    transform: translate(0, -50%);
  }
  100% {
    opacity: 0;
    transform: translate(10px, -50%);
  }
}
.seed {
  font-size: 13px;
  cursor: pointer;
}
.seed b {
  font-family: ui-monospace, Consolas, monospace;
  letter-spacing: 0.15em;
}
.seed:hover {
  border-color: #f59e0b;
}
/* 药水菜单：药水栏正下方 */
.menu {
  position: absolute;
  top: 100%;
  left: 0;
  z-index: 20;
  display: flex;
  flex-direction: column;
  min-width: 5rem;
  margin-top: 0.4rem;
  overflow: hidden;
  background: var(--slate);
  border: 2px solid var(--bronze);
  box-shadow: 4px 4px var(--ink);
}
.menu-btn {
  padding: 0.35rem 1rem;
  text-align: left;
  color: #e2e8f0;
  cursor: pointer;
  background: transparent;
}
.menu-btn:hover:not(:disabled) {
  background: rgba(56, 189, 248, 0.25);
}
.menu-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.divider {
  height: 2px;
  background: #594453;
}
.relic-count {
  position: absolute;
  bottom: -5px;
  right: -5px;
  background: var(--abyss);
  color: var(--gold);
  font-size: 11px;
  line-height: 14px;
  min-width: 16px;
  text-align: center;
  border: 1px solid var(--bronze);
  font-weight: bold;
}
.relic.spent {
  filter: grayscale(1);
  opacity: 0.45;
}
.relic {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 1.9rem;
  height: 1.9rem;
  border-color: var(--bronze);
}
</style>
