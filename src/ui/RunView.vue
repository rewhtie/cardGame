<script setup lang="ts">
import PixelFx from './vfx/PixelFx.vue'
import { computed, ref, watch } from 'vue'
import { fxBatch, fxTimes, lag } from '@/composables/useFx'
import { playSfx } from '@/composables/useSfx'
import type { CardDef } from '@/engine/types'
import CardAddFx from './CardAddFx.vue'
import CardRemoveFx from './CardRemoveFx.vue'
import { canEnchantCard, isForgeable, resolveCards } from '@/engine/enchant'
import { ENCHANTS } from '@/engine/enchants'
import { findNode, type NodeType } from '@/engine/map'
import {
  campfireSpecial,
  campfireSpecialBlocked,
  maxPotions,
  restHealAmount,
  type RunAction,
  type RunState,
} from '@/engine/run'
import { cards } from '@/data/cards'
import { relics } from '@/data/items'
import { relicPickSpec } from '@/engine/relics'
import AncientView from './AncientView.vue'
import BattleView from './BattleView.vue'
import CardPickView from './CardPickView.vue'
import EndView from './EndView.vue'
import EventView from './EventView.vue'
import ForgeView from './ForgeView.vue'
import MapView from './MapView.vue'
import HealFx from './HealFx.vue'
import HurtFx from './HurtFx.vue'
import PileButton from './PileButton.vue'
import PileModal from './PileModal.vue'
import PotionOfferModal from './PotionOfferModal.vue'
import PlaceholderView from './PlaceholderView.vue'
import RelicReveal from './RelicReveal.vue'
import RestView from './RestView.vue'
import RewardView from './RewardView.vue'
import ShopView from './ShopView.vue'
import TreasureView from './TreasureView.vue'
import RunHud from './RunHud.vue'
import RunProgress from './RunProgress.vue'
import { runProgress } from '@/engine/progress'

const props = defineProps<{ run: RunState }>()
const emit = defineEmits<{ send: [action: RunAction]; menu: []; retry: [] }>()

const progress = computed(() => runProgress(props.run))

const PLACEHOLDERS: Partial<Record<NodeType, { icon: string; label: string }>> = {
  event: { icon: '❓', label: '事件' },
  treasure: { icon: '🎁', label: '宝箱' },
}

const placeholder = computed(() => {
  const node = props.run.current ? findNode(props.run.map, props.run.current) : undefined
  return (node && PLACEHOLDERS[node.type]) ?? { icon: '❔', label: '未知房间' }
})
const healAmount = computed(() => restHealAmount(props.run))
const canForge = computed(() =>
  props.run.content.deck.some((id) => isForgeable(props.run.content.cards, id)),
)
/** 战斗中以战斗里的实时生命为准，其余界面用整局生命 */
const hudHp = computed(() =>
  props.run.screen === 'battle' && props.run.battle
    ? Math.max(0, props.run.battle.player.hp + lag.playerHp)
    : props.run.player.hp,
)
/** 战斗中显示战斗内的上限（讹会临时扣除），战斗外显示整局上限 */
const hudMaxHp = computed(() =>
  props.run.screen === 'battle' && props.run.battle ? props.run.battle.player.maxHp : props.run.player.maxHp,
)
/** 战斗中的玩家回合才能使用药水 */
const canUsePotion = computed(
  () => props.run.screen === 'battle' && props.run.battle?.phase === 'player',
)
const livingEnemies = computed(() => props.run.battle?.enemies.filter((e) => e.hp > 0).length ?? 0)
/** 拖拽药水时瞄准的敌人，交给战斗界面高亮 */
const aimEnemy = ref<number | null>(null)
const pickSpec = computed(() =>
  props.run.pendingRelic ? relicPickSpec(props.run.pendingRelic.id, props.run.pendingRelic.reward) : undefined,
)
const showDeck = ref(false)
/** 非地图界面从状态栏打开的地图预览 */
const showMap = ref(false)
const eventDef = computed(() => props.run.content.events?.find((e) => e.id === props.run.event?.id))
/** 事件选牌张数文字：一张 / 两张 / N 张 */
const eventPickCountText = computed(() => {
  const n = props.run.event?.pickCount ?? 1
  return n === 1 ? '一张' : n === 2 ? '两张' : `${n} 张`
})
const deckCards = computed(() => resolveCards(cards, props.run.content.deck))
const stigmaText = computed(() => {
  const id = props.run.stigmaCard
  const card = id ? resolveCards(props.run.content.cards, [id])[id] : undefined
  return card ? `【${card.name}】${card.text.replace(/\n/g, ' ')}` : undefined
})
const showHud = computed(() => props.run.screen !== 'victory' && props.run.screen !== 'defeat')

