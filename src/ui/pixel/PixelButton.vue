<script setup lang="ts">
import PixelIcon from './PixelIcon.vue'
defineProps<{
  icon?: InstanceType<typeof PixelIcon>['$props']['name']
  variant?: 'primary' | 'danger'
  tip?: string
}>()
</script>
<template>
  <button type="button" class="px-button" :class="variant">
    <PixelIcon v-if="icon" :name="icon" /><slot /><span
      v-if="tip"
      class="px-tooltip"
      role="tooltip"
      >{{ tip }}</span
    >
  </button>
</template>
