<script setup lang="ts">
import Emoji from '@/ui/Emoji.vue'
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { cards, colorlessAllIds } from '@/data/cards'
import { characters } from '@/data/characters'
import { potions, relics } from '@/data/items'
import type { Rarity } from '@/engine/types'
import { upgradeCard } from '@/engine/enchant'
import { useGodMode } from '@/composables/useGodMode'
import { useRun } from '@/composables/useRun'
import { useDevHotState } from '@/composables/useDevHotState'
import { enemyCatalog } from '@/data/enemies'
import { ROLES } from '@/data/enemySpec'
import { STATUSES, statusTip, statusById } from '@/engine/statuses'
import { enemySprite, enemySpriteFlipped } from './enemySprites'
import PixelTabs from './pixel/PixelTabs.vue'
import PixelButton from './pixel/PixelButton.vue'

import UpgradableCard from './UpgradableCard.vue'

const FxGallery = defineAsyncComponent(() => import('./vfx/FxGallery.vue'))
const showFx = ref(false)

defineEmits<{ close: [] }>()

const sections = { card: '卡牌', relic: '遗物', potion: '药水', monster: '怪物', status: '状态' }
const section = ref<keyof typeof sections>('card')
type Tab = Rarity | 'colorless'
const tabs: { value: Tab; label: string }[] = [
  { value: 'gold', label: '金卡' },
  { value: 'blue', label: '蓝卡' },
  { value: 'white', label: '白卡' },
  { value: 'colorless', label: '无色' },
  { value: 'status', label: '状态牌' },
  { value: 'curse', label: '诅咒牌' },
]
const tab = ref<Tab>('gold')
const jobs = [
  { value: '', label: '全部' },
  ...characters.map((c) => ({ value: c.id, label: c.name })),
]
const charId = ref('')
const role = ref('')
const kind = ref('')
useDevHotState(import.meta.hot, 'codex', { section, tab, charId, role, kind })
const character = computed(() => characters.find((c) => c.id === charId.value))
const colorlessSet = new Set(colorlessAllIds)
/**
 * 无色牌不分金蓝白，只出现在「无色」分页；金 / 蓝 / 白分页只放职业牌。
 * 选了职业时只放本职业的牌（职业卡池里混着的无色牌不算）
 */
const cardsOf = (t: Rarity | 'colorless') => {
  if (t === 'colorless') return Object.values(cards).filter((c) => colorlessSet.has(c.id))
  return Object.values(cards).filter(
    (c) =>
      c.rarity === t &&
      (t === 'status' ||
        t === 'curse' ||
        (!colorlessSet.has(c.id) && (!character.value || character.value.allCards.includes(c.id)))),
  )
}

const groups = computed(() =>
  tabs
    .filter((t) => !character.value || t.value !== 'colorless')
    .map((t) => ({ ...t, list: cardsOf(t.value) })),
)
const visibleTabs = computed(() =>
  groups.value.map(({ value, label, list }) => ({ value, label, count: list.length })),
)
watch(visibleTabs, (list) => {
  if (!list.some((t) => t.value === tab.value)) tab.value = 'gold'
})
const cardList = computed(() => groups.value.find((t) => t.value === tab.value)?.list ?? [])
const itemList = computed(() => {
  if (section.value === 'potion') return Object.values(potions)
  const c = character.value
  return Object.values(relics).filter(
    (r) => !c || c.relics.includes(r.id) || c.exclusiveRelics?.includes(r.id),
  )
})
const roleNames = { monster: '普通', elite: '精英', boss: '首领', other: '其他' }
const roles = [
  { value: '', label: '全部' },
  ...ROLES.map((value) => ({ value, label: roleNames[value] })),
]
const enemies = computed(() => enemyCatalog.filter((e) => !role.value || role.value === e.role))
const kinds = [
  { value: '', label: '全部' },
  { value: 'buff', label: '增益与机制' },
  { value: 'debuff', label: '负面状态' },
]
const statuses = computed(() =>
  STATUSES.filter((d) => !kind.value || kind.value === d.kind).map((d) => ({
    ...d,
    tip: statusTip(d, 1),
  })),
)
const count = computed(() => {
  switch (section.value) {
    case 'card':
      return cardList.value.length
    case 'monster':
      return enemies.value.length
    case 'status':
      return statuses.value.length
    default:
      return itemList.value.length
  }
})
// 上帝模式（仅开发）：对局中可在图鉴里直接获得卡牌 / 药水 / 遗物
const { run, send } = useRun()
const { godMode } = useGodMode()
const canGrant = computed(() => godMode.value && !!run.value && run.value.screen !== 'battle')
const granted = ref('')
function grant(kind: 'card' | 'potion' | 'relic', id: string) {
  const before = run.value
  send({ type: 'cheatGrant', kind, id })
  const name =
    (kind === 'card' ? cards[id] : kind === 'potion' ? potions[id] : relics[id])?.name ?? id
  const fail =
    run.value?.screen === 'battle'
      ? '战斗中无法加入'
      : kind === 'potion'
        ? '药水栏已满'
        : '无法获得'
  granted.value =
    run.value === before
      ? fail
      : run.value?.screen === 'pick'
        ? '请关闭设置，选择要处理的牌'
        : `已加入：${name}`
  setTimeout(() => (granted.value = ''), 2500)
}
</script>

