<script setup lang="ts">
import Emoji from '@/ui/Emoji.vue'
import { computed, ref, watch } from 'vue'
import { cards } from '@/data/cards'
import { potions, relics } from '@/data/items'
import { type Reward, type RunState } from '@/engine/run'
import CardPanel from './CardPanel.vue'
import UpgradableCard from './UpgradableCard.vue'
import { isForgeable, resolveCards, upgradeCard } from '@/engine/enchant'

const props = defineProps<{ run: RunState }>()
const emit = defineEmits<{ claim: [index: number, pick?: number]; finish: [] }>()

/** 正在挑选卡牌的奖励下标 */
const picking = ref<number | null>(null)

const pickingReward = computed(() => {
  const r = picking.value === null ? undefined : props.run.rewards[picking.value]
  return r?.type === 'cards' ? r : undefined
})

function describe(r: Reward) {
  switch (r.type) {
    case 'gold':
      return { icon: '💰', title: `${r.amount} 金币`, text: '' }
    case 'potion':
      return {
        icon: potions[r.id]?.icon ?? '🧪',
        title: potions[r.id]?.name ?? r.id,
        text: potions[r.id]?.text ?? '',
      }
    case 'relic':
      return {
        icon: relics[r.id]?.icon ?? '💍',
        title: relics[r.id]?.name ?? r.id,
        text: relics[r.id]?.text ?? '',
      }
    case 'cards':
      return { icon: '🃏', title: '添加一张卡牌到牌组', text: `从 ${r.choices.length} 张中选 1 张` }
    case 'upgrade':
      return {
        icon: relics[r.id]?.icon ?? '🗡️',
        title: '升级一张攻击牌',
        text: relics[r.id]?.name ?? '',
      }
    case 'remove':
      return {
        icon: relics[r.id]?.icon ?? '🧩',
        title: '从牌组移除一张牌',
        text: relics[r.id]?.name ?? '',
      }
    case 'chipCard':
      return {
        icon: relics.unknownChip?.icon ?? '💾',
        title: `将「${cards[r.cardId]?.name ?? r.cardId}」加入牌组`,
        text: relics.unknownChip?.name ?? '',
      }
  }
}

// 奖励领完（且没有待处理的药水弹窗）后自动离开；遗物选牌返回时重新挂载也会触发
watch(
  () => props.run.rewards.length === 0 && !props.run.potionOffer?.length,
  (done) => {
    if (done) emit('finish')
  },
  { immediate: true },
)

function onClaim(index: number, r: Reward) {
  if (r.type === 'cards') picking.value = index
  else emit('claim', index)
}

function choose(pick: number) {
  if (picking.value === null) return
  emit('claim', picking.value, pick)
  picking.value = null
}
/** 奖励里可能有已升级的牌（启蒙卷轴），按 id 补出定义 */
const choiceCards = computed(() => resolveCards(cards, pickingReward.value?.choices ?? []))
</script>

<template>
  <div
    class="flex flex-col items-center justify-center pixel px-room reward-scene"
    :class="pickingReward ? 'absolute inset-0 z-[55]' : 'below-hud'"
  >
    <CardPanel v-if="pickingReward" title="选择一张卡牌" closable @close="picking = null">
      <div class="flex justify-center gap-6">
        <UpgradableCard
          v-for="(id, i) in pickingReward.choices"
          :key="id"
          :card="choiceCards[id]!"
          :upgraded="!isForgeable(cards, id) ? undefined : upgradeCard(choiceCards[id]!)"
          @click="choose(i)"
        />
      </div>
    </CardPanel>

    <CardPanel v-else class="w-[38rem]" title="战斗胜利">
      <div class="reward-list flex flex-col gap-3">
        <button
          v-for="(r, i) in run.rewards"
          :key="i"
          class="reward px-button"
          @click="onClaim(i, r)"
        >
          <span class="icon px-frame"><Emoji :e="describe(r).icon" /></span>
          <span class="flex-1">
            <span class="name">{{ describe(r).title }}</span>
            <span class="desc">{{ describe(r).text }}</span>
          </span>
          <span class="chev">›</span>
        </button>
      </div>
      <template #footer>
        <span class="px-badge">待领取 {{ run.rewards.length }}</span
        ><button class="px-button primary" @click="emit('finish')">继续</button>
      </template>
    </CardPanel>
  </div>
</template>

<style scoped>
.reward-scene {
  padding: 26px;
  font-size: 18px;
}
.below-hud {
  padding-top: 110px;
}
.reward {
  display: flex;
  align-items: center;
  text-align: left;
  gap: 18px;
  padding: 10px 14px;
}
.icon {
  width: 54px;
  height: 54px;
  font-size: 30px;
}
.name {
  color: var(--gold);
  display: block;
  font-size: 19px;
}
.desc {
  font-size: 16px;
  font-weight: 400;
  line-height: 1.5;
}
.chev {
  color: var(--gold);
  font-size: 26px;
}
.primary {
  min-width: 140px;
}
</style>
