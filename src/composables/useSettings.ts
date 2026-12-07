import { ref } from 'vue'
import { isTauri } from '@tauri-apps/api/core'
import { applyWindowMode, onBrowserFullscreenChange } from '@/platform/window'
import {
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
  type DisplayMode,
  type Resolution,
  type Settings,
} from '@/settings/settings'

// 模块级单例：整个应用共享一份设置
const settings = ref<Settings>(loadSettings(localStorage))

async function apply() {
  try {
    await applyWindowMode(settings.value.mode, settings.value.resolution)
  } catch (error) {
    console.error('应用窗口设置失败', error)
  }
}

function update(next: Settings) {
  settings.value = next
  saveSettings(localStorage, next)
  return apply()
}

let watchingFullscreen = false

/** 浏览器里用户可能按 Esc / F11 自己进出全屏：把设置同步成真实状态，界面别一直谎称全屏 */
function syncFullscreenMode() {
  if (isTauri() || watchingFullscreen) return
  watchingFullscreen = true
  onBrowserFullscreenChange((full) => {
    const mode: DisplayMode = full ? 'fullscreen' : 'windowed'
    if (settings.value.mode === mode) return
    settings.value = { ...settings.value, mode }
    saveSettings(localStorage, settings.value)
  })
}

export function useSettings() {
  return {
    settings,
    /** 启动时调用一次，把存档里的设置应用到窗口 */
    init: async () => {
      syncFullscreenMode()
      await apply()
    },
    setMode: (mode: DisplayMode) => update({ ...settings.value, mode }),
    setResolution: (resolution: Resolution) => update({ ...settings.value, resolution }),
    reset: () => update({ ...DEFAULT_SETTINGS }),
  }
}
