<script setup lang="ts">
import Emoji from '@/ui/Emoji.vue'
import { cheatsEnabled } from '@/composables/useGodMode'
import { willSplit } from '@/engine/effects'
import AimArrow from './AimArrow.vue'
import CardView from './CardView.vue'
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
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { clearFxHandler, fxBatch, fxReset, fxTimes, lag, setFxCards, setFxHandler, whenFxIdle } from '@/composables/useFx'
import { playSfx, playSwordArraySfx } from '@/composables/useSfx'
import { playLifeOverloadMusic, stopLifeOverloadMusic } from '@/composables/useMusic'
import { potions as potionDefs } from '@/data/items'
import { rawId } from '@/engine/enchant'
import { currentIntent, intentIndexAt } from '@/engine/intents'
import { cardPlayBlock } from '@/engine/cardRules'
import { BUFFS, DEBUFFS, statusById } from '@/engine/statuses'
import type { Action, BattleState, CardDef, GameEvent, Side } from '@/engine/types'

const props = defineProps<{
  state: BattleState
  readonly?: boolean
  aim?: number | null
  /** 有遗物时顶部状态栏多一行，作弊按钮要相应下移 */
  hasRelics?: boolean
}>()
const emit = defineEmits<{ action: [action: Action]; continue: [] }>()

const mentalFx = ref<{ key: number; card: CardDef } | null>(null)
const overloadFx = ref<{ key: number; card: CardDef } | null>(null)
let overloadKey = 0
const spearFx = ref<{ key: number; delay: number } | null>(null)
let spearKey = 0
watch(fxBatch, (b) => {
  const times = fxTimes(b.events)
  const i = b.events.findIndex((e) => e.type === 'cardPlayed' && e.cardId === 'legendSpear')
  if (i < 0) return
  spearFx.value = { key: ++spearKey, delay: times[i] ?? 0 }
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

/** 作弊加状态：target 为 'player' 或敌人下标 */
const cheatOpen = ref(false)
const cheatStatusId = ref(BUFFS[0]?.id ?? '')
const cheatTarget = ref<'player' | number>('player')
const cheatStacks = ref(1)
const CHEAT_STACK_PRESETS = [-99, -1, 1, 3, 5, 10]
const cheatBtn =
  'px-2.5 py-1 rounded-md border border-red-400/30 bg-red-900/70 hover:bg-red-700 text-xs text-red-50 shadow transition-colors disabled:(opacity-40 cursor-not-allowed hover:bg-red-900/70)'
const cheatField =
  'flex-1 min-w-0 h-7 rounded-md border border-slate-600 px-2 text-xs outline-none focus:border-red-400'
// 原生控件的文字色用内联样式强制指定，避免被浏览器默认的黑字覆盖
const cheatFieldStyle = { color: '#f1e9dc', backgroundColor: '#2d2420', colorScheme: 'dark' }
function applyCheatStatus() {
  const stacks = Math.trunc(Number(cheatStacks.value))
  if (!cheatStatusId.value || !stacks) return
  const t = cheatTarget.value
  emit('action', {
    type: 'cheatStatus',
    side: t === 'player' ? 'player' : 'enemy',
    enemyIndex: t === 'player' ? 0 : t,
    status: cheatStatusId.value,
    stacks,
  })
}

const isOver = computed(() => props.state.phase === 'won' || props.state.phase === 'lost')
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
    stopLifeOverloadMusic()
    if (phase === 'won' && !props.readonly) emit('continue')
    else if (phase === 'lost') lostShown.value = true
  },
  { immediate: true },
)

const livingCount = computed(() => props.state.enemies.filter((e) => e.hp > 0).length)

function intentOf(enemy: BattleState['enemies'][number], enemyIndex: number) {
  return lag.intentPreview[enemyIndex] ?? currentIntent(enemy, enemies.value) ?? null
}

// ---- 拖拽出牌：把卡牌拖到敌人身上打出；自身牌拖到手牌区以上松手即可 ----
const DRAG_THRESHOLD = 6
/** 手牌区上沿（设计像素）；松手位置高于此线，自身牌才会打出 */
const HAND_TOP = 470

const root = ref<HTMLElement | null>(null)
const drag = ref<{
  index: number
  startX: number
  startY: number
  x: number
  y: number
  active: boolean
} | null>(null)
const hoverEnemy = ref<number | null>(null)

/** 选牌模式：打出「消耗手牌中状态牌」的牌后，等玩家点一张状态牌；点别处取消 */
const pickMode = ref<{ handIndex: number } | null>(null)
const needsPick = (cardId: string | undefined) =>
  !!cardId && !!props.state.cards[cardId]?.effects.some((e) => e.type === 'exhaustStatusCard')
const pickable = computed(() => {
  const m = pickMode.value
  if (!m) return []
  return props.state.hand.flatMap((id, i) =>
    i !== m.handIndex && props.state.cards[id]?.rarity === 'status' ? [i] : [],
  )
})
/** 出牌；需要选状态牌的牌先进入选牌模式，手里没有状态牌就打不出 */
function playOrPick(handIndex: number, target?: number) {
  if (needsPick(props.state.hand[handIndex])) {
    const has = props.state.hand.some((id, i) => i !== handIndex && props.state.cards[id]?.rarity === 'status')
    if (has) pickMode.value = { handIndex }
    return
  }
  emit('action', { type: 'playCard', handIndex, ...(target !== undefined && { target }) })
}
watch(
  () => props.state.hand,
  () => (pickMode.value = null),
)

const dragCard = computed(() =>
  drag.value ? props.state.cards[props.state.hand[drag.value.index] ?? ''] : undefined,
)
const dragAimsEnemy = computed(() => drag.value?.active && dragCard.value?.target === 'enemy')

/** 舞台被 CSS 整体缩放，屏幕坐标需换算回设计像素 */
function toStage(clientX: number, clientY: number) {
  const el = root.value
  if (!el) return { x: clientX, y: clientY }
  const rect = el.getBoundingClientRect()
  const k = el.offsetWidth ? rect.width / el.offsetWidth : 1
  return { x: (clientX - rect.left) / k, y: (clientY - rect.top) / k }
}

function enemyUnder(clientX: number, clientY: number): number | null {
  const hit = document.elementFromPoint(clientX, clientY)?.closest('[data-enemy-index]')
  if (!hit) return null
  const i = Number(hit.getAttribute('data-enemy-index'))
  const enemy = props.state.enemies[i]
  // 被保护的敌人不能被单体牌选中
  return enemy && enemy.hp > 0 && !((enemy.statuses.guarded ?? 0) > 0) ? i : null
}

