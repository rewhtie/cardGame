<script setup lang="ts">
import Emoji from '@/ui/Emoji.vue'
import { computed, nextTick, ref } from 'vue'
import { STATUSES, statusTip } from '@/engine/statuses'

export interface MechanismTip {
  icon: string
  name: string
  text: string
  note: string
  count?: number
}

const props = defineProps<{
  statuses: Record<string, number>
  vertical?: boolean
  mechanism?: MechanismTip
}>()

/**
 * 临时层数记账：temp:xxx（玩家，回合结束失去，层数为正）、restore:xxx（敌人被临时削减，回合结束恢复）、
 * hold:xxx（敌人持续到下次行动前，层数为正）。
 * 返回该状态临时部分的带符号数值：temp 为 +n，restore 为 -n。
 */
const tempOf = (id: string) =>
  (props.statuses['temp:' + id] ?? 0) +
  (props.statuses['hold:' + id] ?? 0) -
  (props.statuses['restore:' + id] ?? 0)
const tempText = (signed: number, id: string) =>
  props.statuses['hold:' + id]
    ? `下次行动前失去这 ${signed} 层`
    : signed > 0
      ? `回合结束时失去这 ${signed} 层`
      : `敌人回合结束时恢复这 ${-signed} 点`

/** 按注册表顺序显示，层数为 0 的不显示；整层都是临时的，直接在悬浮说明里写清空时点 */
const items = computed(() =>
  STATUSES.filter((d) => (props.statuses[d.id] ?? 0) !== 0).map((d) => {
    const stacks = props.statuses[d.id]!
    const temp = tempOf(d.id)
    return {
      def: d,
      stacks,
      tip: statusTip(d, stacks),
      tempNote: temp !== 0 && stacks === temp ? tempText(temp, d.id) : undefined,
    }
  }),
)

/** 同一个状态里永久和临时层数并存时，才合并出一个通用图标，悬浮时逐项列出临时部分 */
const temps = computed(() =>
  STATUSES.flatMap((d) => {
    const stacks = props.statuses[d.id] ?? 0
    const temp = tempOf(d.id)
    if (stacks === 0 || temp === 0 || stacks === temp) return []
    return [{ key: d.id, icon: d.icon, name: d.name, temp, perm: stacks - temp }]
  }),
)
const total = computed(() => temps.value.reduce((a, b) => a + Math.abs(b.temp), 0))

/** 竖排：图标 32px、间距 6px。先从底部向上排一列，排满 MIN_ROWS 个再换列，最多 MAX_COLS 列（图标再多就加高） */
const ICON = 32
const GAP_PX = 6
const MIN_ROWS = 5
const MAX_COLS = 3
const columnStyle = computed(() => {
  const count = items.value.length + (temps.value.length ? 1 : 0) + (props.mechanism ? 1 : 0)
  const rows = Math.max(MIN_ROWS, Math.ceil(count / MAX_COLS))
  return { maxHeight: `${rows * ICON + (rows - 1) * GAP_PX}px` }
})

/**
 * 悬浮说明：传送到 body + position:fixed 画在最上层（z-index 拉满）。
 * 留在图标里会被舞台的 overflow / 手牌（后绘制的兄弟节点、transform 叠层）裁掉或盖住。
 * 弹出方向按 下、右、左、上 的顺序取第一个完整落在视口内的：下方放不下（贴着屏幕底边）就先往右，
 * 右边也放不下再往左，最后才往上盖住模型；都放不下时取溢出最少的。
 */
type Side = 'bottom' | 'right' | 'left' | 'top'
const GAP = 8
const EDGE = 4
const SIDES: readonly Side[] = ['bottom', 'right', 'left', 'top']

const tipEl = ref<HTMLElement | null>(null)
const tip = ref<{
  x: number
  y: number
  side: Side
  kind: 'buff' | 'debuff'
  /** status：items 下标；temp：临时层数汇总 */
  mode: 'status' | 'temp' | 'mechanism'
  index: number
  ready: boolean
} | null>(null)

/** 四个方向各自的位置：下 / 上水平居中，左 / 右垂直居中 */
function place(side: Side, r: DOMRect, w: number, h: number) {
  return {
    left:
      side === 'right'
        ? r.right + GAP
        : side === 'left'
          ? r.left - GAP - w
          : r.left + r.width / 2 - w / 2,
    top:
      side === 'bottom'
        ? r.bottom + GAP
        : side === 'top'
          ? r.top - GAP - h
          : r.top + r.height / 2 - h / 2,
  }
}

