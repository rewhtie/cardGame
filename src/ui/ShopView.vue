<script setup lang="ts">
import PixelIcon from './pixel/PixelIcon.vue'
import Emoji from '@/ui/Emoji.vue'
import { computed, nextTick, onBeforeUnmount, ref } from 'vue'
import { cards } from '@/data/cards'
import { playSfx } from '@/composables/useSfx'
import { potions, relics } from '@/data/items'
import { upgradeCard } from '@/engine/enchant'
import { maxPotions, type RunState } from '@/engine/run'
import { SHOP_CLASS_CARDS, type ShopItem } from '@/engine/shop'
import CardPickView from './CardPickView.vue'
import UpgradableCard from './UpgradableCard.vue'
import HoverTip from './HoverTip.vue'
import ShopPrice from './ShopPrice.vue'

const props = defineProps<{ run: RunState }>()
const emit = defineEmits<{
  buy: [kind: 'card' | 'relic' | 'potion', index: number]
  remove: [deckIndex: number]
  leave: []
}>()

const removing = ref(false)

/**
 * 顶部让位：状态栏有无遗物行高度不同（约 100 / 53px），商店内容整块排在它下面，
 * 不能像以前那样从 3rem 处开始——矮画布上整块内容被垂直居中，标题会顶进状态栏。
 */
const shopTop = computed(() => (props.run.relics.length ? '7rem' : '4.75rem'))

const shop = () => props.run.shop!
const canAfford = (item: ShopItem) => !item.sold && props.run.gold >= item.price
const potionFull = () => props.run.potions.length >= maxPotions(props.run.relics)

/** 买不起：被点的价格抖一下，并提示金币不足 */
const shaking = ref('')
const notice = ref('')
let shakeTimer = 0
let noticeTimer = 0
async function poor(key: string) {
  void playSfx('run.shop.poor')
  shaking.value = ''
  await nextTick() // 先清空再赋值，连点时动画才会重播
  shaking.value = key
  clearTimeout(shakeTimer)
  shakeTimer = window.setTimeout(() => (shaking.value = ''), 450)
  // 提示的消失时间定死：显示期间再点不会续期
  if (notice.value) return
  notice.value = '金币不足'
  noticeTimer = window.setTimeout(() => (notice.value = ''), 1500)
}
// 音效面板复现"买不起"场景时需要从外部触发一次
defineExpose({ poor })
onBeforeUnmount(() => {
  clearTimeout(shakeTimer)
  clearTimeout(noticeTimer)
})
/** 右键预览升级后的牌面；诅咒 / 状态牌没有升级版 */
const upgradedOf = (id: string) => {
  const card = cards[id]!
  return card.rarity === 'curse' || card.rarity === 'status' ? undefined : upgradeCard(card)
}

function buy(item: ShopItem, kind: 'card' | 'relic' | 'potion', i: number) {
  if (item.sold) return
  if (!canAfford(item)) return void poor(`${kind}${i}`)
  emit('buy', kind, i)
}
function startRemove() {
  if (shop().removed) return
  if (props.run.gold < shop().removeCost) return void poor('remove')
  removing.value = true
}
</script>