function onPress(index: number, e: PointerEvent) {
  if (props.readonly || isOver.value || props.state.phase !== 'player' || props.state.pending) return
  if (pickMode.value) {
    const m = pickMode.value
    pickMode.value = null
    if (pickable.value.includes(index)) emit('action', { type: 'playCard', handIndex: m.handIndex, pick: index })
    return
  }
  const card = props.state.cards[props.state.hand[index] ?? '']
  if (!card || cardPlayBlock(props.state, card)) return
  const p = toStage(e.clientX, e.clientY)
  drag.value = { index, startX: p.x, startY: p.y, x: p.x, y: p.y, active: false }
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
  if (!d.active && Math.hypot(p.x - d.startX, p.y - d.startY) > DRAG_THRESHOLD) d.active = true
  hoverEnemy.value = d.active ? enemyUnder(e.clientX, e.clientY) : null
  drag.value = { ...d }
}

function onRelease(e: PointerEvent) {
  const d = drag.value
  stopDrag()
  if (!d) return
  const card = props.state.cards[props.state.hand[d.index] ?? '']
  if (!card) return

  if (!d.active) {
    // 单击：不需要选目标时直接打出（自身牌，或只剩一只敌人）
    if (card.target !== 'enemy' || livingCount.value <= 1) playOrPick(d.index)
    return
  }

  if (card.target === 'enemy') {
    const target = enemyUnder(e.clientX, e.clientY)
    if (target !== null) playOrPick(d.index, target)
  } else if (toStage(e.clientX, e.clientY).y < HAND_TOP) {
    playOrPick(d.index)
  }
}

function stopDrag() {
  drag.value = null
  hoverEnemy.value = null
  window.removeEventListener('pointermove', onMove)
  window.removeEventListener('pointerup', onRelease)
  window.removeEventListener('pointercancel', stopDrag)
}

onBeforeUnmount(stopDrag)

// ---- 战斗动画：引擎事件 -> 纯视觉效果（状态已立即更新，这里只叠加表现） ----
/** 剑阵里一把剑的随机参数：角度单位度，时间单位秒，长度单位像素 */
interface SwordSpec {
  left: number
  dx: number
  angle: number
  fromAngle: number
  delay: number
  dur: number
  sink: number
  turns: number
}
interface Floater {
  id: number
  kind: 'text' | 'slash' | 'healRing' | 'shield' | 'roar' | 'swords' | 'flask' | 'splash' | 'pileFly'
  /** pileFly：飞向牌堆的那张牌 */
  cardId?: string
  swords?: SwordSpec[]
  /** flask：飞行的位移（设计像素）与飞行时长（秒）；icon 为瓶身图标 */
  dx?: number
  dy?: number
  /** flask：抛物线顶点比直线中点高出的像素 */
  arc?: number
  dur?: number
  icon?: string
  x: number
  y: number
  text?: string
  cls?: string
}
const floaters = ref<Floater[]>([])
const addedCards = ref<{
  id: number
  card: CardDef
  to: 'draw' | 'discard'
  destination: { x: number; y: number }
  delay: number
  index: number
  total: number
}[]>([])
const playerEl = ref<HTMLElement | null>(null)
const blockEl = ref<HTMLElement | null>(null)
const energyEl = ref<HTMLElement | null>(null)
const vignette = ref<HTMLElement | null>(null)
let floaterId = 0
const timers = new Set<number>()

function later(ms: number, fn: () => void) {
  if (ms <= 0) return fn()
  const t = window.setTimeout(() => {
    timers.delete(t)
    fn()
  }, ms)
  timers.add(t)
}

function spriteOf(side: Side, enemyIndex = 0): HTMLElement | null {
  if (side === 'player') return playerEl.value
  return root.value?.querySelector(`[data-enemy-index="${enemyIndex}"] [data-fx="sprite"]`) ?? null
}

function addFloater(item: Floater, ttl: number) {
  floaters.value.push(item)
  later(ttl, () => (floaters.value = floaters.value.filter((f) => f !== item)))
}

function float(el: HTMLElement | null, text: string, cls: string) {
  if (!el) return
  const r = el.getBoundingClientRect()
  const p = toStage(r.left + r.width / 2, r.top + r.height / 3)
  const x = p.x + (Math.random() - 0.5) * 36
  addFloater({ id: ++floaterId, kind: 'text', x, y: p.y, text, cls }, 1100)
}

/** 获得防御：蓝色护盾在目标身上凝聚，伴随扩散的冲击环 */
function shieldUp(el: HTMLElement | null, cls?: string) {
  if (!el) return
  const r = el.getBoundingClientRect()
  const p = toStage(r.left + r.width / 2, r.top + r.height / 2)
  addFloater({ id: ++floaterId, kind: 'shield', x: p.x, y: p.y, cls }, 900)
}

/** 治疗粒子：以目标为中心向上飘散的绿色光柱 */
function healRing(el: HTMLElement | null) {
  if (!el) return
  const r = el.getBoundingClientRect()
  const p = toStage(r.left + r.width / 2, r.top + r.height / 2)
  addFloater({ id: ++floaterId, kind: 'healRing', x: p.x, y: p.y }, 1000)
}

/** 怒吼：白色气息从怪物周围向外扩散 */
function roarAura(el: HTMLElement | null) {
  if (!el) return
  const r = el.getBoundingClientRect()
  const p = toStage(r.left + r.width / 2, r.top + r.height / 2)
  addFloater({ id: ++floaterId, kind: 'roar', x: p.x, y: p.y }, 1000)
}

/** 牌飞向弃牌堆 / 消耗牌堆：从手牌区出发，缩小并飞进对应按钮 */
function flyToPile(cardId: string, pile: 'discard' | 'exhaust') {
  const from = root.value?.querySelector<HTMLElement>('[data-hand-root]')
  const to = root.value?.querySelector<HTMLElement>(`[data-pile="${pile}"]`)
  if (!from || !to || !props.state.cards[cardId]) return
  const a = from.getBoundingClientRect()
  const b = to.getBoundingClientRect()
  const p = toStage(a.left + a.width / 2 + (Math.random() - 0.5) * 240, a.top + a.height / 2)
  const q = toStage(b.left + b.width / 2, b.top + b.height / 2)
  addFloater({ id: ++floaterId, kind: 'pileFly', x: p.x, y: p.y, dx: q.x - p.x, dy: q.y - p.y, cardId, cls: pile }, 700)
}