const removeFx = ref<{ key: number; card: CardDef; delay: number; index: number; total: number }[]>([])
let removeKey = 0
watch(fxBatch, (b) => {
  const times = fxTimes(b.events)
  const removed = b.events.flatMap((e, i) => {
    if (e.type !== 'cardRemoved') return []
    const card = resolveCards(props.run.content.cards, [e.cardId])[e.cardId]
    return card ? [{ card, delay: times[i] ?? 0 }] : []
  })
  removeFx.value.push(...removed.map((item, index) => ({
    ...item,
    key: ++removeKey,
    delay: item.delay + index * 120,
    index,
    total: removed.length,
  })))
})

// 任何来源的玩家回血（战斗、药水、遗物、火堆）统一播放全屏回血特效
const heal = ref({ key: 0, amount: 0, maxHp: false })
let healTimer: ReturnType<typeof setTimeout> | undefined
watch(fxBatch, (b) => {
  const healed = b.events.reduce(
    (sum, e) => (e.type === 'healed' && e.target === 'player' ? sum + e.amount : sum),
    0,
  )
  // 最大生命增长（火堆扎根）：同一特效，文案带"最大生命"
  const grown = b.events.reduce((sum, e) => (e.type === 'maxHpGained' ? sum + e.amount : sum), 0)
  const amount = healed > 0 ? healed : grown
  if (amount <= 0) return
  heal.value = { key: heal.value.key + 1, amount, maxHp: healed <= 0 }
  clearTimeout(healTimer)
  healTimer = setTimeout(() => (heal.value.amount = 0), 1100)
})

// 战斗外失去生命（事件代价 / 结果）统一播放全屏受伤特效；战斗内扣血由 BattleView 演出
const hurt = ref({ key: 0, amount: 0 })
let hurtTimer: ReturnType<typeof setTimeout> | undefined
watch(fxBatch, (b) => {
  const amount = b.events.reduce((sum, e) => (e.type === 'hpLost' ? sum + e.amount : sum), 0)
  if (amount <= 0) return
  hurt.value = { key: hurt.value.key + 1, amount }
  clearTimeout(hurtTimer)
  hurtTimer = setTimeout(() => (hurt.value.amount = 0), 900)
})

// 塞入状态牌 / 诅咒牌（敌人攻击、事件结果等）：卡牌弹出再飞向牌堆，让玩家感知到
const ADD_STAGGER_MS = 90
const ADD_FX_MS = 1400
const addFx = ref<{
  key: number
  items: { card: CardDef; delay: number; to: 'deck' | 'discard'; index: number }[]
}>({
  key: 0,
  items: [],
})
let addTimer: ReturnType<typeof setTimeout> | undefined
watch(fxBatch, (b) => {
  const times = fxTimes(b.events)
  if (props.run.screen === 'battle') return
  const pool = props.run.content.cards
  const items: { card: CardDef; delay: number; to: 'deck' | 'discard'; index: number }[] = []
  b.events.forEach((e, i) => {
    if (e.type !== 'cardAdded') return
    const card = pool[e.cardId] ?? props.run.content.cards[e.cardId]
    if (!card) return
    for (let k = 0; k < e.count; k++) {
      const index = items.length
      items.push({
        card,
        delay: (times[i] ?? 0) + index * ADD_STAGGER_MS,
        to: 'deck',
        index,
      })
    }
  })
  if (!items.length) return
  addFx.value = { key: addFx.value.key + 1, items }
  // 诅咒 / 状态牌弹出的那一刻响一声；战斗内外都走这里，避免重复
  items.forEach((x) => {
    const bad = x.card.rarity === 'curse' || x.card.rarity === 'status'
    setTimeout(
      () => void playSfx(bad ? 'battle.cardAdded.bad' : 'battle.cardAdded.normal'),
      x.delay,
    )
  })
  clearTimeout(addTimer)
  addTimer = setTimeout(
    () => (addFx.value.items = []),
    Math.max(...items.map((x) => x.delay)) + ADD_FX_MS + 100,
  )
})
</script>

