<script setup lang="ts">
import { options, reduced } from '@/vfx/game'
import PixelIcon from './pixel/PixelIcon.vue'
import PixelDialog from './pixel/PixelDialog.vue'
import PixelSlider from './pixel/PixelSlider.vue'
import { computed, ref } from 'vue'
import { useRun } from '@/composables/useRun'
import { useDevHotState } from '@/composables/useDevHotState'
import { useSettings } from '@/composables/useSettings'
import { RESOLUTIONS, type DisplayMode } from '@/settings/settings'
import { quitApp } from '@/platform/window'
import { musicVolume, setMusicVolume } from '@/composables/useMusic'
import { sfxVolume, setSfxVolume } from '@/composables/useSfx'
import CodexView from './CodexView.vue'

const emit = defineEmits<{ close: []; cards: [] }>()

const { settings, setMode, setResolution } = useSettings()
const { run, seedInput, savedGame, continueGame, quit } = useRun()

/** 回到主菜单（存档保留） */
function toMenu() {
  quit()
  emit('close')
}
/** 快速重启：丢弃当前进度，重新读取存档 */
function quickRestart() {
  continueGame()
  emit('close')
}

const isDev = import.meta.env.DEV
const showCodex = ref(false)
/** 种子已移到对局右上角；设置里的种子板块暂时隐藏（代码保留，改成 true 即可恢复） */
const SHOW_SEED = false
/** 设置内的页面：主列表 / 画面设置 */
const page = ref<'main' | 'display' | 'audio'>('main')
const copied = ref(false)

useDevHotState(import.meta.hot, 'settings', { showCodex, page })

async function copy(seed: string) {
  try {
    await navigator.clipboard.writeText(seed)
    copied.value = true
    setTimeout(() => (copied.value = false), 1500)
  } catch {
    // 剪贴板不可用时忽略，种子仍显示在界面上
  }
}

const modes: { value: DisplayMode; label: string }[] = [
  { value: 'windowed', label: '窗口' },
  { value: 'fullscreen', label: '全屏' },
]

const isFullscreen = computed(() => settings.value.mode === 'fullscreen')

function isCurrent(width: number, height: number) {
  return settings.value.resolution.width === width && settings.value.resolution.height === height
}
</script>