<template>
  <div class="shop pixel px-room" :style="{ '--shop-top': shopTop }">
    <CardPickView
      v-if="removing"
      title="删除一张牌"
      :hint="`支付 ${shop().removeCost} 金币，永久删除一张牌`"
      :deck="run.content.deck"
      :cards="cards"
      :count="1"
      :eligible="() => true"
      cancellable
      @cancel="removing = false"
      @confirm="
        (idx) => {
          removing = false
          emit('remove', idx[0] ?? -1)
        }
      "
    />

    <aside class="px-panel" :inert="removing">
      <PixelIcon name="shop" />
      <h1 class="px-heading">商店</h1>
      <span class="balance">持有 {{ run.gold }} 金币</span>
      <span>药水 {{ run.potions.length }} / {{ maxPotions(run.relics) }}</span>
      <small v-if="potionFull()">药水栏已满</small>
      <button class="px-button primary" @click="emit('leave')">离开商店</button>
    </aside>
    <div class="inventory" :inert="removing">
      <div class="rows">
        <div
          v-for="(group, row) in [
            shop().cards.slice(0, SHOP_CLASS_CARDS),
            shop().cards.slice(SHOP_CLASS_CARDS),
          ]"
          :key="row"
          class="row px-panel"
        >
          <div class="group" :aria-label="row ? '无色卡' : '职业卡'">
            <div v-for="(item, i) in group" :key="i" class="slot">
              <template v-if="item">
                <div
                  :class="{
                    sold: item.sold,
                    shake: shaking === `card${row * SHOP_CLASS_CARDS + i}`,
                  }"
                >
                  <UpgradableCard
                    :card="cards[item.id]!"
                    :upgraded="upgradedOf(item.id)"
                    @click="buy(item, 'card', row * SHOP_CLASS_CARDS + i)"
                  />
                </div>
                <ShopPrice
                  :item="item"
                  :gold="run.gold"
                  :class="{ shake: shaking === `card${row * SHOP_CLASS_CARDS + i}` }"
                />
              </template>
              <div v-else class="empty-card px-frame">{{ row ? '无色卡' : '职业卡' }}</div>
            </div>
          </div>
          <template v-if="row">
            <div class="shelf">
              <div class="aisle">
                <span class="label">遗物</span>
                <div v-for="(item, i) in shop().relics" :key="item.id" class="slot">
                  <HoverTip
                    :icon="relics[item.id]?.icon ?? ''"
                    :name="relics[item.id]?.name ?? item.id"
                    :text="relics[item.id]?.text ?? ''"
                    :lore="relics[item.id]?.lore"
                    tag="遗物"
                  >
                    <button
                      class="item px-button"
                      :class="{ sold: item.sold, shake: shaking === `relic${i}` }"
                      :aria-label="relics[item.id]?.name"
                      :disabled="item.sold"
                      @click="buy(item, 'relic', i)"
                    >
                      <Emoji :e="relics[item.id]?.icon" />
                    </button>
                  </HoverTip>
                  <ShopPrice
                    :item="item"
                    :gold="run.gold"
                    :class="{ shake: shaking === `relic${i}` }"
                  />
                </div>
              </div>
              <div class="aisle">
                <span class="label">药水</span>
                <div v-for="(item, i) in shop().potions" :key="i" class="slot">
                  <HoverTip
                    :icon="potions[item.id]?.icon ?? ''"
                    :name="potions[item.id]?.name ?? item.id"
                    :text="potions[item.id]?.text ?? ''"
                    tag="药水"
                  >
                    <button
                      class="item px-button"
                      :class="{ sold: item.sold, shake: shaking === `potion${i}` }"
                      :aria-label="potions[item.id]?.name"
                      :disabled="item.sold || potionFull()"
                      @click="buy(item, 'potion', i)"
                    >
                      <Emoji :e="potions[item.id]?.icon" />
                    </button>
                  </HoverTip>
                  <ShopPrice
                    :item="item"
                    :gold="run.gold"
                    :class="{ shake: shaking === `potion${i}` }"
                  />
                </div>
              </div>
              <div class="slot remove-slot">
                <button
                  class="item px-button danger remove"
                  :class="{ sold: shop().removed, shake: shaking === 'remove' }"
                  :disabled="shop().removed"
                  title="删除一张牌"
                  @click="startRemove"
                >
                  <Emoji e="🗑️" />
                </button>
                <span
                  class="price"
                  :class="{
                    poor: !shop().removed && run.gold < shop().removeCost,
                    shake: shaking === 'remove',
                  }"
                >
                  <template v-if="shop().removed">已使用</template
                  ><template v-else>删牌 <Emoji e="💰" /> {{ shop().removeCost }}</template>
                </span>
              </div>
            </div>
          </template>
        </div>
      </div>
    </div>
    <Transition name="notice">
      <div v-if="notice" class="notice">{{ notice }}</div>
    </Transition>
  </div>
