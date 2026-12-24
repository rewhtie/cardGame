<script setup lang="ts">
import Emoji from '@/ui/Emoji.vue'
import { relics } from '@/data/items'

defineProps<{ choices: string[] }>()
defineEmits<{ choose: [id: string] }>()
</script>

<template>
  <section class="pixel px-room px-center">
    <header>
      <h1 class="px-heading">先古遗物</h1>
      选择一件遗物，开启旅程
    </header>
    <div class="px-choices">
      <button
        v-for="id in choices"
        :key="id"
        class="px-choice px-button"
        @click="$emit('choose', id)"
      >
        <span class="px-frame"><Emoji :e="relics[id]?.icon" /></span>
        <strong>{{ relics[id]?.name }}</strong
        ><small>{{ relics[id]?.text }}</small>
        <small v-if="relics[id]?.lore" class="lore">{{ relics[id]?.lore }}</small>
      </button>
    </div>
  </section>
</template>
<style scoped>
header {
  text-align: center;
  width: 440px;
  color: var(--muted);
}
h1 {
  margin: 0 0 8px;
}
.px-frame {
  width: 100px;
  height: 100px;
  font-size: 62px;
}
small.lore {
  margin-top: auto;
  border-top: 2px solid var(--bronze);
  padding-top: 10px;
  color: var(--muted);
}
</style>
