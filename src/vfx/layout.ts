interface Geometry {
  size: readonly [number, number]
  origin: readonly [number, number]
  actor?: number
  tags?: string[]
}

/** 素材自身的脚点不一定在中间。先居中其原生画幅，再镜像整套坐标。 */
export function placement(
  meta: Geometry,
  target: number | undefined,
  flip: boolean,
  scene: boolean,
) {
  const [w, h] = meta.size
  const [ox, oy] = meta.origin
  const height = Math.max(h, Math.ceil((w * 9) / 16), scene ? 128 : 0)
  const width = Math.round((height * 16) / 9)
  const mirror = (x: number) => (flip ? width - 1 - x : x)
  const anchor = Math.floor((width - w) / 2) + ox
  const y = Math.floor((height - h) / 2) + oy
  const onHero = !!meta.actor || target !== undefined
  const full = w >= 300 && h >= 160 && !onHero
  const scenery =
    full ||
    (!onHero &&
      meta.tags?.some((tag) => ['prop', 'ambient', 'critter', 'pickup', 'ui'].includes(tag)))
  const floor = full ? height - 20 : Math.min(height - 5, y + (oy <= h * 0.55 ? 20 : 0))
  const margin = Math.round(width * 0.2)
  const other = (onHero ? anchor > width - 106 : anchor >= 106) ? anchor - 86 : anchor + 86
  const hero = onHero ? anchor : other
  const enemy = target !== undefined ? anchor + target : onHero ? other : anchor
  return {
    width,
    height,
    x: mirror(anchor),
    y,
    floor,
    heroX: mirror(scenery ? margin : hero),
    enemyX: mirror(scenery ? width - margin : enemy),
  }
}

/** 把游戏 WebP 的透明通道和颜色转换为 PixelFX 需要的轮廓，而不是演示用人偶。 */
export function spriteMask(rgba: Uint8ClampedArray, w: number, h: number, k: number) {
  const data = new Uint8Array(w * h),
    pixels = new Uint32Array(w * h)
  for (let i = 0; i < data.length; i++) {
    const j = i * 4
    if (rgba[j + 3]! < 96) continue
    data[i] = 1
    pixels[i] = 0xff000000 | (rgba[j + 2]! << 16) | (rgba[j + 1]! << 8) | rgba[j]!
  }
  return {
    mask: { data, w, h },
    pixels,
    x: -Math.floor(w / 2),
    y: -h,
    w,
    h,
    k,
    head: [0, -h],
    chest: [0, -Math.round(h * 0.65)],
  }
}

/** 原生画布以角色胸口或独立素材的中心对齐，而不是对齐左上角。 */
export function nativeAnchor(
  meta: Geometry,
  target: number | undefined,
  flip: boolean,
  center: boolean,
): [number, number] {
  const [w, h] = meta.size
  if (center) return [w / 2, h / 2]
  const x = meta.origin[0] + (target ?? 0)
  return [flip ? w - 1 - x : x, meta.origin[1] - 19]
}
/** 游戏已做过蓄力。直接采样命中点，把原招式的停顿压到片长的 10% 以内。 */
export function hitTime(progress: number, duration: number, hit?: { t: number; stop?: number }) {
  if (!hit) return progress * duration
  const hold = Math.min(0.1, (hit.stop ?? 0) / duration)
  return hit.t + (Math.max(0, progress - hold) / (1 - hold)) * (duration - hit.t)
}
