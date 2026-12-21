import { clearFrame, composite, createFrame, createFx } from '@/vendor/pixelfx/core/fx.js'
import { placement, spriteMask } from './layout'

interface Effect {
  meta: Parameters<typeof placement>[0] & {
    name: string
    duration: number
    loop: boolean
    fps: number
  }
  act?: { target?: { x: number }; hits?: { t: number; stop?: number }[] }
  actorAlpha?: (time: number, options: Record<string, unknown>) => number
}

// 不导入上游的全量 index，打开某项时才请求对应模块及其依赖。
const modules = import.meta.glob<Effect>([
  '../vendor/pixelfx/fx/*/*.js',
  '!../vendor/pixelfx/fx/*/_*.js',
])
export function loadEffect(id: string) {
  const load = modules[`../vendor/pixelfx/fx/${id}.js`]
  if (!load) throw new Error('找不到特效：' + id)
  return load()
}

export async function loadActor(url: string) {
  const image = new Image()
  image.src = url
  await image.decode()
  const canvas = document.createElement('canvas')
  const h = (canvas.height = 38)
  const w = (canvas.width = Math.max(1, Math.round((h * image.naturalWidth) / image.naturalHeight)))
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(image, 0, 0, w, h)
  return spriteMask(ctx.getImageData(0, 0, w, h).data, w, h, 2)
}

type Actor = ReturnType<typeof spriteMask>

/** 一个播放实例复用同一块帧缓冲。调用方负责时钟和生命周期，时间单位是秒。 */
export function createPlayer(
  effect: Effect,
  back: HTMLCanvasElement,
  front: HTMLCanvasElement,
  flip: boolean,
  actor?: Actor,
) {
  const { meta } = effect
  const layout = placement(meta, effect.act?.target?.x, flip, !!actor)
  const { width, height, x, y } = layout
  const frame = createFrame(width, height)
  const rgba = new ImageData(width, height)
  function layer(canvas: HTMLCanvasElement) {
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('当前环境不支持 Canvas 2D')
    return ctx
  }
  const behind = layer(back),
    above = layer(front)
  const start = () => createFx(effect, { x, y, flip, actor })
  let fx = start()
  function paint(ctx: CanvasRenderingContext2D, side: 'back' | 'front') {
    clearFrame(frame)
    fx.draw(frame, side)
    composite(frame, rgba.data)
    ctx.putImageData(rgba, 0, 0)
  }
  return {
    layout,
    meta,
    advance(dt: number) {
      if (fx.done()) fx = start()
      fx.update(dt)
      paint(behind, 'back')
      paint(above, 'front')
      return effect.actorAlpha?.(fx.t % meta.duration, fx.options) ?? 1
    },
  }
}

const masks = new Map<string, Promise<Actor>>()
export function actorMask(url: string) {
  let pending = masks.get(url)
  if (!pending) {
    pending = loadActor(url)
    masks.set(url, pending)
    void pending.catch(() => masks.delete(url))
  }
  return pending
}
/** 游戏只画素材的原生区域，不复制图鉴舞台。合并两层后一次上传。 */
export function nativePlayer(effect: Effect, canvas: HTMLCanvasElement, actor?: Actor) {
  const {
    size: [w, h],
    origin: [x, y],
  } = effect.meta
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建画布')
  const frame = createFrame(w, h),
    rgba = new ImageData(w, h)
  const start = () => createFx(effect, { x, y, actor })
  let fx = start()
  return (dt: number) => {
    if (fx.done()) fx = start()
    fx.update(dt)
    clearFrame(frame)
    fx.draw(frame, 'back')
    fx.draw(frame, 'front')
    composite(frame, rgba.data)
    ctx.putImageData(rgba, 0, 0)
  }
}
