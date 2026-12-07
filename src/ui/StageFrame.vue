<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { enterBrowserFullscreen } from '@/platform/window'
import { setStageLayout } from '@/composables/useStageLayout'
import { DESIGN_SIZE, fitScale } from '@/settings/settings'

/**
 * 紧凑模式（手机横屏）：按宽度铺满，设计高度跟着视口走，而不是死守 720。
 * 844×390 的手机横屏：等比缩放只能到 0.54（上下留黑边），按宽度铺满能到 0.63，字面大一圈。
 * 设计高度压到 600 就停：再矮会让战斗舞台装不下立绘，宁可左右留一点黑边。
 * 高度上限 640：桌面窗口矮到这个程度也别套手机那套，避免普通横屏窗口莫名变形。
 */
const COMPACT_MIN_H = 600
const COMPACT_MAX_H = 640

const frame = ref<HTMLElement | null>(null)
const scale = ref(1)
/** 设计画布高度：普通模式恒为 720，紧凑模式下 = 视口高 / 缩放，夹在 600–720 */
const designHeight = ref(DESIGN_SIZE.height)
const viewportStyle = ref<Record<string, string>>({})
let observer: ResizeObserver | undefined
let mobileQuery: MediaQueryList | undefined
const portraitMobile = ref(false)
const entering = ref(false)
const orientationHint = ref('请将手机横过来，获得完整游戏画面。')

function updateOrientation() {
  portraitMobile.value = !!mobileQuery?.matches && window.innerHeight > window.innerWidth
}

/** 输入设备变化（接上鼠标 / 拔掉键盘）会改变是否有触摸，紧凑模式要跟着重算 */
function onMediaChange() {
  updateOrientation()
  updateScale()
}

async function enterLandscape() {
  if (entering.value) return
  entering.value = true
  try {
    const result = await enterBrowserFullscreen()
    orientationHint.value =
      result === 'unsupported'
        ? '当前浏览器不支持网页全屏，请手动将手机横过来，或先「添加到主屏幕」。'
        : result === 'blocked'
          ? '浏览器拒绝了全屏请求，请手动将手机横过来。'
          : '如果画面没有横过来，请手动旋转手机（或关闭方向锁定）。'
    // 全屏后视口尺寸会立刻变化，主动重算一次，不等 ResizeObserver
    updateViewport()
    updateScale()
  } finally {
    entering.value = false
  }
}

function updateScale() {
  const el = frame.value
  if (!el) return
  const css = getComputedStyle(el)
  const width = Math.max(
    1,
    el.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight),
  )
  const height = Math.max(
    1,
    el.clientHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom),
  )
  // 触摸屏 + 横屏 + 矮视口 = 手机横屏，走紧凑模式
  const compact = !!mobileQuery?.matches && width > height && height < COMPACT_MAX_H
  if (compact) {
    // 先按宽度铺满；设计高度不够 600 就退回到按高度缩放，宁可两边留黑边也不让内容溢出
    const next = Math.min(width / DESIGN_SIZE.width, height / COMPACT_MIN_H)
    scale.value = next
    designHeight.value = Math.max(
      COMPACT_MIN_H,
      Math.min(DESIGN_SIZE.height, height / next),
    )
  } else {
    scale.value = fitScale(width, height)
    designHeight.value = DESIGN_SIZE.height
  }
  setStageLayout({ compact, designHeight: designHeight.value })
}

function updateViewport() {
  updateOrientation()
  const viewport = window.visualViewport
  viewportStyle.value = {
    width: `${viewport?.width ?? window.innerWidth}px`,
    height: `${viewport?.height ?? window.innerHeight}px`,
    left: `${viewport?.offsetLeft ?? 0}px`,
    top: `${viewport?.offsetTop ?? 0}px`,
  }
}

/** 进出网页全屏：视口尺寸会变，尺度和可视区都要重算（ResizeObserver 兜底，这里主动一次） */
function onFullscreenChange() {
  updateViewport()
  updateScale()
}

