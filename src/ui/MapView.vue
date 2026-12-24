<script setup lang="ts">
import PixelIcon from './pixel/PixelIcon.vue'
import Emoji from '@/ui/Emoji.vue'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useGodMode } from '@/composables/useGodMode'
import { useStageLayout } from '@/composables/useStageLayout'
import { findNode, type MapNode, type NodeType } from '@/engine/map'
import { reachableIds, type RunState } from '@/engine/run'
import type { EnemyDef } from '@/engine/types'
import { enemyCatalog } from '@/data/enemies'

const props = defineProps<{
  run: RunState
  /** 只读：仅用于查看，不响应选点（如从状态栏打开的地图预览） */
  readonly?: boolean
}>()
const emit = defineEmits<{
  choose: [id: string, god: boolean]
  cheatGold: []
  cheatNext: [enemies: EnemyDef[]]
  cheatEvent: [id?: string]
}>()

const { cheatsEnabled, godMode } = useGodMode()

// ---- 作弊：指定下场战斗的敌人（一次性，不动种子） ----
const ROLE_LABELS = { boss: 'Boss', elite: '精英', monster: '普通', other: '其他' } as const
const ROLE_ORDER = ['monster', 'elite', 'boss', 'other'] as const
const enemyPickOpen = ref(false)
/** 已勾选的敌人 id，按点选顺序（同一只可重复添加） */
const pickedIds = ref<string[]>([])
const enemyGroups = ROLE_ORDER.map((role) => ({
  role,
  label: ROLE_LABELS[role],
  list: enemyCatalog.filter((e) => e.role === role).map((e) => e.def),
})).filter((g) => g.list.length)
const pickedEnemies = computed(() =>
  pickedIds.value
    .map((id) => enemyCatalog.find((e) => e.def.id === id)?.def)
    .filter((d): d is EnemyDef => !!d),
)
const queuedText = computed(() => props.run.cheatNextEnemies?.map((e) => e.name).join('、'))
const eventPickOpen = ref(false)
const queuedEventText = computed(
  () => props.run.content.events?.find((e) => e.id === props.run.cheatNextEventId)?.title,
)
function applyEventPick(id?: string) {
  emit('cheatEvent', id)
  eventPickOpen.value = false
}
function applyEnemyPick() {
  emit('cheatNext', pickedEnemies.value)
  pickedIds.value = []
  enemyPickOpen.value = false
}
function clearEnemyPick() {
  emit('cheatNext', [])
  pickedIds.value = []
}

const VIEW_W = 1280
const LEGEND_W = 200
const CENTER_X = (VIEW_W - LEGEND_W) / 2
const COL_GAP = 100
const CENTER_COL = 3
const ROW_GAP = 120
// 顶端首领及当前位置标签需避开两行 HUD，底端保留只读预览的边距。
const PAD_TOP = 174
const PAD_BOTTOM = 110
const NODE_R = 22
const DRAG_THRESHOLD = 5
/** 地图可视高度跟着画布走：手机横屏的画布会压到 600–720，滚动范围要按真实高度算 */
const { designHeight } = useStageLayout()
const VIEW_H = designHeight
/** 路标对话框宽度：图标 + 标题字数 */
const bubbleW = (title: string) => 40 + title.length * 13

const ICONS = {
  ancient: 'ancient',
  monster: 'sword',
  elite: 'monster',
  rest: 'fire',
  shop: 'shop',
  event: 'question',
  treasure: 'chest',
  boss: 'crown',
} as const satisfies Record<NodeType, string>
const LABELS: Record<NodeType, string> = {
  ancient: '先古',
  monster: '战斗',
  elite: '精英',
  rest: '火堆',
  shop: '商店',
  event: '事件',
  treasure: '宝箱',
  boss: 'Boss',
}

const COLORS: Record<NodeType, string> = {
  ancient: '#38bdf8',
  monster: '#b09c86',
  elite: '#f87171',
  rest: '#fb923c',
  shop: '#facc15',
  event: '#a78bfa',
  treasure: '#34d399',
  boss: '#f43f5e',
}

