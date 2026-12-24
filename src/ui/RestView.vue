<script setup lang="ts">
import Emoji from '@/ui/Emoji.vue'
import PixelIcon from './pixel/PixelIcon.vue'
import PixelBar from './pixel/PixelBar.vue'
defineProps<{
  hp: number
  maxHp: number
  healAmount: number
  canForge: boolean
  special?: { name: string; icon: string; desc: string } | null
  specialBlocked?: string | null
}>()
defineEmits<{ rest: []; forge: []; special: []; leave: [] }>()
</script>

<template>
  <section class="pixel px-room camp">
    <div class="px-panel">
      <h1 class="px-heading">林间营地</h1>
      <div class="health"><PixelBar :value="hp" :max="maxHp" />生命 {{ hp }} / {{ maxHp }}</div>
      <button class="px-button" :disabled="hp >= maxHp" @click="$emit('rest')">
        <PixelIcon name="fire" />休息<small>{{
          hp >= maxHp ? '生命已满' : `回复 ${healAmount} 点生命`
        }}</small>
      </button>
      <button class="px-button" :disabled="!canForge" @click="$emit('forge')">
        <PixelIcon name="anvil" />锻造<small>{{
          canForge ? '升级一张牌' : '没有可升级的牌'
        }}</small>
      </button>
      <button
        v-if="special"
        class="px-button"
        :disabled="!!specialBlocked"
        @click="$emit('special')"
      >
        <span class="special"><Emoji :e="special.icon" /></span>{{ special.name
        }}<small>{{ specialBlocked || special.desc }}</small>
      </button>
      <button class="px-button" @click="$emit('leave')">
        <PixelIcon name="play" />离开<small>继续前进</small>
      </button>
    </div>
  </section>
</template>
<style scoped>
.camp {
  background-image: url('../assets/camp.png');
  display: flex;
  align-items: safe center;
  justify-content: flex-end;
  padding: 108px 114px 26px 0;
  overflow: auto;
}
.px-panel {
  display: grid;
  width: 488px;
  gap: 14px;
  padding: 24px;
}
h1 {
  margin: 0;
}
.health {
  display: flex;
  align-items: center;
  gap: 16px;
  font-variant-numeric: tabular-nums;
}
.px-bar {
  flex: 1;
}
button {
  display: grid;
  grid-template-columns: 38px auto 1fr;
  align-items: center;
  gap: 12px;
  text-align: left;
  padding: 12px 16px;
  min-height: 58px;
  font-size: 20px;
}
button:disabled {
  opacity: 0.72;
  background: #272430;
}
small {
  text-align: right;
  color: var(--muted);
  font-size: 16px;
  font-weight: 400;
}
.special {
  font-size: 26px;
}
</style>