<template>
  <FxGallery v-if="showFx" @close="showFx = false" />
  <section v-else class="codex pixel">
    <nav class="px-panel" aria-label="图鉴分类">
      <h1 class="px-heading">冒险图鉴</h1>
      <PixelButton
        v-for="(name, id) in sections"
        :key="id"
        :icon="id"
        :aria-label="name"
        :aria-pressed="section === id"
        @click="section = id"
        >{{ name }}</PixelButton
      >
      <PixelButton icon="fx" @click="showFx = true">特效图鉴</PixelButton>
    </nav>
    <main class="px-panel">
      <header>
        <h2>
          {{ sections[section] }} <span class="px-badge">{{ count }}</span>
        </h2>
        <PixelTabs
          v-if="section === 'card' || section === 'relic'"
          v-model="charId"
          :items="jobs"
          aria-label="职业筛选"
        />
        <PixelTabs
          v-if="section === 'monster'"
          v-model="role"
          :items="roles"
          aria-label="怪物类型"
        />
        <PixelTabs
          v-if="section === 'status'"
          v-model="kind"
          :items="kinds"
          aria-label="状态类型"
        />
        <PixelButton aria-label="关闭" variant="danger" tip="关闭图鉴" @click="$emit('close')"
          >✕</PixelButton
        >
      </header>
      <PixelTabs
        v-if="section === 'card'"
        v-model="tab"
        aria-label="卡牌类型"
        :items="visibleTabs"
      />
      <div :key="[section, tab, charId, kind, role].join(':')" class="entries" :class="section">
        <p v-if="!count">暂无对应条目</p>
        <template v-else-if="section === 'card'">
          <div v-for="card in cardList" :key="card.id" class="card-slot">
            <UpgradableCard
              :card="card"
              :upgraded="
                card.rarity === 'curse' || card.rarity === 'status' ? undefined : upgradeCard(card)
              "
            />
            <PixelButton v-if="canGrant" @click="grant('card', card.id)">加入</PixelButton>
          </div>
        </template>
        <template v-else-if="section === 'monster'">
          <article v-for="{ def, role: rank } in enemies" :key="def.id" class="archive-entry">
            <div class="px-frame">
              <img
                v-if="enemySprite(def.id)"
                :src="enemySprite(def.id)"
                :class="{ flip: enemySpriteFlipped(def.id) }"
                alt=""
              /><Emoji v-else :e="def.icon ?? '👹'" />
            </div>
            <h3>
              {{ def.name }} <span class="px-badge">{{ roleNames[rank] }}</span>
            </h3>
            <p>生命 {{ def.maxHp }}</p>
            <small v-for="(n, key) in def.startStatuses" :key="key"
              >{{ statusById[key]?.name ?? key }} ×{{ n }}
            </small>
          </article>
        </template>
        <template v-else-if="section === 'status'">
          <article v-for="d in statuses" :key="d.id" class="archive-entry">
            <span class="px-frame"><Emoji :e="d.icon" /></span>
            <div>
              <h3>
                {{ d.name }}
                <span class="px-badge">{{ d.kind === 'buff' ? '增益 / 机制' : '负面' }}</span>
              </h3>
              <p>{{ d.tip.perLayer }}</p>
              <small>{{ d.tip.duration }}</small>
            </div>
          </article>
        </template>
        <template v-else>
          <article v-for="r in itemList" :key="r.id" class="archive-entry">
            <span class="px-frame"><Emoji :e="r.icon" /></span>
            <div>
              <h3>{{ r.name }}</h3>
              <p>{{ r.text }}</p>
              <small v-if="r.lore">{{ r.lore }}</small>
            </div>
            <PixelButton
              v-if="canGrant"
              @click="grant(section === 'potion' ? 'potion' : 'relic', r.id)"
              >加入</PixelButton
            >
          </article>
        </template>
      </div>
      <footer
        v-if="section === 'card' || (canGrant && section !== 'status' && section !== 'monster')"
      >
        <span v-if="section === 'card'"
          >右键或长按卡牌查看锻造与成长效果，状态牌和诅咒牌无法锻造。</span
        >
        <span v-if="canGrant" role="status">{{ granted || '上帝模式：点击「加入」直接获得' }}</span>
      </footer>
    </main>
  </section>
