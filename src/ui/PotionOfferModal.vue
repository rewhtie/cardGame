<script setup lang="ts">
import Emoji from '@/ui/Emoji.vue'
import { computed } from 'vue'
import { potions as defs } from '@/data/items'
import CardPanel from './CardPanel.vue'

const props = defineProps<{ offer: string[]; held: string[]; capacity: number }>()
defineEmits<{ take: [index: number]; skip: [index?: number] }>()

const full = computed(() => props.held.length >= props.capacity)
</script>

<template>
  <div
    class="absolute inset-0 z-[9] flex items-center justify-center bg-black/75 pt-16"
    @pointerdown.stop
  >
    <CardPanel
      class="!w-[34rem] !h-[26rem]"
      title="获得药水"
      closable
      :hint="full ? '药水栏已满：在上方状态栏右键药水可丢弃' : '选择拿走或放弃'"
      @close="$emit('skip')"
    >
      <div class="flex flex-col gap-3">
        <div v-for="(id, i) in offer" :key="`${id}-${i}`" class="row">
          <span class="px-frame icon"><Emoji :e="defs[id]?.icon ?? '🧪'" /></span>
          <span class="flex-1">
            <span class="name">{{ defs[id]?.name ?? id }}</span>
            <span class="desc">{{ defs[id]?.text }}</span>
          </span>
          <button class="px-button primary" :disabled="full" @click="$emit('take', i)">拿走</button>
          <button class="px-button" @click="$emit('skip', i)">放弃</button>
        </div>
      </div>
    </CardPanel>
  </div>
</template>

<style scoped>
.row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px;
  background: #302938;
  border: 2px solid #564452;
}
.icon {
  font-size: 26px;
}
.name {
  color: var(--gold);
  display: block;
  font-weight: bold;
}
.desc {
  font-size: 15px;
}
button {
  padding: 8px 10px;
}
</style>