const LEGEND_ORDER: NodeType[] = [
  'ancient',
  'monster',
  'elite',
  'rest',
  'shop',
  'event',
  'treasure',
  'boss',
]

const mapHeight = computed(() => props.run.map.boss.floor * ROW_GAP + PAD_TOP + PAD_BOTTOM)
const maxScroll = computed(() => Math.max(0, mapHeight.value - VIEW_H.value))

/** 向上滚动的距离（设计像素），0 表示显示地图顶部 */
const scrollY = ref(0)
const hovered = ref<NodeType | null>(null)
const pinned = ref<NodeType | null>(null)
const highlight = computed(() => hovered.value ?? pinned.value)
const viewport = ref<HTMLElement | null>(null)

function clamp(v: number) {
  return Math.min(maxScroll.value, Math.max(0, v))
}

function pos(node: MapNode) {
  return {
    x: CENTER_X + (node.col - CENTER_COL) * COL_GAP,
    y: mapHeight.value - PAD_BOTTOM - node.floor * ROW_GAP,
  }
}

const reachable = computed(() => new Set(reachableIds(props.run)))
const visited = computed(() => new Set(props.run.visited))

const nodes = computed(() =>
  [...props.run.map.floors.flat(), props.run.map.boss].map((node) => ({
    node,
    ...pos(node),
    reachable: reachable.value.has(node.id),
    visited: visited.value.has(node.id),
    current: props.run.current === node.id,
    /** 路标揭示的事件 */
    planned:
      node.type === 'event'
        ? props.run.content.events?.find((e) => e.id === props.run.eventPlan?.[node.id])
        : undefined,
  })),
)

const counts = computed(() => {
  const result = {} as Record<NodeType, number>
  for (const t of LEGEND_ORDER) result[t] = 0
  for (const n of nodes.value) result[n.node.type] += 1
  return result
})

const edges = computed(() =>
  props.run.map.floors.flat().flatMap((from) =>
    from.next.map((id) => {
      const to = findNode(props.run.map, id) as MapNode
      const a = pos(from)
      const b = pos(to)
      return {
        key: `${from.id}>${id}`,
        x1: a.x,
        y1: a.y,
        x2: b.x,
        y2: b.y,
        next: props.run.current === from.id && reachable.value.has(id),
        walked: visited.value.has(from.id) && visited.value.has(id),
      }
    }),
  ),
)

function focusNode(id: string | null) {
  const node = id ? findNode(props.run.map, id) : props.run.map.floors[0]?.[0]
  if (!node) return
  scrollY.value = clamp(pos(node).y - VIEW_H.value / 2)
}

onMounted(() => focusNode(props.run.current))
watch(() => props.run.current, focusNode)
// 画布高度在两套布局之间切换时，原来的滚动位置可能已经越界
watch(VIEW_H, () => (scrollY.value = clamp(scrollY.value)))

// ---- 拖拽 / 滚轮 ----
let dragging = false
let moved = false
let lastY = 0
let startY = 0

/** 舞台被 CSS 整体缩放，屏幕像素需换算回设计像素 */
function pxScale() {
  const el = viewport.value
  return el && el.offsetHeight ? el.getBoundingClientRect().height / el.offsetHeight : 1
}

function onPointerDown(e: PointerEvent) {
  dragging = true
  moved = false
  lastY = startY = e.clientY
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)
  window.addEventListener('pointercancel', onPointerUp)
}

function onPointerMove(e: PointerEvent) {
  if (!dragging) return
  if (Math.abs(e.clientY - startY) > DRAG_THRESHOLD) moved = true
  if (moved) scrollY.value = clamp(scrollY.value - (e.clientY - lastY) / pxScale())
  lastY = e.clientY
}

function onPointerUp() {
  dragging = false
  window.removeEventListener('pointermove', onPointerMove)
  window.removeEventListener('pointerup', onPointerUp)
  window.removeEventListener('pointercancel', onPointerUp)
}

function onWheel(e: WheelEvent) {
  scrollY.value = clamp(scrollY.value + e.deltaY / pxScale())
}

onBeforeUnmount(onPointerUp)

function onClick(id: string, canChoose: boolean) {
  if (props.readonly || moved) return
  if (canChoose) emit('choose', id, false)
  else if (godMode.value) emit('choose', id, true)
}
</script>