function showTip(e: Event, mode: 'status' | 'temp' | 'mechanism', index: number) {
  const host = e.currentTarget as HTMLElement
  const kind: 'buff' | 'debuff' =
    mode !== 'status' ? 'buff' : items.value[index]?.def.kind === 'buff' ? 'buff' : 'debuff'
  tip.value = { x: 0, y: 0, side: 'right', kind, mode, index, ready: false }
  void nextTick(() => {
    const t = tipEl.value
    const s = tip.value
    if (!t || !s) return
    const r = host.getBoundingClientRect()
    const w = t.offsetWidth
    const h = t.offsetHeight
    const vw = window.innerWidth
    const vh = window.innerHeight
    let best: Side = 'bottom'
    let bestOver = Infinity
    for (const side of SIDES) {
      const { left, top } = place(side, r, w, h)
      const over =
        Math.max(0, EDGE - left) +
        Math.max(0, EDGE - top) +
        Math.max(0, left + w - (vw - EDGE)) +
        Math.max(0, top + h - (vh - EDGE))
      if (over === 0) {
        best = side
        break
      }
      if (over < bestOver) {
        bestOver = over
        best = side
      }
    }
    const { left, top } = place(best, r, w, h)
    tip.value = { ...s, side: best, x: left, y: top, ready: true }
  })
}

const hideTip = () => (tip.value = null)

/** 悬浮中的那条状态（临时层数汇总时为 null）；模板里只读这一个，避免反复下标访问 */
const tipItem = computed(() =>
  tip.value?.mode === 'status' ? (items.value[tip.value.index] ?? null) : null,
)
</script>

<template>
  <div
    v-if="mechanism || items.length || temps.length"
    class="flex gap-1.5"
    :class="vertical ? 'flex-col flex-wrap items-start content-start' : 'flex-wrap justify-center'"
    :style="vertical ? columnStyle : undefined"
  >
    <!-- 图标只负责触发：说明框传送到 body，见下方 Teleport -->
    <div
      v-if="mechanism"
      role="img"
      tabindex="0"
      :aria-label="`${mechanism.name}：${mechanism.text} ${mechanism.note}`"
      class="tip-host group relative w-8 h-8 flex items-center justify-center border-2 text-base cursor-help hover:z-30 is-buff"
      @focus="showTip($event, 'mechanism', 0)"
      @blur="hideTip"
      @mouseenter="(e: MouseEvent) => showTip(e, 'mechanism', 0)"
      @mouseleave="hideTip"
    >
      <Emoji :e="mechanism.icon" />
      <span v-if="mechanism.count !== undefined" class="stack">{{ mechanism.count }}</span>
    </div>
    <div
      v-for="(item, i) in items"
      :key="item.def.id"
      role="img"
      tabindex="0"
      :aria-label="`${item.def.name} ${item.stacks} 层`"
      class="tip-host group relative w-8 h-8 flex items-center justify-center border-2 text-base cursor-help hover:z-30"
      :class="item.def.kind === 'buff' ? 'is-buff' : 'is-debuff'"
      @focus="showTip($event, 'status', i)"
      @blur="hideTip"
      @mouseenter="(e: MouseEvent) => showTip(e, 'status', i)"
      @mouseleave="hideTip"
    >
      <Emoji :e="item.def.icon" />
      <!-- 数值型：显示层数本身；能力型：只有叠到 2 层以上才显示小号 ×N -->
      <span v-if="item.def.display !== 'count'" class="stack">
        {{ item.stacks }}
      </span>
      <span v-else-if="item.stacks > 1" class="stack"> ×{{ item.stacks }} </span>
    </div>
    <!-- 通用「临时层数」图标：只有同一状态永久、临时层数并存时才出现 -->
    <div
      v-if="temps.length"
      role="img"
      tabindex="0"
      :aria-label="`临时层数 ${total}`"
      class="tip-host group relative w-8 h-8 flex items-center justify-center border-2 text-base cursor-help hover:z-30 is-buff"
      @focus="showTip($event, 'temp', 0)"
      @blur="hideTip"
      @mouseenter="(e: MouseEvent) => showTip(e, 'temp', 0)"
      @mouseleave="hideTip"
    >
      <Emoji e="⏳" />
      <span class="stack">{{ total }}</span>
    </div>
  </div>

  <!-- 说明框：传送出舞台，position:fixed 画在最上层，不会被手牌盖住或被 overflow 裁掉 -->
  <Teleport to="body">
    <div
      v-if="tip"
      ref="tipEl"
      class="tip px-help"
      :class="[tip.kind === 'buff' ? 'tip-buff' : 'tip-debuff', { on: tip.ready }]"
      :data-side="tip.side"
      :style="{ left: tip.x + 'px', top: tip.y + 'px' }"
    >
      <template v-if="tip.mode === 'mechanism' && mechanism">
        <div class="tip-title">
          <Emoji :e="mechanism.icon" /> {{ mechanism.name }}
          <span class="tip-kind">机制</span>
        </div>
        <div class="tip-text">{{ mechanism.text }}</div>
        <div class="tip-duration">{{ mechanism.note }}</div>
      </template>
      <template v-else-if="tipItem">
        <div class="tip-title">
          <span class="text-base"><Emoji :e="tipItem.def.icon" /></span>
          <span>{{ tipItem.def.name }}</span>
          <span class="tip-kind">{{ tipItem.def.kind === 'buff' ? '增益' : '减益' }}</span>
        </div>
        <div class="tip-text">
          <template v-if="!tipItem.tip.plain && tipItem.tip.perLayer !== tipItem.def.text"
            ><b>每层：</b></template
          >{{ tipItem.tip.perLayer }}
        </div>
        <div v-if="tipItem.tip.total !== undefined" class="tip-text tip-total">
          <b>当前 {{ tipItem.stacks }} 层：</b>{{ tipItem.tip.total }}
        </div>
        <div class="tip-duration">{{ tipItem.tempNote ?? tipItem.tip.duration }}</div>
      </template>
      <template v-else-if="tip.mode === 'temp'">
        <div class="tip-title">
          <span class="text-base"><Emoji e="⏳" /></span>
          <span>临时层数</span>
          <span class="tip-kind">增益</span>
        </div>
        <div v-for="t in temps" :key="t.key" class="tip-text">
          <Emoji :e="t.icon" /> {{ t.name }}：永久 {{ t.perm }}，临时 {{ t.temp }}（{{
            tempText(t.temp, t.key)
          }}）
        </div>
        <div class="tip-duration">永久和临时层数同时存在的状态</div>
      </template>
    </div>
  </Teleport>
