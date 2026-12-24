<script setup lang="ts" generic="T extends string">
defineProps<{ items: readonly { value: T; label: string; count?: number }[] }>()
const selected = defineModel<T>({ required: true })
</script>
<template>
  <div class="px-tabs" role="group">
    <button
      v-for="item in items"
      :key="item.value"
      class="px-button"
      type="button"
      :aria-label="item.label"
      :aria-pressed="selected === item.value"
      @click="selected = item.value"
    >
      {{ item.label }}
      <span v-if="item.count !== undefined" class="px-badge">{{ item.count }}</span>
    </button>
  </div>
</template>