<template>
  <div
    ref="viewport"
    class="relative w-full h-full overflow-hidden pixel px-room route cursor-grab active:cursor-grabbing touch-none"
    @pointerdown="onPointerDown"
    @wheel.prevent="onWheel"
  >
    <svg
      :viewBox="`0 0 ${VIEW_W} ${mapHeight}`"
      :width="VIEW_W"
      :height="mapHeight"
      class="absolute left-0 top-0 block"
      :style="{ transform: `translateY(${-scrollY}px)` }"
    >
      <line
        v-for="e in edges"
        :key="e.key"
        :x1="e.x1"
        :y1="e.y1"
        :x2="e.x2"
        :y2="e.y2"
        :stroke="e.walked ? '#bb874d' : e.next ? '#ffce72' : '#786076'"
        :stroke-width="e.walked || e.next ? 5 : 3"
        :stroke-dasharray="e.walked ? undefined : '7 7'"
        shape-rendering="crispEdges"
      />

      <g
        v-for="n in nodes"
        :key="n.node.id"
        :transform="`translate(${n.x}, ${n.y})`"
        class="node"
        :class="{
          available: n.reachable,
          here: n.current,
          marked: n.planned && !n.visited,
          match: highlight === n.node.type,
          boss: n.node.type === 'boss',
          selectable: !readonly && (n.reachable || godMode),
        }"
        :style="{ '--type': COLORS[n.node.type] }"
        :opacity="
          highlight ? (n.node.type === highlight ? 1 : 0.23) : n.visited && !n.current ? 0.5 : 1
        "
        :role="!readonly && (n.reachable || godMode) ? 'button' : 'img'"
        :aria-label="`${LABELS[n.node.type]}${n.current ? '，当前位置' : n.reachable ? '，可前往' : ''}`"
        :tabindex="!readonly && n.reachable ? 0 : undefined"
        @keydown.enter.prevent="!readonly && n.reachable && emit('choose', n.node.id, false)"
        @keydown.space.prevent="!readonly && n.reachable && emit('choose', n.node.id, false)"
        @click="onClick(n.node.id, n.reachable)"
      >
        <title>{{ n.planned ? `路标：${n.planned.title}` : LABELS[n.node.type] }}</title>
        <rect x="-36" y="-36" width="72" height="72" fill="transparent" />
        <foreignObject x="-40" y="-40" width="80" height="80" pointer-events="none">
          <div class="tile-container">
            <div class="tile" :style="{ '--size': `${NODE_R * 2}px` }">
              <PixelIcon :name="ICONS[n.node.type]" />
            </div>
          </div>
        </foreignObject>
        <g v-if="n.current" pointer-events="none">
          <path d="M-9 -46h18v5H5v4H2v4h-4v-4h-3v-4h-4z" fill="#83e7fa" />
          <text y="-51" text-anchor="middle" fill="#a4f0ff" font-weight="bold" font-size="15">
            当前位置
          </text>
        </g>
      </g>

      <!-- 路标揭示的事件：对话框指向 ? 节点 -->
      <g
        v-for="n in nodes.filter((m) => m.planned && !m.visited)"
        :key="`plan-${n.node.id}`"
        :transform="`translate(${n.x}, ${n.y})`"
        :opacity="highlight && highlight !== 'event' ? 0.25 : 1"
        pointer-events="none"
      >
        <path d="M21 -21 L34 -36 L48 -36 Z" fill="#2a1840" stroke="#c084fc" stroke-width="2" />
        <rect
          x="26"
          y="-66"
          :width="bubbleW(n.planned!.title)"
          height="30"
          fill="#2a1840"
          stroke="#c084fc"
          stroke-width="2"
        />
        <path d="M33 -36 L47 -36" stroke="#2a1840" stroke-width="3" />
        <foreignObject x="26" y="-66" :width="bubbleW(n.planned!.title)" height="30">
          <div class="planned-bubble">
            <Emoji :e="n.planned!.icon" />
            <span>{{ n.planned!.title }}</span>
          </div>
        </foreignObject>
      </g>
    </svg>

    <!-- 右侧图例：悬停某类型，地图上对应节点高亮；滚轮穿透到地图 -->
    <div
      class="absolute right-3 top-16 bottom-3 z-10 flex flex-col justify-center"
      :style="{ width: `${LEGEND_W - 24}px` }"
      @pointerdown.stop
    >
      <div class="legend px-panel">
        <header class="px-heading">第 {{ run.stage ?? 1 }} 阶段</header>
        <div v-if="(run.stage ?? 1) > 1" class="warning">敌人强化</div>
        <div class="flex flex-col gap-1">
          <button
            v-for="t in LEGEND_ORDER"
            :key="t"
            class="legend-item"
            :class="{ active: highlight === t }"
            :aria-pressed="pinned === t"
            :style="{ '--c': COLORS[t] }"
            @pointerenter="hovered = $event.pointerType === 'mouse' ? t : null"
            @click="pinned = pinned === t ? null : t"
            @pointerleave="hovered = null"
          >
            <span class="legend-icon"><PixelIcon :name="ICONS[t]" /></span>
            <span class="legend-label">{{ LABELS[t] }}</span>
            <span class="px-badge">{{ counts[t] }}</span>
          </button>
        </div>
        <p class="legend-tip">点击图例锁定高亮</p>
      </div>
    </div>

    <div
      v-if="cheatsEnabled && !readonly"
      class="absolute left-3 z-50"
      :class="run.relics.length ? 'top-28' : 'top-16'"
      @pointerdown.stop
    >
      <button
        class="px-3 py-1.5 rounded text-sm border"
        :class="
          godMode
            ? 'bg-amber-500 text-slate-900 border-amber-300'
            : 'bg-slate-800/90 text-slate-300 border-slate-600'
        "
        @click="godMode = !godMode"
      >
        上帝模式：{{ godMode ? '开' : '关' }}
      </button>
      <button
        class="mt-1.5 block px-3 py-1.5 rounded text-sm border bg-slate-800/90 text-amber-300 border-slate-600 hover:bg-slate-700"
        @click="emit('cheatGold')"
      >
        999金币
      </button>
      <button
        class="mt-1.5 block px-3 py-1.5 rounded text-sm border"
        :class="
          queuedText
            ? 'bg-rose-600 text-white border-rose-300'
            : 'bg-slate-800/90 text-slate-300 border-slate-600'
        "
        @click="enemyPickOpen = !enemyPickOpen"
      >
        下场敌人：{{ queuedText ?? '默认' }}
      </button>
      <div
        v-if="enemyPickOpen"
        class="mt-1.5 w-72 max-h-96 overflow-y-auto rounded border border-slate-600 bg-slate-900/95 p-2 text-sm text-slate-100"
      >
        <div v-for="g in enemyGroups" :key="g.role" class="mb-2">
          <div class="mb-1 text-xs text-amber-300">{{ g.label }}</div>
          <div class="flex flex-wrap gap-1">
            <button
              v-for="d in g.list"
              :key="d.id"
              class="px-2 py-0.5 rounded border border-slate-600 bg-slate-800 text-slate-100 hover:bg-slate-700"
              @click="pickedIds.push(d.id)"
            >
              {{ d.name }}
            </button>
          </div>
        </div>
        <div class="mb-2 text-xs text-slate-300">
          已选：{{ pickedEnemies.map((e) => e.name).join('、') || '（点上方敌人添加，可重复）' }}
        </div>
        <div class="flex gap-1.5">
          <button
            class="px-2 py-1 rounded bg-rose-600 text-white disabled:(opacity-40)"
            :disabled="!pickedIds.length"
            @click="applyEnemyPick"
          >
            设为下场敌人
          </button>
          <button
            class="px-2 py-1 rounded border border-slate-600 bg-slate-800 text-slate-100 hover:bg-slate-700"
            @click="pickedIds = []"
          >
            清空选择
          </button>
          <button
            class="px-2 py-1 rounded border border-slate-600 bg-slate-800 text-slate-100 hover:bg-slate-700"
            @click="clearEnemyPick"
          >
            取消指定
          </button>
        </div>
        <p class="mt-1.5 text-xs text-slate-400">只影响下一场战斗，种子不变；打完恢复默认。</p>
      </div>
      <button
        class="mt-1.5 block px-3 py-1.5 rounded text-sm border"
        :class="
          queuedEventText
            ? 'bg-violet-600 text-white border-violet-300'
            : 'bg-slate-800/90 text-slate-300 border-slate-600'
        "
        @click="eventPickOpen = !eventPickOpen"
      >
        下次事件：{{ queuedEventText ?? '默认' }}
      </button>
      <div
        v-if="eventPickOpen"
        class="mt-1.5 w-72 max-h-96 overflow-y-auto rounded border border-slate-600 bg-slate-900/95 p-2 text-sm text-slate-100"
      >
        <div class="flex flex-wrap gap-1">
          <button
            v-for="event in run.content.events ?? []"
            :key="event.id"
            class="px-2 py-0.5 rounded border border-slate-600 bg-slate-800 text-slate-100 hover:bg-slate-700"
            @click="applyEventPick(event.id)"
          >
            {{ event.title }}
          </button>
        </div>
        <button
          class="mt-2 px-2 py-1 rounded border border-slate-600 bg-slate-800 text-slate-100 hover:bg-slate-700"
          @click="applyEventPick()"
        >
          取消指定
        </button>
        <p class="mt-1.5 text-xs text-slate-400">
          点击事件即可指定；只影响下一个问号房，进入后恢复随机。
        </p>
      </div>
    </div>
  </div>