</template>

<style scoped>
.tip-host {
  border-color: var(--edge);
  background: #1c1924;
  box-shadow:
    inset 0 3px #ffffff17,
    0 2px #090810;
}
.is-buff {
  --edge: #68cfac;
}
.is-debuff {
  --edge: #f47c65;
}
.stack {
  position: absolute;
  right: -5px;
  bottom: -5px;
  padding: 0 2px;
  min-width: 15px;
  background: #100f18;
  border: 1px solid var(--edge);
  color: white;
  font-size: 11px;
  font-weight: 800;
  text-align: center;
  line-height: 14px;
}

/* 传送到 body 的说明框：fixed + 最大 z-index，任何面板 / 手牌都盖不住；
   坐标由 showTip 算好写进 left / top，方向只决定小三角的位置 */
.tip {
  position: fixed;
  z-index: 2147483647;
  width: max-content;
  max-width: 13rem;
  padding: 0.5rem 0.7rem 0.55rem;
  text-align: left;
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.08s;
}
.tip.on {
  opacity: 1;
}
/* 小三角：贴向图标那一侧的边中点 */
.tip::before {
  content: '';
  position: absolute;
  top: -5px;
  left: 50%;
  width: 8px;
  height: 8px;
  background: #100f18;
  border-top: 1px solid var(--tip-color);
  border-left: 1px solid var(--tip-color);
  transform: translateX(-50%) rotate(45deg);
}
.tip[data-side='top']::before {
  top: auto;
  bottom: -5px;
  border: 0;
  border-bottom: 1px solid var(--tip-color);
  border-right: 1px solid var(--tip-color);
}
.tip[data-side='right']::before {
  top: 50%;
  left: -5px;
  border: 0;
  border-left: 1px solid var(--tip-color);
  border-bottom: 1px solid var(--tip-color);
  transform: translateY(-50%) rotate(45deg);
}
.tip[data-side='left']::before {
  top: 50%;
  left: auto;
  right: -5px;
  border: 0;
  border-top: 1px solid var(--tip-color);
  border-right: 1px solid var(--tip-color);
  transform: translateY(-50%) rotate(45deg);
}
.tip-buff {
  --tip-color: #34d399;
}
.tip-debuff {
  --tip-color: #f87171;
}
.tip-title {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  font-size: 0.9rem;
  font-weight: 700;
  color: var(--tip-color);
  letter-spacing: 0.08em;
  white-space: nowrap;
}
.tip-kind {
  margin-left: auto;
  padding: 0 0.35rem;
  font-size: 0.65rem;
  font-weight: 600;
  letter-spacing: 0.1em;
  color: #18100c;
  background: var(--tip-color);
}
.tip-text {
  margin-top: 0.35rem;
  padding-top: 0.35rem;
  font-size: 0.8rem;
  line-height: 1.45;
  color: #f1e6d4;
  border-top: 1px solid rgba(255, 255, 255, 0.12);
}
.tip-total {
  margin-top: 0.2rem;
  padding-top: 0;
  border-top: 0;
}
.tip-duration {
  margin-top: 0.3rem;
  font-size: 0.72rem;
  color: var(--tip-color);
}
</style>