<template>
  <div class="relative w-full h-full">
    <MapView
      v-if="run.screen === 'map'"
      :run="run"
      @choose="(id, god) => emit('send', { type: 'chooseNode', id, god })"
      @cheat-gold="emit('send', { type: 'cheatGold' })"
      @cheat-next="(enemies) => emit('send', { type: 'cheatNextBattle', enemies })"
      @cheat-event="(id) => emit('send', { type: 'cheatNextEvent', id })"
    />
    <AncientView
      v-else-if="run.screen === 'ancient'"
      :choices="run.ancientChoices"
      @choose="(id) => emit('send', { type: 'chooseAncient', id })"
    />
    <CardPickView
      v-else-if="run.screen === 'pick' && pickSpec && run.pendingRelic"
      :title="relics[run.pendingRelic.id]?.name ?? ''"
      :icon="relics[run.pendingRelic.id]?.icon"
      :hint="pickSpec.hint"
      :deck="run.content.deck"
      :cards="cards"
      :count="pickSpec.count"
      :eligible="(id: string) => pickSpec!.eligible(id, run.content.cards)"
      @confirm="(deckIndexes) => emit('send', { type: 'pickCards', deckIndexes })"
    />
    <CardPickView
      v-else-if="run.screen === 'eventPick' && run.event?.pick"
      :title="run.event.pick === 'enchant' ? `附魔「${ENCHANTS[run.event.enchant ?? '']?.name ?? ''}」` : `${run.event.pick === 'remove' ? '删除' : '升级'}${eventPickCountText}牌`"
      :hint="run.event.pick === 'enchant' ? '选择一张符合条件的牌附魔' : run.event.pick === 'remove' ? `选择${eventPickCountText}牌从牌组中永久删除` : `选择${eventPickCountText}牌升级`"
      :deck="run.content.deck"
      :cards="cards"
      :count="run.event.pickCount ?? 1"
      :eligible="(id: string) => run.event?.pick === 'enchant' ? canEnchantCard(run.content.cards, id, run.event.enchant ?? '') : run.event?.pick === 'remove' || isForgeable(run.content.cards, id)"
      @confirm="
        (deckIndexes) => emit('send', { type: 'eventPickCard', deckIndexes })
      "
    />
    <EventView
      v-else-if="run.screen === 'event' && eventDef"
      :run="run"
      :def="eventDef"
      @choose="(index) => emit('send', { type: 'chooseEventOption', index })"
      @leave="emit('send', { type: 'leave' })"
    />
    <BattleView
      v-else-if="run.screen === 'battle' && run.battle"
      :state="run.battle"
      :character="run.character"
      :aim="aimEnemy"
      :has-relics="run.relics.length > 0"
      @action="(action) => emit('send', { type: 'battle', action })"
      @continue="emit('send', { type: 'continue' })"
    />
    <TreasureView
      v-else-if="run.screen === 'reward' && findNode(run.map, run.current ?? '')?.type === 'treasure'"
      :run="run"
      @claim="(index) => emit('send', { type: 'claimReward', index })"
      @finish="emit('send', { type: 'finishRewards' })"
    />
    <RewardView
      v-else-if="run.screen === 'reward'"
      :run="run"
      @claim="(index, pick) => emit('send', { type: 'claimReward', index, pick })"
      @finish="emit('send', { type: 'finishRewards' })"
    />
    <RestView
      v-else-if="run.screen === 'rest'"
      :hp="run.player.hp"
      :max-hp="run.player.maxHp"
      :heal-amount="healAmount"
      :can-forge="canForge"
      :special="campfireSpecial(run)"
      :special-blocked="campfireSpecialBlocked(run)"
      @rest="emit('send', { type: 'rest' })"
      @forge="emit('send', { type: 'openForge' })"
      @special="emit('send', { type: 'campfireSpecial' })"
      @leave="emit('send', { type: 'leave' })"
    />
    <ForgeView
      v-else-if="run.screen === 'forge'"
      :deck="run.content.deck"
      :cards="cards"
      @pick="(deckIndex) => emit('send', { type: 'forgeCard', deckIndex })"
      @back="emit('send', { type: 'leave' })"
    />
    <ShopView
      v-else-if="run.screen === 'shop' && run.shop"
      :run="run"
      @buy="(kind, index) => emit('send', { type: 'buyShop', kind, index })"
      @remove="(deckIndex) => emit('send', { type: 'shopRemove', deckIndex })"
      @leave="emit('send', { type: 'leave' })"
    />
    <PlaceholderView
      v-else-if="run.screen === 'placeholder'"
      :icon="placeholder.icon"
      :label="placeholder.label"
      @leave="emit('send', { type: 'leave' })"
    />
    <EndView
      v-else
      :victory="run.screen === 'victory'"
      :seed="run.seed"
      :stigma="stigmaText"
      :progress="progress"
      @retry="emit('retry')"
      @menu="emit('menu')"
    />

    <div class="absolute inset-0 overflow-hidden pointer-events-none opacity-35" aria-hidden="true">
      <PixelFx v-if="run.screen === 'map'" fx="weather/falling-leaves" full loop ambient />
      <PixelFx v-else-if="run.screen === 'battle'" fx="weather/fireflies" full loop ambient />
      <PixelFx v-else-if="run.screen === 'event'" fx="weather/fog" full loop ambient />
      <PixelFx v-else-if="run.screen === 'shop'" fx="weather/god-rays" full loop ambient />
      <PixelFx v-else-if="run.screen === 'reward'" fx="ui/confetti" full :duration="1150" />
      <PixelFx :key="run.screen" fx="transitions/pixel-dissolve" full ambient :duration="355" />
    </div>
    <RunHud
      v-if="showHud"
      :hp="hudHp"
      :max-hp="hudMaxHp"
      :gold="run.screen === 'battle' && run.battle ? run.battle.gold : run.gold"
      :potions="run.potions"
      :relics="run.relics"
      :relic-state="run.battle?.relicState ?? run.relicState"
      :can-use="canUsePotion"
      :in-battle="run.screen === 'battle'"
      :living-enemies="livingEnemies"
      :stigma="stigmaText"
      :seed="run.seed"
      @use="(index, target) => emit('send', { type: 'usePotion', index, target })"
      @discard="(index) => emit('send', { type: 'discardPotion', index })"
      @aim="(i) => (aimEnemy = i)"
    >
      <template #progress><RunProgress :progress="progress" /></template>
      <!-- 牌组始终可查看；不在地图上时额外提供地图预览 -->
      <PileButton
        kind="draw"
        label="查看牌堆"
        tip="bottom"
        borderless
        small
        :count="run.content.deck.length"
        @click="showDeck = true"
      />
      <PileButton
        v-if="run.screen !== 'map'"
        kind="map"
        label="查看地图"
        tip="bottom"
        borderless
        small
        @click="showMap = true"
      />
    </RunHud>

    <PotionOfferModal
      v-if="run.potionOffer?.length && run.screen !== 'battle'"
      :offer="run.potionOffer"
      :held="run.potions"
      :capacity="maxPotions(run.relics)"
      @take="(index) => emit('send', { type: 'takePotion', index })"
      @skip="(index) => emit('send', { type: 'skipPotion', index })"
    />
    <Transition name="burn-backdrop">
      <div v-if="removeFx.length" class="burn-backdrop" aria-hidden="true" />
    </Transition>
    <CardRemoveFx
      v-for="it in removeFx"
      :key="it.key"
      :card="it.card"
      :delay="it.delay"
      :index="it.index"
      :total="it.total"
      @done="removeFx = removeFx.filter((item) => item.key !== it.key)"
    />
    <RelicReveal :cards="cards" />
    <HealFx v-if="heal.amount > 0" :key="heal.key" :amount="heal.amount" :max-hp="heal.maxHp" />
    <HurtFx v-if="hurt.amount > 0" :key="hurt.key" :amount="hurt.amount" />
    <template v-if="addFx.items.length">
      <CardAddFx
        v-for="(it, i) in addFx.items"
        :key="`${addFx.key}-${i}`"
        :card="it.card"
        :to="it.to"
        :delay="it.delay"
        :index="it.index"
        :total="addFx.items.length"
      />
    </template>

    <div v-if="showDeck" @pointerdown.stop @wheel.stop>
      <PileModal
        title="我的牌堆"
        :pile="run.content.deck"
        :cards="deckCards"
        @close="showDeck = false"
      />
    </div>

    <!-- 地图预览：只读，可拖动查看，不响应选点 -->
    <div
      v-if="showMap"
      class="absolute inset-0 z-[55] bg-black/85 flex items-center justify-center p-8"
      @pointerdown.stop
      @wheel.stop
    >
      <div
        class="relative w-full h-full max-w-[1280px] max-h-[720px] overflow-hidden rounded-xl border-2 border-amber-700/70 shadow-[0_0_60px_rgba(0,0,0,0.9)]"
      >
        <MapView :run="run" readonly />
        <button
          class="absolute top-2 right-2 z-20 flex items-center justify-center w-8 h-8 p-0 rounded-full cursor-pointer text-amber-100 bg-slate-900/85 border border-amber-500/60 hover:text-slate-900 hover:bg-amber-400 hover:rotate-90 transition"
          title="关闭"
          aria-label="关闭"
          @click="showMap = false"
        >
          <svg
            viewBox="0 0 16 16"
            class="w-4 h-4"
            fill="none"
            stroke="currentColor"
            stroke-width="2.2"
          >
            <path d="M3 3l10 10M13 3L3 13" stroke-linecap="round" />
          </svg>
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.burn-backdrop {
  position: absolute;
  inset: 0;
  z-index: 74;
  pointer-events: none;
  background: rgba(0, 0, 0, 0.7);
  backdrop-filter: grayscale(1);
}
.burn-backdrop-enter-active,
.burn-backdrop-leave-active { transition: opacity 150ms ease; }
.burn-backdrop-enter-from,
.burn-backdrop-leave-to { opacity: 0; }
@media (prefers-reduced-motion: reduce) {
  .burn-backdrop-enter-active,
  .burn-backdrop-leave-active { transition: none; }
}
</style>