</template>

<style scoped>
.route {
  background-image: linear-gradient(#100f18ad, #100f18ad), url('../assets/vault.png');
}
.node {
  outline: none;
}
.selectable {
  cursor: pointer;
}
.tile-container {
  width: 100%;
  height: 100%;
  display: grid;
  place-items: center;
}
.tile {
  display: grid;
  place-items: center;
  width: var(--size);
  height: var(--size);
  border: 3px solid var(--type);
  background: #201c2b;
  box-shadow:
    inset 0 0 0 3px #100e1a,
    0 0 0 4px #100e1a,
    0 6px #08070f;
  font-size: 18px;
}
.tile svg,
.legend-icon svg {
  color: var(--type);
}
.boss .tile {
  width: 58px;
  height: 58px;
  font-size: 26px;
  background: #401d30;
}
.available .tile {
  background: #673629;
  border-color: var(--gold);
  outline: 3px solid var(--gold);
  outline-offset: 4px;
}
.available .tile svg {
  color: var(--gold);
}
.marked .tile {
  outline: 3px dashed #d5a2ff;
  outline-offset: 6px;
}
.here .tile {
  background: #153346;
  border-color: #83e7fa;
  outline: 3px solid #83e7fa;
  outline-offset: 4px;
}
.match .tile,
.selectable:is(:hover, :focus-visible) .tile {
  background: #583332;
  outline: 4px solid #ffe69c;
  outline-offset: 5px;
}
.legend {
  padding: 14px;
}
header {
  font-size: 19px;
  gap: 6px;
  margin: 0 0 10px;
}
.warning {
  text-align: center;
  color: #ff927b;
  font-size: 14px;
  margin-bottom: 6px;
}
.legend-item {
  display: flex;
  gap: 8px;
  align-items: center;
  background: transparent;
  color: var(--paper);
  padding: 3px;
  border: 2px solid transparent;
  font: inherit;
  cursor: pointer;
  --type: var(--c);
}
.legend-item.active {
  background: var(--stone);
  border-color: var(--c);
}
.legend-icon {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  background: var(--abyss);
  border: 2px solid var(--c);
  font-size: 13px;
}
.legend-label {
  flex: 1;
  font-weight: bold;
  text-align: left;
}
.legend-tip {
  margin: 12px 0 0;
  font-size: 14px;
  text-align: center;
  color: var(--muted);
}
.planned-bubble {
  display: flex;
  align-items: center;
  gap: 4px;
  height: 100%;
  padding: 0 8px;
  font-size: 13px;
  font-weight: 700;
  line-height: 1;
  color: #f3e8ff;
  white-space: nowrap;
}
</style>