</template>

<style scoped>
.shop {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 22px;
  padding: var(--shop-top) 0 16px;
}
aside {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 16px;
  width: 216px;
  font-size: 18px;
  padding: 24px 16px;
}
aside svg {
  font-size: 46px;
}
h1 {
  margin: 0;
  width: 100%;
}
.balance {
  color: var(--gold);
  font-weight: 700;
}
small {
  color: #ff9e84;
}
aside button {
  margin-top: 14px;
  width: 100%;
  padding: 12px;
}
/* 只有货架滚动，余额和离开按钮始终可用。 */
.inventory {
  max-height: 100%;
  overflow: auto;
  overscroll-behavior: contain;
  padding: 6px 14px 10px 6px;
}
.rows {
  display: grid;
  gap: 14px;
}
.row {
  display: flex;
  gap: 24px;
  align-items: center;
  padding: 16px 20px 12px;
}
.group {
  display: flex;
  gap: 26px;
}
.shelf {
  display: grid;
  grid-template-columns: 1fr 100px;
  gap: 14px;
  align-items: center;
  flex: 1;
}
.aisle {
  display: flex;
  gap: 8px;
  align-items: center;
}
.label {
  writing-mode: vertical-rl;
  letter-spacing: 5px;
  font-weight: bold;
  color: var(--gold);
  border-left: 2px solid var(--bronze);
  padding: 6px;
}
.aisle .slot {
  width: 84px;
}
.remove-slot {
  grid-column: 2;
  grid-row: 1/3;
}
.slot {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}
.item {
  width: 68px;
  height: 68px;
  padding: 4px;
  font-size: 34px;
}
.price {
  font-weight: bold;
  color: var(--gold);
}
.price.poor {
  color: #efa593;
}
.sold {
  opacity: 0.32;
  pointer-events: none;
}
.empty-card {
  width: 144px;
  height: 208px;
  color: var(--muted);
}
.shelf :deep(.tip) {
  top: auto;
  bottom: calc(100% + 10px);
  max-width: 172px;
}
.shelf :deep(.tip::before) {
  top: auto;
  bottom: -5px;
  transform: rotate(225deg);
}
.shake {
  animation: shake 0.45s;
}
/* 商店里的卡牌悬浮上浮得更少（手牌里仍是原来的 1rem） */
.shop :deep(.card.playable:hover) {
  transform: translateY(-0.5rem);
}
/* 买不起时的抖动：卡牌先落回原位再左右晃动，和药水、遗物一致 */
.shake :deep(.card.playable:hover) {
  transform: none;
  filter: none;
}
/* 价格是行内元素，transform 要变成 inline-flex 才生效 */
span.shake {
  display: inline-flex;
}
@keyframes shake {
  0%,
  100% {
    transform: translateX(0);
  }
  20%,
  60% {
    transform: translateX(-6px);
  }
  40%,
  80% {
    transform: translateX(6px);
  }
}
/* 舞台有 transform，fixed 相对舞台定位。 */
.notice {
  position: fixed;
  top: calc(var(--shop-top, 4.75rem) + 0.25rem);
  left: 50%;
  z-index: 50;
  transform: translateX(-50%);
  font-size: 1.3rem;
  font-weight: 700;
  letter-spacing: 0.15em;
  color: #fff;
  background: #681829;
  border: 2px solid var(--bronze);
  padding: 8px 18px;
  box-shadow: 0 4px var(--ink);
  white-space: nowrap;
  pointer-events: none;
}
.notice-enter-active {
  animation: notice-pop 0.25s ease-out;
}
.notice-leave-active {
  transition: opacity 0.3s;
}
@keyframes notice-pop {
  from {
    opacity: 0;
    transform: translateX(-50%) translateY(-8px);
  }
  to {
    opacity: 1;
    transform: translateX(-50%) translateY(0);
  }
}
.notice-enter-from,
.notice-leave-to {
  opacity: 0;
}
</style>