const SWORD_COUNT = 8

/**
 * 剑阵：六把剑从屏幕上方呈扇形落下、剑尖插进敌人脚下的那条线，
 * 横向把整个舞台平分，与敌人数量无关；插定后停一会儿再淡出
 */
function swordArray() {
  const stage = root.value
  if (!stage) return
  const feet = [...stage.querySelectorAll<HTMLElement>('[data-enemy-index] [data-fx="sprite"]')].map(
    (el) => toStage(0, el.getBoundingClientRect().bottom).y,
  )
  const y = feet.length ? Math.max(...feet) : stage.offsetHeight * 0.55
  const width = stage.offsetWidth
  const rnd = (a: number, b: number) => a + Math.random() * (b - a)
  // 每把剑的下落时机、速度、插入角度（±10°）和深浅都随机，插入顺序也是乱的
  const swords: SwordSpec[] = Array.from({ length: SWORD_COUNT }, (_, i) => {
    const k = i - (SWORD_COUNT - 1) / 2
    const angle = rnd(-10, 10)
    return {
      left: ((i + 0.5) / SWORD_COUNT) * width,
      dx: -k * (width / SWORD_COUNT) * rnd(0.4, 0.9),
      angle,
      fromAngle: angle - k * rnd(8, 16),
      delay: rnd(0, 0.25),
      dur: rnd(0.22, 0.32),
      sink: rnd(-6, 12),
      turns: Math.round(rnd(2, 4)),
    }
  })
  addFloater({ id: ++floaterId, kind: 'swords', x: width, y, swords }, SWORD_SHOW_MS)
  void playSwordArraySfx(
    swords.map((s) => ({ at: s.delay, land: s.dur, pan: (s.left / width) * 2 - 1 })),
  )
}

const SWORD_SHOW_MS = 1400

const FLASK_FLIGHT_MS = 560
const SPLASH_COLOR: Record<string, string> = {
  firePotion: '#fb923c',
  poisonPotion: '#4ade80',
  weakPotion: '#a78bfa',
  fearPotion: '#f472b6',
  healPotion: '#4ade80',
  elixirPotion: '#4ade80',
  regenPotion: '#4ade80',
  guardPotion: '#38bdf8',
  fortressPotion: '#38bdf8',
  energyPotion: '#facc15',
}

/** 投掷药水：药瓶从玩家身上划弧飞向目标（敌人；对自己用则落进费用区域），命中处炸开一团药液；飞行演完才兑现，随后的伤害 / 状态才落地 */
function throwPotion(potionId: string, enemyIndex?: number) {
  const from = spriteOf('player')
  const to = enemyIndex === undefined ? energyEl.value : spriteOf('enemy', enemyIndex)
  if (!from || !to) return
  const a = from.getBoundingClientRect()
  const b = to.getBoundingClientRect()
  const p0 = toStage(a.left + a.width / 2, a.top + a.height / 3)
  const p1 = toStage(b.left + b.width / 2, b.top + b.height / 2)
  addFloater(
    {
      id: ++floaterId,
      kind: 'flask',
      x: p0.x,
      y: p0.y,
      dx: p1.x - p0.x,
      dy: p1.y - p0.y,
      arc: 200 + Math.abs(p1.x - p0.x) * 0.2,
      dur: FLASK_FLIGHT_MS / 1000,
      icon: potionDefs[potionId]?.icon ?? '🧪',
    },
    FLASK_FLIGHT_MS,
  )
  return new Promise((resolve) =>
    later(FLASK_FLIGHT_MS, () => {
      addFloater(
        { id: ++floaterId, kind: 'splash', x: p1.x, y: p1.y, cls: SPLASH_COLOR[potionId] ?? '#e5e7eb' },
        700,
      )
      resolve(undefined)
    }),
  )
}

/** 蓄力完成的怒吼：体型微微胀大再复原，身形高亮闪一下 */
function roar(el: HTMLElement | null) {
  roarAura(el)
  return animate(
    el,
    [
      { transform: 'scale(1)', filter: 'brightness(1)' },
      { transform: 'scale(1.1)', filter: 'brightness(2.2)', offset: 0.35 },
      { transform: 'scale(1.1)', filter: 'brightness(1.3)', offset: 0.6 },
      { transform: 'scale(1)', filter: 'brightness(1)' },
    ],
    { duration: 700, easing: 'ease-in-out' },
  )
}

function slash(el: HTMLElement | null) {
  if (!el) return
  const r = el.getBoundingClientRect()
  const p = toStage(r.left + r.width / 2, r.top + r.height / 2)
  addFloater({ id: ++floaterId, kind: 'slash', x: p.x, y: p.y }, 360)
}

const SHAKE = [0, -14, 12, -8, 5, 0]
const HIT_FLASH = 'brightness(1.9) sepia(1) saturate(6) hue-rotate(-50deg)'

const GLOW = {
  block: 'rgba(56,189,248,.7)',
  heal: 'rgba(74,222,128,.7)',
  poison: 'rgba(74,222,128,.8)',
  energy: 'rgba(250,204,21,.9)',
  buff: 'rgba(250,204,21,.7)',
  debuff: 'rgba(192,132,252,.7)',
  enemyAct: 'rgba(167,139,250,.7)',
  cardHurt: 'rgba(239,68,68,.7)',
  cardAdd: 'rgba(148,163,184,.7)',
} as const

/** 播放动画并在演完时兑现；被取消 / 元素已移除也算演完，不能卡住演出队列 */
function animate(el: HTMLElement | null, keyframes: Keyframe[], options: KeyframeAnimationOptions) {
  const a = el?.animate(keyframes, options)
  return a ? a.finished.then(() => a, () => a) : Promise.resolve(undefined)
}

const hitReact = (el: HTMLElement | null) =>
  animate(
    el,
    SHAKE.map((x, i) => ({
      transform: `translateX(${x}px)`,
      filter: i === 1 || i === 2 ? HIT_FLASH : 'none',
    })),
    { duration: 340, easing: 'ease-out' },
  )

const glow = (el: HTMLElement | null, color: string) =>
  animate(
    el,
    [
      { transform: 'scale(1)', boxShadow: `0 0 0 0 ${color}` },
      { transform: 'scale(1.12)', boxShadow: `0 0 36px 10px ${color}`, offset: 0.4 },
      { transform: 'scale(1)', boxShadow: `0 0 0 0 ${color}` },
    ],
    { duration: 420, easing: 'ease-out' },
  )

