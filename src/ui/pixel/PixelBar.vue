<script setup lang="ts">
import { computed } from 'vue'
const props = defineProps<{ value: number; max: number }>()
const fill = computed(() => (props.max > 0 ? Math.min(1, Math.max(0, props.value / props.max)) : 0))
</script>
<template>
  <span class="px-bar" aria-hidden="true"><i :style="{ width: `${fill * 100}%` }" /></span>
</template>
