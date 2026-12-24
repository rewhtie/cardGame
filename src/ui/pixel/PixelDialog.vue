<script setup lang="ts">
import { useId } from 'vue'
import PixelButton from './PixelButton.vue'
defineProps<{ title: string; confirm?: string; danger?: boolean; covered?: boolean }>()
defineEmits<{ close: []; confirm: [] }>()
const heading = useId()
</script>
<template>
  <div class="pixel px-dialog" @click.self="$emit('close')">
    <div
      class="px-panel dialog-box"
      role="dialog"
      aria-modal="true"
      :aria-labelledby="heading"
      :inert="covered"
    >
      <div :id="heading" class="px-heading">{{ title }}</div>
      <slot />
      <footer v-if="confirm" class="px-tabs">
        <PixelButton @click="$emit('close')">取消</PixelButton>
        <PixelButton :variant="danger ? 'danger' : 'primary'" @click="$emit('confirm')">{{
          confirm
        }}</PixelButton>
      </footer>
    </div>
    <slot name="overlay" />
  </div>
</template>
<style scoped>
.dialog-box {
  width: 550px;
  max-height: calc(100% - 40px);
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 20px;
  font-size: 18px;
}
.px-heading {
  margin: 0 48px;
  line-height: 42px;
}
footer {
  justify-content: center;
}
</style>