/** 冲撞分两段：下压段演完才算"打到了"（队列在此处放行受击），回弹段不阻塞队列 */
async function lunge(el: HTMLElement | null) {
  const pressed = 'translateY(70px) scale(1.22)'
  const down = await animate(
    el,
    [
      { transform: 'translateY(0) scale(1)' },
      { transform: 'translateY(-14px) scale(0.94)', offset: 0.35 },
      { transform: pressed },
    ],
    { duration: 230, easing: 'cubic-bezier(.3,.7,.4,1)', fill: 'forwards' },
  )
  // 回弹结束后撤掉下压段的 forwards，否则敌人会一直停在压下去的位置
  void animate(el, [{ transform: pressed }, { transform: 'translateY(0) scale(1)' }], {
    duration: 190,
    easing: 'ease-out',
  }).then(() => down?.cancel())
}

function screenHit(big: boolean) {
  const amp = big ? 12 : 6
  root.value?.animate(
    [
      { transform: 'translate(0,0)' },
      { transform: `translate(${-amp}px,${amp / 2}px)` },
      { transform: `translate(${amp}px,${-amp / 2}px)` },
      { transform: `translate(${-amp / 2}px,0)` },
      { transform: 'translate(0,0)' },
    ],
    { duration: 300 },
  )
  vignette.value?.animate([{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 0 }], {
    duration: 520,
  })
}

type Ev<T extends GameEvent['type']> = Extract<GameEvent, { type: T }>
type PlayCtx = { prev?: GameEvent }

const statusTone = (kind?: string) => (kind === 'buff' ? 'buff' : 'debuff')
const cardLabel = (id: string) => {
  const card = props.state.cards[id]
  return `${card?.icon ?? '🃏'} ${card?.name ?? ''}`
}

/** 扣血的成因：由紧邻其前的触发事件决定，用来区分斩击特效与毒的绿光 */
function damageCause(e: Ev<'damageDealt'>, prev?: GameEvent): 'attack' | 'poison' | 'trigger' {
  if (prev?.type === 'cardTriggered') return e.target === 'player' ? 'trigger' : 'attack'
  if (prev?.type !== 'statusTriggered') return 'attack'
  if (prev.target !== e.target || (prev.enemyIndex ?? 0) !== (e.enemyIndex ?? 0)) return 'attack'
  return prev.status === 'poison' ? 'poison' : 'trigger'
}

async function playDamage(e: Ev<'damageDealt'>, { prev }: PlayCtx) {
  const cause = damageCause(e, prev)
  const el = spriteOf(e.target, e.enemyIndex)
  if (cause === 'poison') {
    if (e.amount > 0) float(el, `☠ -${e.amount}`, 'fx-poison')
    return void (await glow(el, GLOW.poison))
  }
  if (e.blocked > 0) float(el, `🛡 -${e.blocked}`, 'fx-blocked')
  if (e.amount <= 0) {
    if (e.blocked > 0) {
      await glow(el, GLOW.block)
    }
    return
  }
  if (cause === 'attack') slash(el)
  float(el, `-${e.amount}`, e.target === 'player' ? 'fx-hurt' : 'fx-damage')
  if (e.target === 'player') screenHit(e.amount >= 10)
  await hitReact(el)
}

/** 每种事件的演出；没登记的事件不占队列时间。动画演完才兑现，队列据此保证"动作 -> 动画 -> 数值"逐个结算 */
const players: { [T in GameEvent['type']]?: (e: Ev<T>, ctx: PlayCtx) => Promise<unknown> | void } = {
  enemyActed: (e) => {
    const el = spriteOf('enemy', e.enemyIndex)
    if (e.intent.type === 'idle') return roar(el)
    return e.intent.type === 'attack' ? lunge(el) : glow(el, GLOW.enemyAct)
  },
  cardPlayed: (e) => {
    const id = rawId(e.cardId)
    if (['lifeOverload', 'sensoryOverload', 'mentalOverload'].includes(id)) playLifeOverloadMusic()
    if (id === 'lifeOverload') {
      const card = props.state.cards[e.cardId]
      if (!card) return
      overloadFx.value = { key: ++overloadKey, card }
      return new Promise((resolve) => later(1500, () => resolve(undefined)))
    }
    if (id === 'mentalOverload') {
      const card = props.state.cards[e.cardId]
      if (!card) return
      mentalFx.value = { key: ++overloadKey, card }
      return new Promise((resolve) => later(1500, () => resolve(undefined)))
    }
    if (id !== 'bladeMasterPower') return
    swordArray()
    return new Promise((resolve) => later(650, () => resolve(undefined)))
  },
  potionUsed: (e) => throwPotion(e.potionId, e.enemyIndex),
  cardDiscarded: async (e, { prev }) => {
    // 虚无牌先消耗，消耗动画演完再弃剩下的手牌
    if (prev?.type === 'cardExhausted') await new Promise((r) => later(350, () => r(undefined)))
    flyToPile(e.cardId, 'discard')
    await new Promise((r) => later(70, () => r(undefined)))
  },
  cardExhausted: async (e) => {
    flyToPile(e.cardId, 'exhaust')
    await new Promise((r) => later(110, () => r(undefined)))
  },
  damageDealt: playDamage,
  maxHpDrained: async (e) => {
    const el = spriteOf('player')
    if (e.blocked > 0) float(el, `🛡 -${e.blocked}`, 'fx-blocked')
    if (e.amount > 0) {
      float(el, `-${e.amount} 上限`, 'fx-hurt')
      screenHit(e.amount >= 10)
      await hitReact(el)
    } else if (e.blocked > 0) {
      await glow(el, GLOW.block)
    }
  },
  blockGained: (e) => {
    // 玩家的防御只在徽章上演，不动整块左栏
    const isPlayer = e.target === 'player'
    const el = isPlayer ? blockEl.value : spriteOf(e.target, e.enemyIndex)
    shieldUp(el, isPlayer ? 'fx-shield-sm' : undefined)
    float(el, `+${e.amount} 🛡`, 'fx-block')
    return glow(el, GLOW.block)
  },
  energyGained: (e) => {
    float(energyEl.value, `+${e.amount} ⚡`, 'fx-energy')
    return glow(energyEl.value, GLOW.energy)
  },
  enemyExplosionPending: (e) => {
    const el = spriteOf('enemy', e.enemyIndex)
    float(el, `待爆炸 ${e.damage}`, 'fx-debuff')
    return glow(el, GLOW.enemyAct)
  },
  enemyExploded: (e) => glow(spriteOf('enemy', e.enemyIndex), GLOW.enemyAct),
  enemyRevived: (e) => {
    const el = spriteOf('enemy', e.enemyIndex)
    healRing(el)
    float(el, `复活 +${e.amount} ❤`, 'fx-heal')
    return glow(el, GLOW.heal)
  },
  healed: (e) => {
    const el = spriteOf(e.target, e.enemyIndex)
    healRing(el)
    float(el, `+${e.amount} ❤`, 'fx-heal')
    return glow(el, GLOW.heal)
  },
  statusTriggered: (e) => {
    const def = statusById[e.status]
    const el = spriteOf(e.target, e.enemyIndex)
    const tone = statusTone(def?.kind)
    if (def) float(el, `${def.icon} ${def.name}`, `fx-${tone}`)
    return glow(el, GLOW[tone])
  },
  cardTriggered: (e) => {
    const el = spriteOf('player')
    float(el, cardLabel(e.cardId), 'fx-debuff')
    return glow(el, GLOW.cardHurt)
  },
  cardAdded: async (e) => {
    const card = props.state.cards[e.cardId]
    if (!card || e.count <= 0) return
    const bad = card.rarity === 'curse' || card.rarity === 'status'
    if (e.to === 'hand') {
      void playSfx(bad ? 'battle.cardAdded.bad' : 'battle.cardAdded.normal')
      return
    }
    const pile = e.to ?? 'discard'
    const target = root.value?.querySelector<HTMLElement>(`[data-pile="${pile}"]`)
    if (!target) return
    const rect = target.getBoundingClientRect()
    const destination = toStage(rect.left + rect.width / 2, rect.top + rect.height / 2)
    const duration = 1400 + (e.count - 1) * 90
    const items = Array.from({ length: e.count }, (_, index) => ({
      id: ++floaterId, card, to: pile, destination, delay: index * 90, index, total: e.count,
    }))
    addedCards.value.push(...items)
    items.forEach((item) => later(item.delay, () => void playSfx(bad ? 'battle.cardAdded.bad' : 'battle.cardAdded.normal')))
    await new Promise((resolve) => later(duration, () => {
      const ids = new Set(items.map((item) => item.id))
      addedCards.value = addedCards.value.filter((item) => !ids.has(item.id))
      resolve(undefined)
    }))
  },
  // 只飘字，不占队列时间
  statusApplied: (e) => {
    const def = statusById[e.status]
    if (def) float(spriteOf(e.target, e.enemyIndex), `${def.icon} ${def.name} ${e.stacks > 0 ? '+' : ''}${e.stacks}`, `fx-${statusTone(def.kind)}`)
  },
}