onMounted(() => {
  mobileQuery = window.matchMedia('(any-pointer: coarse)')
  mobileQuery.addEventListener('change', onMediaChange)
  window.addEventListener('orientationchange', updateViewport)
  document.addEventListener('fullscreenchange', onFullscreenChange)
  document.addEventListener('webkitfullscreenchange', onFullscreenChange)
  observer = new ResizeObserver(updateScale)
  if (frame.value) observer.observe(frame.value)
  updateViewport()
  updateScale()
  window.addEventListener('resize', updateViewport)
  window.visualViewport?.addEventListener('resize', updateViewport)
  window.visualViewport?.addEventListener('scroll', updateViewport)
})
onBeforeUnmount(() => {
  mobileQuery?.removeEventListener('change', onMediaChange)
  window.removeEventListener('orientationchange', updateViewport)
  document.removeEventListener('fullscreenchange', onFullscreenChange)
  document.removeEventListener('webkitfullscreenchange', onFullscreenChange)
  observer?.disconnect()
  window.removeEventListener('resize', updateViewport)
  window.visualViewport?.removeEventListener('resize', updateViewport)
  window.visualViewport?.removeEventListener('scroll', updateViewport)
})

const stageStyle = computed(() => ({
  width: `${DESIGN_SIZE.width}px`,
  height: `${designHeight.value}px`,
  transform: `scale(${scale.value})`,
}))
</script>

<template>
  <div ref="frame" class="stage-frame" :style="viewportStyle">
    <div
      class="relative flex-none overflow-hidden"
      :style="stageStyle"
      :inert="portraitMobile"
      :aria-hidden="portraitMobile || undefined"
    >
      <slot />
    </div>
  </div>
  <Teleport to="body">
    <div v-if="portraitMobile" class="landscape-prompt" :style="viewportStyle">
      <div class="landscape-prompt-content">
        <div class="landscape-phone" aria-hidden="true">↻</div>
        <h1>请横屏游玩</h1>
        <p aria-live="polite">{{ orientationHint }}</p>
        <button type="button" :disabled="entering" @click="enterLandscape">
          {{ entering ? '正在进入…' : '进入游戏' }}
        </button>
        <p class="landscape-note">支持的浏览器会尝试全屏并锁定横屏；也可以直接手动旋转手机。</p>
      </div>
    </div>
  </Teleport>
</template>

<style>
html,
body,
#app {
  width: 100%;
  height: 100%;
  margin: 0;
  overflow: hidden;
  overscroll-behavior: none;
}

body,
body * {
  -webkit-touch-callout: none;
  -webkit-user-select: none;
  user-select: none;
}

body input,
body textarea,
body [contenteditable]:not([contenteditable="false"]),
body [contenteditable]:not([contenteditable="false"]) * {
  -webkit-user-select: text;
  user-select: text;
}

body img {
  -webkit-user-drag: none;
}

.stage-frame {
  position: fixed;
  inset: 0 auto auto 0;
  width: 100%;
  height: 100dvh;
  box-sizing: border-box;
  padding: env(safe-area-inset-top, 0px) env(safe-area-inset-right, 0px)
    env(safe-area-inset-bottom, 0px) env(safe-area-inset-left, 0px);
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  background: #000;
  touch-action: manipulation;
  -webkit-text-size-adjust: 100%;
}

.landscape-prompt {
  position: fixed;
  z-index: 2147483647;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: max(24px, env(safe-area-inset-top, 0px))
    max(24px, env(safe-area-inset-right, 0px))
    max(24px, env(safe-area-inset-bottom, 0px))
    max(24px, env(safe-area-inset-left, 0px));
  overflow: auto;
  background: #090d15;
  color: #edf2fa;
  text-align: center;
}

.landscape-prompt-content {
  width: 100%;
  max-width: 360px;
}

.landscape-phone {
  margin-bottom: 20px;
  font-size: 64px;
  color: #e6bd76;
}

.landscape-prompt h1 {
  margin: 0 0 16px;
  font-size: 26px;
}

.landscape-prompt p {
  line-height: 1.7;
  color: #b9c3d5;
}

.landscape-prompt button {
  margin: 16px 0;
  min-height: 48px;
  padding: 12px 32px;
  border: 1px solid #e6bd76;
  border-radius: 8px;
  background: #e6bd76;
  color: #15110b;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}

.landscape-prompt button:disabled {
  opacity: 0.6;
  cursor: wait;
}

.landscape-prompt .landscape-note {
  font-size: 13px;
}
</style>
