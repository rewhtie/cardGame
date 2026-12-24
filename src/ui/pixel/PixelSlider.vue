<script setup lang="ts">
withDefaults(defineProps<{ min?: number; max?: number; step?: number }>(), {
  min: 0,
  max: 100,
  step: 1,
})
const value = defineModel<number>({ required: true })
</script>
<template>
  <input
    v-model.number="value"
    class="px-slider"
    type="range"
    :min="min"
    :max="max"
    :step="step"
    :style="{ '--fill': `${(100 * (value - min)) / (max - min)}%` }"
  />
</template>