async function playEvent(e: GameEvent, prev?: GameEvent): Promise<void> {
  const play = players[e.type] as ((e: GameEvent, ctx: PlayCtx) => Promise<unknown> | void) | undefined
  await play?.(e, { prev })
}

setFxHandler(playEvent)
setFxCards(props.state.cards)

/** 界面显示值 = 真实状态 + 演出滞后量：事件的动画没演完，对应数值先不落地 */
const enemies = computed(() =>
  props.state.enemies.map((e, i) => {
    const turns = Math.max(0, (e.turns ?? 0) - (lag.intent[i] ?? 0))
    return {
      ...e,
      hp: e.hp + (lag.enemyHp[i] ?? 0),
      pendingExplosion: e.hp + (lag.enemyHp[i] ?? 0) > 0 ? undefined : (lag.explosionPreview[i] ?? e.pendingExplosion),
      block: e.block + (lag.enemyBlock[i] ?? 0),
      statuses: { ...e.statuses, stunned: Math.max(0, (e.statuses.stunned ?? 0) + (lag.enemyStunned[i] ?? 0)) } as Record<string, number>,
      turns,
      intentIndex: intentIndexAt(e.def, turns),
    }
  }),
)
const shownBlock = computed(() => props.state.player.block + lag.playerBlock)

