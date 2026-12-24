<script setup lang="ts">
/**
 * 选牌类弹框的公共外壳：像素面板、标题栏和固定操作区。
 * 牌堆查看、遗物选牌、锻造、卡牌奖励共用。内容放默认插槽（可滚动），按钮放 footer 插槽。
 */
defineProps<{ title?: string; hint?: string; closable?: boolean }>()
defineEmits<{ close: [] }>()
</script>

<template>
  <div class="pixel px-panel panel">
    <button
      v-if="closable"
      class="px-button close danger"
      aria-label="关闭"
      @click="$emit('close')"
    >
      ✕
    </button>
    <header v-if="title || $slots.title" class="px-heading">
      <slot name="title">{{ title }}</slot>
    </header>
    <p v-if="hint" class="hint">{{ hint }}</p>
    <div v-if="$slots.toolbar" class="toolbar"><slot name="toolbar" /></div>
    <div class="body"><slot /></div>
    <footer v-if="$slots.footer"><slot name="footer" /></footer>
  </div>
</template>
<style scoped>
.panel {
  position: relative;
  display: flex;
  flex-direction: column;
  min-width: 30rem;
  max-width: min(1100px, 100%);
  min-height: 0;
  max-height: 100%;
  padding: 22px;
}
.close {
  position: absolute;
  top: 14px;
  right: 14px;
  padding: 7px 11px;
  z-index: 2;
}
header {
  margin: 0 40px;
}
.hint {
  margin: 8px 0 0;
  text-align: center;
  color: var(--muted);
  font-size: 16px;
}
.toolbar,
footer {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 14px;
  padding-top: 14px;
}
.body {
  flex: auto;
  min-height: 0;
  overflow: auto;
  padding: 28px 18px 18px;
}
footer {
  border-top: 2px solid #584453;
}
</style>
