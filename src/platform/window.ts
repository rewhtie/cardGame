import { isTauri } from '@tauri-apps/api/core'
import { getCurrentWindow, LogicalSize } from '@tauri-apps/api/window'
import type { DisplayMode, Resolution } from '@/settings/settings'

interface FullscreenDocument extends Document {
  webkitFullscreenElement?: Element | null
  webkitExitFullscreen?: () => void
}
interface FullscreenElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void
}

/** 退出游戏：Tauri 下关闭原生窗口，浏览器下尝试关闭标签页 */
export async function quitApp() {
  if (isTauri()) await getCurrentWindow().close()
  else window.close()
}

/** 当前是否真的处在浏览器全屏（兼容 Safari 的 webkit 前缀） */
export function isBrowserFullscreen(): boolean {
  const doc = document as FullscreenDocument
  return !!(document.fullscreenElement ?? doc.webkitFullscreenElement)
}

/** 浏览器是否支持网页全屏：iPhone 的 Safari 不支持，只能「添加到主屏幕」后运行 */
export function browserFullscreenSupported(): boolean {
  const el = document.documentElement as FullscreenElement
  return !!(el.requestFullscreen || el.webkitRequestFullscreen)
}

export type FullscreenResult = 'ok' | 'unsupported' | 'blocked'

/**
 * 进入网页全屏，并尝试锁定横屏。
 * 必须在用户手势（点击 / 按键）里调用，否则浏览器会拒绝并返回 blocked。
 */
export async function enterBrowserFullscreen(): Promise<FullscreenResult> {
  const el = document.documentElement as FullscreenElement
  try {
    if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' })
    else if (el.webkitRequestFullscreen) await el.webkitRequestFullscreen()
    else return 'unsupported'
  } catch {
    return 'blocked'
  }
  const orientation = screen.orientation as ScreenOrientation & {
    lock?: (orientation: 'landscape') => Promise<void>
  }
  // 横屏锁定只有部分移动浏览器支持，失败不影响全屏本身
  await orientation?.lock?.('landscape').catch(() => {})
  return 'ok'
}

export async function exitBrowserFullscreen(): Promise<void> {
  const doc = document as FullscreenDocument
  try {
    if (document.exitFullscreen) await document.exitFullscreen()
    else doc.webkitExitFullscreen?.()
  } catch {
    // 已经不在全屏里了，忽略
  }
}

/** 监听浏览器全屏状态变化（用户按 Esc / F11 也会触发），回调当前是否全屏 */
export function onBrowserFullscreenChange(cb: (full: boolean) => void): () => void {
  const handler = () => cb(isBrowserFullscreen())
  document.addEventListener('fullscreenchange', handler)
  document.addEventListener('webkitfullscreenchange', handler)
  return () => {
    document.removeEventListener('fullscreenchange', handler)
    document.removeEventListener('webkitfullscreenchange', handler)
  }
}

let cancelRetry: (() => void) | null = null

/**
 * 读档恢复「全屏」设置时页面还没被点过，浏览器会拒绝 requestFullscreen；
 * 等玩家第一次点屏幕 / 按键时再补一次请求，成功后自动解绑。
 */
function retryFullscreenOnFirstGesture() {
  cancelRetry?.()
  let done = false
  const cleanup = () => {
    if (done) return
    done = true
    window.removeEventListener('pointerdown', retry, true)
    window.removeEventListener('keydown', retry, true)
    cancelRetry = null
  }
  const retry = () => {
    void enterBrowserFullscreen().then((result) => {
      // blocked 说明这次还不是有效手势，继续等；其余结果都不用再试
      if (result !== 'blocked') cleanup()
    })
  }
  window.addEventListener('pointerdown', retry, true)
  window.addEventListener('keydown', retry, true)
  cancelRetry = cleanup
}

/** 应用显示模式：Tauri 下控制原生窗口，浏览器下退化为 Fullscreen API */
export async function applyWindowMode(mode: DisplayMode, resolution: Resolution) {
  if (isTauri()) {
    const win = getCurrentWindow()
    if (mode === 'fullscreen') {
      await win.setFullscreen(true)
      return
    }
    await win.setFullscreen(false)
    await win.setSize(new LogicalSize(resolution.width, resolution.height))
    await win.center()
    return
  }

  if (mode === 'fullscreen') {
    if (isBrowserFullscreen()) return
    if ((await enterBrowserFullscreen()) === 'blocked') retryFullscreenOnFirstGesture()
    return
  }

  cancelRetry?.()
  if (isBrowserFullscreen()) await exitBrowserFullscreen()
}