// 读档 / 重开：旧战斗没播完的飘字和遮罩立刻作废（队列本身由 resetFx 清空）
watch(fxReset, () => {
  stopLifeOverloadMusic()
  phaseToken++
  lostShown.value = false
  timers.forEach((id) => clearTimeout(id))
  timers.clear()
  floaters.value = []
  addedCards.value = []
  spearFx.value = null
  overloadFx.value = null
  mentalFx.value = null
})
onBeforeUnmount(() => {
  stopLifeOverloadMusic()
  clearFxHandler(playEvent)
  setFxCards(null)
  phaseToken++
  timers.forEach((id) => clearTimeout(id))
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
    <div
      v-if="cheatsEnabled && !readonly"
      class="absolute right-3 z-50 flex flex-col items-end gap-1.5"
      :class="hasRelics ? 'top-28' : 'top-16'"
    >
      <button :class="cheatBtn" :disabled="!canAct" @click="emit('action', { type: 'cheatDamage', amount: 9999 })">
        作弊：直接胜利
      </button>
      <button :class="cheatBtn" :disabled="!canAct" @click="emit('action', { type: 'cheatDraw', count: 3 })">
        作弊：抽三张牌
      </button>
      <button :class="cheatBtn" :disabled="!canAct" @click="emit('action', { type: 'cheatEnergy', amount: 3 })">
        作弊：回复3点能量
      </button>
      <button :class="cheatBtn" :aria-expanded="cheatOpen" @click="cheatOpen = !cheatOpen">
        作弊：添加状态 {{ cheatOpen ? '▲' : '▼' }}
      </button>
      <div
        v-if="cheatOpen"
        class="flex flex-col gap-2 p-3 w-64 rounded-lg border border-red-400/30 bg-slate-900/95 shadow-xl backdrop-blur text-xs text-slate-100"
      >
        <label class="flex items-center gap-2">
          <span class="w-8 shrink-0 text-slate-400">状态</span>
          <select v-model="cheatStatusId" :class="cheatField" :style="cheatFieldStyle">
            <optgroup label="增益">
              <option v-for="d in BUFFS" :key="d.id" :value="d.id">{{ d.icon }} {{ d.name }}</option>
            </optgroup>
            <optgroup label="减益">
              <option v-for="d in DEBUFFS" :key="d.id" :value="d.id">{{ d.icon }} {{ d.name }}</option>
            </optgroup>
          </select>
        </label>
        <label class="flex items-center gap-2">
          <span class="w-8 shrink-0 text-slate-400">目标</span>
          <select v-model="cheatTarget" :class="cheatField" :style="cheatFieldStyle">
            <option value="player">玩家</option>
            <option v-for="(e, i) in state.enemies" :key="i" :value="i">
              敌人 {{ i + 1 }}：{{ e.def.name }}{{ e.hp <= 0 ? '（已死亡）' : '' }}
            </option>
          </select>
        </label>
        <label class="flex items-center gap-2">
          <span class="w-8 shrink-0 text-slate-400">层数</span>
          <input v-model.number="cheatStacks" type="number" step="1" :class="cheatField" :style="cheatFieldStyle" />
        </label>
        <p class="pl-10 -mt-1 text-slate-400">正数加层，负数扣层，扣光即移除</p>
        <div class="flex gap-1 pl-10">
          <button
            v-for="n in CHEAT_STACK_PRESETS"
            :key="n"
            class="flex-1 h-6 rounded border text-xs transition-colors"
            :class="
              cheatStacks === n
                ? 'border-red-400 bg-red-800 text-white'
                : 'border-slate-600 bg-slate-800 text-slate-200 hover:border-red-400/60'
            "
            @click="cheatStacks = n"
          >
            {{ n }}
          </button>
        </div>
        <button :class="[cheatBtn, 'h-8 justify-center text-sm']" :disabled="!canAct" @click="applyCheatStatus">
          {{ cheatStacks < 0 ? '扣除' : '施加' }}
        </button>
      </div>
    </div>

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

    <div v-if="pickMode" class="absolute left-1/2 top-[44%] z-20 -translate-x-1/2 px-5 py-2 rounded-lg bg-black/75 text-amber-200 pointer-events-none">选择手牌中的一张状态牌消耗（点别处取消）</div>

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
          :class="(shownBlock) > 0 ? 'block-badge-on' : 'block-badge-off'"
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
    <template v-for="f in floaters" :key="f.id">
      <div
        v-if="f.kind === 'text'"
        class="fx-float absolute pointer-events-none z-30 font-black text-3xl whitespace-nowrap"
        :class="f.cls"
        :style="{ left: `${f.x}px`, top: `${f.y}px` }"
      >
        <Emoji :e="f.text" />
      </div>
      <div
        v-else-if="f.kind === 'pileFly' && f.cardId && state.cards[f.cardId]"
        class="fx-pile-fly absolute pointer-events-none z-30"
        :class="f.cls"
        :style="{ left: `${f.x}px`, top: `${f.y}px`, '--dx': `${f.dx}px`, '--dy': `${f.dy}px` }"
      >
        <CardView :card="state.cards[f.cardId]!" :playable="true" class="pointer-events-none" />
      </div>
      <div
        v-else-if="f.kind === 'slash'"
        class="fx-slash absolute pointer-events-none z-30"
        :style="{ left: `${f.x}px`, top: `${f.y}px` }"
      />
      <div
        v-else-if="f.kind === 'shield'"
        class="fx-shield absolute pointer-events-none z-30"
        :class="f.cls"
        :style="{ left: `${f.x}px`, top: `${f.y}px` }"
      >
        <b><Emoji e="🛡" /></b>
      </div>
      <div
        v-else-if="f.kind === 'roar'"
        class="fx-roar absolute pointer-events-none z-30"
        :style="{ left: `${f.x}px`, top: `${f.y}px` }"
      >
        <i /><i /><i />
      </div>
      <div
        v-else-if="f.kind === 'flask'"
        class="fx-flask absolute pointer-events-none z-30"
        :style="{ left: `${f.x}px`, top: `${f.y}px`, '--dx': `${f.dx}px`, '--dy': `${f.dy}px`, '--arc': `${f.arc}px`, '--dur': `${f.dur}s` }"
      >
        <b><Emoji :e="f.icon ?? '🧪'" /></b>
      </div>
      <div
        v-else-if="f.kind === 'splash'"
        class="fx-splash absolute pointer-events-none z-30"
        :style="{ left: `${f.x}px`, top: `${f.y}px`, '--c': f.cls }"
      >
        <i /><i v-for="n in 8" :key="n" :style="{ '--r': `${n * 45 + 12}deg` }" />
      </div>
      <div
        v-else-if="f.kind === 'swords'"
        class="fx-swords absolute pointer-events-none z-30"
        :style="{ left: '0px', top: `${f.y}px`, width: `${f.x}px` }"
      >
        <i
          v-for="(s, n) in f.swords"
          :key="n"
          :style="{
            left: `${s.left}px`,
            bottom: `${-s.sink}px`,
            '--dx': `${s.dx}px`,
            '--a': `${s.angle}deg`,
            '--a0': `${s.fromAngle}deg`,
            '--delay': `${s.delay}s`,
            '--dur': `${s.dur}s`,
          }"
        >
          <svg viewBox="0 0 40 220" width="34" height="187" :style="{ animationDuration: `${s.dur}s`, animationDelay: `${s.delay}s` }">
            <defs>
              <linearGradient id="sw-blade" x1="0" x2="1">
                <stop offset="0" stop-color="#94a3b8" />
                <stop offset="0.5" stop-color="#f1f5f9" />
                <stop offset="1" stop-color="#cbd5e1" />
              </linearGradient>
              <linearGradient id="sw-gold" x1="0" x2="1">
                <stop offset="0" stop-color="#b45309" />
                <stop offset="0.5" stop-color="#fde68a" />
                <stop offset="1" stop-color="#b45309" />
              </linearGradient>
            </defs>
            <!-- 剑身：柳叶形锋面，中线一道血槽，尖端朝下 -->
            <path d="M14 62 L26 62 L27 176 L20 220 L13 176 Z" fill="url(#sw-blade)" stroke="#475569" stroke-width="0.8" />
            <path d="M20 62 L27 176 L20 220 Z" fill="#ffffff" opacity="0.35" />
            <path d="M20 70 L20 178" stroke="#64748b" stroke-width="2" stroke-linecap="round" opacity="0.7" />
            <!-- 护手：两端上翘的弯月形 -->
            <path d="M2 52 Q8 66 20 62 Q32 66 38 52 Q30 56 20 54 Q10 56 2 52 Z" fill="url(#sw-gold)" stroke="#78350f" stroke-width="0.8" />
            <circle cx="20" cy="58" r="3" fill="#dc2626" stroke="#7f1d1d" stroke-width="0.6" />
            <!-- 剑柄：缠绳 + 剑首 -->
            <rect x="17" y="20" width="6" height="32" rx="2" fill="#451a03" />
            <path d="M17 26 L23 29 M17 32 L23 35 M17 38 L23 41 M17 44 L23 47" stroke="#d97706" stroke-width="1.2" />
            <circle cx="20" cy="14" r="6" fill="url(#sw-gold)" stroke="#78350f" stroke-width="0.8" />
            <path d="M20 8 L20 2" stroke="#78350f" stroke-width="2" stroke-linecap="round" />
          </svg>
        </i>
      </div>
      <div
        v-else
        class="fx-heal-particles absolute pointer-events-none z-30"
        :style="{ left: `${f.x}px`, top: `${f.y}px` }"
      >
        <span v-for="i in 9" :key="i" />
      </div>
    </template>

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
.fx-float {
  transform: translate(-50%, -50%);
  text-shadow:
    0 2px 0 rgba(0, 0, 0, 0.8),
    0 0 8px rgba(0, 0, 0, 0.6);
  animation: fx-float-up 1s ease-out forwards;
}
.fx-damage,
.fx-hurt {
  color: #fca5a5;
  font-size: 2.4rem;
}
.fx-hurt {
  color: #f87171;
}
.fx-blocked,
.fx-block {
  color: #7dd3fc;
  text-shadow:
    0 2px 0 rgba(0, 0, 0, 0.8),
    0 0 14px rgba(56, 189, 248, 0.9);
}
.fx-block {
  font-size: 2.4rem;
}
.fx-blocked {
  font-size: 1.8rem;
}

/* 玩家防御徽章：有防御时醒目的蓝色盾牌，数值变化时弹一下 */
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
.fx-shield {
  width: 0;
  height: 0;
}
.fx-shield-sm {
  transform: scale(0.5);
}
.fx-energy {
  color: #fde047;
  font-size: 2rem;
  text-shadow:
    0 2px 0 rgba(0, 0, 0, 0.8),
    0 0 14px rgba(250, 204, 21, 0.9);
}
.fx-shield i {
  position: absolute;
  left: -60px;
  top: -60px;
  width: 120px;
  height: 120px;
  border-radius: 50%;
  border: 4px solid #7dd3fc;
  box-shadow:
    0 0 24px 6px rgba(56, 189, 248, 0.7),
    inset 0 0 24px 4px rgba(56, 189, 248, 0.5);
  background: radial-gradient(circle, rgba(125, 211, 252, 0.35), transparent 70%);
  animation: fx-shield-ring 0.7s ease-out forwards;
}
.fx-shield b {
  position: absolute;
  left: -50px;
  top: -62px;
  width: 100px;
  text-align: center;
  font-size: 5rem;
  line-height: 1;
  filter: drop-shadow(0 0 16px rgba(56, 189, 248, 1));
  animation: fx-shield-icon 0.85s ease-out forwards;
}
@keyframes fx-shield-ring {
  0% {
    opacity: 0;
    transform: scale(1.8);
  }
  30% {
    opacity: 1;
  }
  100% {
    opacity: 0;
    transform: scale(0.7);
  }
}
@keyframes fx-shield-icon {
  0% {
    opacity: 0;
    transform: scale(2.2);
  }
  35% {
    opacity: 1;
    transform: scale(1);
  }
  75% {
    opacity: 1;
    transform: scale(1.08);
  }
  100% {
    opacity: 0;
    transform: scale(1);
  }
}
.fx-heal {
  color: #86efac;
}
.fx-poison {
  color: #4ade80;
}
.fx-buff,
.fx-debuff {
  font-size: 1.25rem;
}
.fx-buff {
  color: #6ee7b7;
}
.fx-debuff {
  color: #fda4af;
}
@keyframes fx-float-up {
  0% {
    opacity: 0;
    transform: translate(-50%, -30%) scale(0.5);
  }
  15% {
    opacity: 1;
    transform: translate(-50%, -60%) scale(1.3);
  }
  30% {
    transform: translate(-50%, -70%) scale(1);
  }
  100% {
    opacity: 0;
    transform: translate(-50%, -190%) scale(1);
  }
}
/* 怒吼：三圈白色气息依次向外扩散、渐隐 */
.fx-roar {
  width: 0;
  height: 0;
}
.fx-roar i {
  position: absolute;
  left: -80px;
  top: -80px;
  width: 160px;
  height: 160px;
  border-radius: 50%;
  opacity: 0;
  background: radial-gradient(circle, transparent 55%, rgba(255, 255, 255, 0.55) 72%, transparent 100%);
  box-shadow: 0 0 24px 6px rgba(255, 255, 255, 0.45);
  animation: fx-roar-ring 0.9s ease-out forwards;
}
.fx-roar i:nth-child(2) {
  animation-delay: 0.12s;
}
.fx-roar i:nth-child(3) {
  animation-delay: 0.24s;
}
@keyframes fx-roar-ring {
  0% {
    opacity: 0.9;
    transform: scale(0.7);
  }
  100% {
    opacity: 0;
    transform: scale(1.9);
  }
}
/* 投掷药水：外层匀速横移，内层抛物线纵移 + 旋转，合成一条弧线 */
.fx-flask {
  width: 0;
  height: 0;
  animation: fx-flask-x var(--dur) linear forwards;
}
.fx-flask b {
  position: absolute;
  left: -16px;
  top: -16px;
  font-size: 32px;
  line-height: 32px;
  filter: drop-shadow(0 0 8px rgba(255, 255, 255, 0.7));
  animation: fx-flask-y var(--dur) linear forwards;
}
@keyframes fx-flask-x {
  to {
    transform: translateX(var(--dx));
  }
}
@keyframes fx-flask-y {
  0% {
    transform: translateY(0) rotate(0deg) scale(0.8);
    animation-timing-function: ease-out;
  }
  45% {
    transform: translateY(calc(var(--dy) * 0.5 - var(--arc))) rotate(300deg) scale(1.15);
    animation-timing-function: ease-in;
  }
  90% {
    opacity: 1;
  }
  100% {
    transform: translateY(var(--dy)) rotate(640deg) scale(1);
    opacity: 0;
  }
}
/* 药瓶碎裂：中心一圈药液扩散 + 八滴飞溅 */
.fx-splash {
  width: 0;
  height: 0;
}
.fx-splash i:first-child {
  position: absolute;
  left: -60px;
  top: -60px;
  width: 120px;
  height: 120px;
  border-radius: 50%;
  background: radial-gradient(circle, var(--c) 0%, transparent 70%);
  opacity: 0;
  animation: fx-splash-pool 0.6s ease-out forwards;
}
.fx-splash i:not(:first-child) {
  position: absolute;
  left: -5px;
  top: -5px;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: var(--c);
  box-shadow: 0 0 8px var(--c);
  animation: fx-splash-drop 0.6s ease-out forwards;
}
@keyframes fx-splash-pool {
  0% {
    opacity: 0.95;
    transform: scale(0.3);
  }
  100% {
    opacity: 0;
    transform: scale(1.7);
  }
}
@keyframes fx-splash-drop {
  0% {
    opacity: 1;
    transform: rotate(var(--r)) translateX(10px);
  }
  100% {
    opacity: 0;
    transform: rotate(var(--r)) translateX(80px) scale(0.4);
  }
}
/* 剑阵：剑尖朝下，容器顶边 = 敌人脚下的线，剑身向上伸出 */
.fx-swords {
  height: 0;
}
.fx-swords i {
  position: absolute;
  width: 34px;
  height: 187px;
  margin-left: -17px;
  transform-origin: 50% 100%;
  opacity: 0;
  filter: drop-shadow(0 0 7px rgba(186, 230, 253, 0.85));
  animation:
    fx-sword-drop var(--dur) cubic-bezier(0.5, 0, 0.9, 0.6) var(--delay) both,
    fx-sword-fade 0.4s ease-in 1.0s forwards;
}
/* 下坠时绕剑身轴线翻面（水平压扁再翻回来），落地前转正 */
.fx-swords i svg {
  display: block;
  animation: fx-sword-spin linear both;
}
@keyframes fx-sword-drop {
  0% {
    opacity: 0;
    transform: translate(var(--dx), -700px) rotate(var(--a0));
  }
  15% {
    opacity: 1;
  }
  100% {
    opacity: 1;
    transform: translate(0, 0) rotate(var(--a));
  }
}
@keyframes fx-sword-spin {
  0% {
    transform: scaleX(1);
  }
  18% {
    transform: scaleX(-0.15);
  }
  34% {
    transform: scaleX(1);
  }
  48% {
    transform: scaleX(-0.9);
  }
  60% {
    transform: scaleX(0.2);
  }
  72% {
    transform: scaleX(1);
  }
  84% {
    transform: scaleX(-0.4);
  }
  100% {
    transform: scaleX(1);
  }
}
@keyframes fx-sword-fade {
  to {
    opacity: 0;
  }
}
/* 治疗粒子：多道竖直绿色光柱从下往上飘散、渐隐 */
.fx-heal-particles {
  width: 150px;
  height: 190px;
  margin: -130px 0 0 -75px;
}
.fx-heal-particles span {
  position: absolute;
  bottom: 0;
  width: 4px;
  height: 26px;
  opacity: 0;
  border-radius: 999px;
  background: linear-gradient(180deg, transparent, #6ee7b7 40%, #ecfdf5);
  box-shadow: 0 0 12px 3px rgba(52, 211, 153, 0.8);
  animation: fx-heal-rise 1s ease-out forwards;
}
/* 左右散开、长短错落、先后升起 */
.fx-heal-particles span:nth-child(1) {
  left: 8%;
  height: 22px;
  animation-delay: 0.05s;
}
.fx-heal-particles span:nth-child(2) {
  left: 20%;
  height: 32px;
  animation-delay: 0.28s;
}
.fx-heal-particles span:nth-child(3) {
  left: 31%;
  height: 24px;
  animation-delay: 0.12s;
}
.fx-heal-particles span:nth-child(4) {
  left: 42%;
  height: 36px;
  animation-delay: 0.4s;
}
.fx-heal-particles span:nth-child(5) {
  left: 52%;
  height: 28px;
  animation-delay: 0.02s;
}
.fx-heal-particles span:nth-child(6) {
  left: 62%;
  height: 34px;
  animation-delay: 0.22s;
}
.fx-heal-particles span:nth-child(7) {
  left: 73%;
  height: 20px;
  animation-delay: 0.34s;
}
.fx-heal-particles span:nth-child(8) {
  left: 84%;
  height: 30px;
  animation-delay: 0.08s;
}
.fx-heal-particles span:nth-child(9) {
  left: 94%;
  height: 24px;
  animation-delay: 0.46s;
}
@keyframes fx-heal-rise {
  0% {
    opacity: 0;
    transform: translateY(0) scaleY(0.5);
  }
  20% {
    opacity: 1;
    transform: translateY(-24px) scaleY(1);
  }
  100% {
    opacity: 0;
    transform: translateY(-150px) scaleY(1.15);
  }
}

/* 斩击：一道斜向光刃快速划过 */
.fx-slash {
  width: 190px;
  height: 7px;
  margin: -3px 0 0 -95px;
  border-radius: 999px;
  background: linear-gradient(90deg, transparent, #fff 45%, #fde68a 55%, transparent);
  box-shadow: 0 0 14px 3px rgba(253, 230, 138, 0.9);
  transform: rotate(-35deg);
  animation: fx-slash 0.3s ease-out forwards;
}
.fx-pile-fly {
  animation: fx-pile-fly 0.65s cubic-bezier(0.5, 0, 0.8, 0.4) forwards;
}
.fx-pile-fly.exhaust {
  filter: sepia(1) saturate(4) hue-rotate(-30deg) drop-shadow(0 0 16px rgba(251, 146, 60, 0.9));
}
@keyframes fx-pile-fly {
  0% {
    opacity: 1;
    transform: translate(-50%, -50%) scale(0.75);
  }
  100% {
    opacity: 0.2;
    transform: translate(calc(-50% + var(--dx)), calc(-50% + var(--dy))) scale(0.12);
  }
}
@keyframes fx-slash {
  0% {
    opacity: 1;
    transform: rotate(-35deg) scaleX(0);
  }
  50% {
    opacity: 1;
    transform: rotate(-35deg) scaleX(1);
  }
  100% {
    opacity: 0;
    transform: rotate(-35deg) scaleX(1.1);
  }
}
</style>
