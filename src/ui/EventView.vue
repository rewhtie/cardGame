<script setup lang="ts">
import Emoji from '@/ui/Emoji.vue'
import { computed, ref } from 'vue'
import { optionDisabled, type EventDef } from '@/engine/event'
import type { RunState } from '@/engine/run'
import type { CardDef } from '@/engine/types'
import { relics } from '@/data/items'
import { statusById } from '@/engine/statuses'
import CardView from './CardView.vue'

const props = defineProps<{ run: RunState; def: EventDef }>()
defineEmits<{ choose: [index: number]; leave: [] }>()

const chosen = computed(() => props.run.event?.optionIndex != null)
const options = computed(() =>
  props.def.options.map((opt) => ({ label: opt.label, reason: optionDisabled(props.run, opt) })),
)

const cardByName = computed(() =>
  Object.fromEntries(Object.values(props.run.content.cards).map((c) => [c.name, c])),
)

/** 悬浮说明：卡牌显示牌面；遗物、敌人显示文字框 */
type Term = { card: CardDef } | { info: { icon?: string; name: string; lines: string[] } }

const relicByName = Object.fromEntries(Object.values(relics).map((r) => [r.name, r]))

/** 本事件战斗里出现的敌人 */
const enemyByName = computed(() =>
  Object.fromEntries(
    props.def.options
      .flatMap((o) => o.outcomes)
      .flatMap((o) => (o.type === 'battle' ? (o.enemies ?? []) : []))
      .map((e) => [e.name, e]),
  ),
)

function term(name: string): Term | undefined {
  const note = props.def.notes?.[name]
  const card = cardByName.value[name]
  if (card) return { card }
  const relic = relicByName[name]
  if (relic)
    return {
      info: { icon: relic.icon, name: relic.name, lines: [relic.text, ...(note ? [note] : [])] },
    }
  const enemy = enemyByName.value[name]
  if (enemy) {
    const statuses = Object.keys(enemy.startStatuses ?? {})
      .map((id) => statusById[id])
      .filter((st): st is NonNullable<typeof st> => !!st?.text)
      .map((st) => `【${st.name}】${st.text}`)
    return {
      info: {
        icon: enemy.icon,
        name: `${enemy.name}（生命 ${enemy.maxHp}）`,
        lines: [...statuses, ...(note ? [note] : [])],
      },
    }
  }
  if (note) return { info: { name, lines: [note] } }
}

/** 把文字里的【名字】切出来；能对上卡牌 / 遗物 / 敌人 / 备注的加下划线 + 悬浮说明 */
function parts(label: string) {
  return label
    .split(/(【.+?】)/)
    .filter(Boolean)
    .map((text) => {
      const name = /^【(.+)】$/.exec(text)?.[1]
      return { text, term: name ? term(name) : undefined }
    })
}

/** 悬浮中的预览（视口坐标，文字左侧垂直居中）；null 表示不显示 */
const tip = ref<({ x: number; y: number; right: boolean } & Term) | null>(null)
function showTip(ev: MouseEvent, t: Term) {
  const r = (ev.currentTarget as HTMLElement).getBoundingClientRect()
  // 牌高约 13rem，夹在视口内避免被上下边缘截掉
  const half = 'card' in t ? 112 : 60
  const y = Math.min(Math.max(r.top + r.height / 2, half + 8), window.innerHeight - half - 8)
  tip.value = { x: r.left < 280 ? r.right + 12 : r.left - 12, y, right: r.left < 280, ...t }
}
</script>

<template>
  <div class="pixel px-room scene">
    <div class="story px-panel">
      <div class="intro">
        <span class="orb px-frame"><Emoji :e="def.icon" /></span>
        <span class="px-heading">{{ def.title }}</span>
        <p class="desc">
          <template v-for="(p, j) in parts(def.text)" :key="j">
            <span
              v-if="p.term"
              class="term"
              @mouseenter="showTip($event, p.term)"
              @mouseleave="tip = null"
              >{{ p.text }}</span
            >
            <template v-else>{{ p.text }}</template>
          </template>
        </p>
      </div>

      <div class="options">
        <template v-if="!chosen">
          <button
            v-for="(opt, i) in options"
            :key="i"
            class="px-button option"
            :disabled="opt.reason !== null"
            @click="$emit('choose', i)"
          >
            <span>
              <template v-for="(p, j) in parts(opt.label)" :key="j">
                <span
                  v-if="p.term"
                  class="term"
                  @mouseenter="showTip($event, p.term)"
                  @mouseleave="tip = null"
                  >{{ p.text }}</span
                >
                <template v-else>{{ p.text }}</template>
              </template> </span
            ><small v-if="opt.reason">{{ opt.reason }}</small>
          </button>
        </template>
        <template v-else
          ><div v-if="run.event?.result.length" class="outcomes">
            <p v-for="(line, i) in run.event.result" :key="i">{{ line }}</p>
          </div>
          <button class="px-button primary" @click="$emit('leave')">继续</button></template
        >
      </div>
    </div>

    <!-- 卡牌预览：传送到 body，避免被舞台的 transform / 裁剪影响 -->
    <Teleport to="body">
      <div
        v-if="tip"
        class="card-tip"
        :class="{ right: tip.right }"
        :style="{ left: tip.x + 'px', top: tip.y + 'px' }"
      >
        <CardView v-if="'card' in tip" :card="tip.card" :playable="true" />
        <div v-else class="pixel px-panel info-tip">
          <div class="font-bold mb-1">
            <Emoji v-if="tip.info.icon" :e="tip.info.icon" /> {{ tip.info.name }}
          </div>
          <p v-for="(line, k) in tip.info.lines" :key="k">{{ line }}</p>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.scene {
  display: grid;
  grid-template-rows: minmax(0, 1fr);
  place-items: center;
  padding: 108px 36px 28px;
}
.story {
  width: 964px;
  display: grid;
  grid-template-columns: 360px 1fr;
  gap: 28px;
  padding: 28px;
  max-height: 100%;
  overflow: auto;
  font-size: 18px;
  line-height: 1.65;
}
.intro {
  border-right: 2px solid #614452;
  padding: 12px 28px 12px 0;
  align-self: center;
}
.orb {
  margin: 0 auto 18px;
  width: 106px;
  height: 106px;
  font-size: 64px;
  border-color: var(--bronze);
}
.desc {
  margin: 16px 0 0;
}
.options {
  display: grid;
  align-content: center;
  gap: 15px;
}
.option {
  text-align: left;
  border-left: 5px solid var(--bronze);
  padding: 14px 18px;
  line-height: 1.55;
}
.option:disabled {
  opacity: 0.72;
  background: #211c29;
}
small {
  display: block;
  color: #ff9e84;
}
.outcomes {
  color: var(--gold);
  padding: 10px 20px;
  background: var(--abyss);
}
.outcomes p {
  margin: 4px 0;
}
.term {
  cursor: help;
  text-decoration: underline;
  text-underline-offset: 4px;
  color: var(--gold);
}
.info-tip {
  width: 16rem;
  font-size: 15px;
  line-height: 1.5;
}
.card-tip {
  position: fixed;
  z-index: 2147483647;
  transform: translate(-100%, -50%);
  pointer-events: none;
}
.card-tip.right {
  transform: translateY(-50%);
}
</style>