</template>
<style scoped>
.codex {
  position: absolute;
  inset: 0;
  z-index: 30;
  display: grid;
  grid-template-columns: 205px minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  gap: 16px;
  padding: 20px;
  font-size: 17px;
}
nav,
main {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
nav {
  background: #1a1724;
}
h1,
h2,
h3,
p {
  margin: 0;
}
h1 {
  font-size: 24px;
  gap: 6px;
  min-height: 64px;
}
nav button {
  display: flex;
  align-items: center;
  gap: 14px;
  font-size: 19px;
  padding: 14px;
  background: var(--slate);
  border-color: #51404c;
}
nav button[aria-pressed='true']::after {
  content: '';
  width: 10px;
  height: 10px;
  background: var(--gold);
  transform: rotate(45deg);
  margin-left: auto;
}
nav button:last-child {
  margin-top: auto;
}
main {
  padding: 20px;
}
header,
footer {
  display: flex;
  align-items: center;
  gap: 30px;
}
header {
  border-bottom: 2px solid #624852;
  padding-bottom: 14px;
}
header > button {
  margin-left: auto;
}
h2,
h3 {
  color: var(--gold);
}
h2 {
  font-size: 24px;
}
.px-badge {
  vertical-align: middle;
}
.entries {
  flex: 1;
  overflow: auto;
  display: grid;
  align-content: start;
  gap: 12px;
  padding: 10px;
  background: #14121e;
  border: 2px solid var(--ink);
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.entries.card {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 16px;
  padding: 18px 8px;
}
.card-slot {
  display: grid;
  justify-items: center;
  gap: 8px;
}
.archive-entry {
  display: flex;
  align-items: center;
  gap: 16px;
  background: var(--slate);
  padding: 14px;
  border: 2px solid #483849;
  box-shadow:
    inset 0 3px #ffffff08,
    0 3px var(--ink);
}
.archive-entry button {
  flex: none;
  margin-left: auto;
}
.px-frame {
  font-size: 36px;
  flex: none;
  min-width: 68px;
  height: 68px;
}
p {
  line-height: 1.45;
  margin: 4px 0;
}
small,
footer {
  color: var(--muted);
  font-size: 15px;
}
.monster {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}
.monster article {
  display: block;
  text-align: center;
}
.monster .px-frame {
  height: 140px;
  margin-bottom: 8px;
  background: linear-gradient(#181521 78%, #463044 78% 81%, #302535 81%);
}
img {
  height: 118px;
  max-width: 100%;
  object-fit: contain;
  object-position: bottom;
}
.flip {
  transform: scaleX(-1);
}
footer {
  justify-content: space-between;
}
</style>