<template>
  <PixelDialog
    :title="page === 'main' ? '设置' : page === 'audio' ? '音量设置' : '画面设置'"
    :covered="showCodex"
    @close="$emit('close')"
  >
    <button v-if="page === 'main'" class="px-button orb" aria-label="关闭" @click="$emit('close')">
      ✕
    </button>
    <div class="body">
      <button v-if="page !== 'main'" class="px-button back" @click="page = 'main'">
        ‹ 返回设置
      </button>

      <template v-if="page === 'main'">
        <button v-if="run" class="px-button row" @click="showCodex = true">
          <PixelIcon name="book" />
          <span class="row-text">
            <span class="row-title">图鉴</span>
            <span class="row-sub">查看卡牌、物品、怪物、状态和特效</span>
          </span>
          <span class="chev">›</span>
        </button>

        <button v-if="!run && !isDev" class="px-button row" @click="emit('cards')">
          <PixelIcon name="card" />
          <span class="row-text">
            <span class="row-title">卡牌调整</span>
            <span class="row-sub">修改卡牌数值，可一键还原</span>
          </span>
          <span class="chev">›</span>
        </button>

        <button class="px-button row" @click="page = 'display'">
          <PixelIcon name="screen" />
          <span class="row-text">
            <span class="row-title">画面设置</span>
            <span class="row-sub">
              {{ settings.mode === 'fullscreen' ? '全屏' : '窗口' }}，
              {{ settings.resolution.width }} × {{ settings.resolution.height }}
            </span>
          </span>
          <span class="chev">›</span>
        </button>

        <button class="px-button row" @click="page = 'audio'">
          <PixelIcon name="sound" />
          <span class="row-text">
            <span class="row-title">音量设置</span>
            <span class="row-sub">
              音乐 {{ Math.round(musicVolume * 100) }}，音效 {{ Math.round(sfxVolume * 100) }}
            </span>
          </span>
          <span class="chev">›</span>
        </button>

        <section v-if="SHOW_SEED" class="plaque">
          <div class="plaque-head">
            <span class="row-title">种子</span>
            <span class="row-sub">{{ run ? '这一局的种子' : '留空则随机，下一局生效' }}</span>
          </div>
          <div v-if="run" class="seed-line">
            <span class="seed select-text">{{ run.seed }}</span>
            <button
              class="px-button chip"
              title="复制种子，分享给朋友即可得到相同的一局"
              @click="copy(run.seed)"
            >
              {{ copied ? '已复制' : '复制' }}
            </button>
          </div>
          <template v-else>
            <input
              v-model="seedInput"
              class="seed-input select-text"
              maxlength="16"
              placeholder="例如 7KQ2M9XA"
              spellcheck="false"
            />
            <div class="hint">输入相同的种子，就会得到相同的地图和战斗。</div>
          </template>
        </section>

        <button v-if="run" class="px-button row" @click="toMenu">
          <PixelIcon name="home" />
          <span class="row-text">
            <span class="row-title">回到主菜单</span>
            <span class="row-sub">存档保留，可从主菜单继续</span>
          </span>
          <span class="chev">›</span>
        </button>

        <button v-if="run && savedGame" class="px-button row" @click="quickRestart">
          <PixelIcon name="reset" />
          <span class="row-text">
            <span class="row-title">快速重启</span>
            <span class="row-sub">放弃当前进度，回到上次存档</span>
          </span>
          <span class="chev">›</span>
        </button>

        <button class="px-button row danger" @click="quitApp">
          <PixelIcon name="exit" />
          <span class="row-text">
            <span class="row-title">退出游戏</span>
          </span>
          <span class="chev">›</span>
        </button>
      </template>

      <template v-else-if="page === 'audio'">
        <section class="plaque">
          <div class="plaque-head">
            <span class="row-title">音乐</span>
            <span class="row-sub">{{ Math.round(musicVolume * 100) }}</span>
          </div>
          <PixelSlider
            aria-label="音乐"
            :model-value="Math.round(musicVolume * 100)"
            @update:model-value="setMusicVolume($event / 100)"
          />
        </section>

        <section class="plaque">
          <div class="plaque-head">
            <span class="row-title">音效</span>
            <span class="row-sub">{{ Math.round(sfxVolume * 100) }}</span>
          </div>
          <PixelSlider
            aria-label="音效"
            :model-value="Math.round(sfxVolume * 100)"
            @update:model-value="setSfxVolume($event / 100)"
          />
        </section>
      </template>

      <template v-else>
        <section class="plaque">
          <div class="plaque-head">
            <span class="row-title">像素特效</span
            ><span v-if="reduced" class="hint">系统已开启减少动态效果</span>
          </div>
          <div class="px-tabs seg">
            <button
              v-for="(label, i) in ['关闭', '精简', '丰富']"
              :key="i"
              class="px-button seg-item"
              :aria-pressed="options.quality === i"
              @click="options.quality = i"
            >
              {{ label }}
            </button>
          </div>
          <div class="plaque-head"><span class="row-title">战斗动作速度</span></div>
          <div class="px-tabs seg">
            <button
              v-for="v in [1, 1.5, 2]"
              :key="v"
              class="px-button seg-item"
              :aria-pressed="options.speed === v"
              @click="options.speed = v"
            >
              {{ v }}×
            </button>
          </div>
        </section>
        <section class="plaque">
          <div class="plaque-head"><span class="row-title">显示模式</span></div>
          <div class="px-tabs seg">
            <button
              v-for="m in modes"
              :key="m.value"
              class="px-button seg-item"
              :aria-pressed="settings.mode === m.value"
              @click="setMode(m.value)"
            >
              {{ m.label }}
            </button>
          </div>
        </section>

        <section class="plaque">
          <div class="plaque-head"><span class="row-title">分辨率</span></div>
          <div class="res-grid">
            <button
              v-for="r in RESOLUTIONS"
              :key="`${r.width}x${r.height}`"
              class="px-button chip"
              :aria-pressed="isCurrent(r.width, r.height)"
              @click="setResolution(r)"
            >
              {{ r.width }} × {{ r.height }}
            </button>
          </div>
          <div v-if="isFullscreen" class="hint">全屏时使用屏幕分辨率，窗口模式下生效。</div>
        </section>
      </template>
    </div>
    <template #overlay><CodexView v-if="showCodex" @close="showCodex = false" /></template>
  </PixelDialog>
</template>
<style scoped>
.orb {
  position: absolute;
  right: 16px;
  top: 18px;
  background: #702431;
}
.body {
  display: flex;
  flex-direction: column;
  overflow: auto;
  gap: 12px;
  padding: 4px 6px 8px;
}
.body > * {
  flex: none;
}
.row {
  display: flex;
  align-items: center;
  gap: 20px;
  padding: 12px 20px;
  text-align: left;
}
.row svg {
  font-size: 24px;
}
.row-text {
  display: grid;
  gap: 3px;
}
.row-title {
  font-weight: bold;
  font-size: 19px;
  color: var(--gold);
}
.row-sub,
.hint {
  font-size: 15px;
  color: var(--muted);
  font-weight: 400;
  text-shadow: none;
}
.chev {
  margin-left: auto;
  font-size: 25px;
  color: var(--gold);
}
.back {
  position: absolute;
  top: 22px;
  left: 20px;
  font-size: 15px;
}
.plaque {
  padding: 12px 14px 15px;
  background: #181621;
  border: 2px solid #564456;
  display: grid;
  gap: 10px;
}
.plaque-head,
.seed-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.seg button {
  flex: 1;
}
.res-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 9px;
}
.chip {
  padding: 8px 4px;
  font-size: 16px;
}
.seed-input {
  background: var(--abyss);
  color: var(--paper);
  border: 2px solid var(--bronze);
  padding: 6px;
}
</style>
