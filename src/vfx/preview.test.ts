import { expect, it } from 'vitest'
import { readLibrary, defaults } from './library'
import { placement, spriteMask } from './layout'

it('过滤损坏的收藏、失效 ID、越界参数，保留可用预设', () => {
  expect(readLibrary('bad json')).toEqual({ favorites: [], presets: [] })
  const id = 'fire/campfire'
  const saved = readLibrary(
    JSON.stringify({
      favorites: [id, 'missing', id],
      presets: [
        null,
        { id, name: '蓝火', settings: { ...defaults, hue: 177 } },
        { id, name: '过快', settings: { ...defaults, speed: 1000 } },
      ],
    }),
  )
  expect(saved.favorites).toEqual([id])
  expect(saved.presets).toEqual([{ id, name: '蓝火', settings: { ...defaults, hue: 177 } }])
})

it('场景道具在角色之间，受击火花仍锚定敌人', () => {
  const meta = { size: [128, 128], origin: [64, 112] } as const
  const fire = placement({ ...meta, tags: ['prop'] }, undefined, false, true)
  expect(fire.heroX).toBeLessThan(fire.x - 40)
  expect(fire.enemyX).toBeGreaterThan(fire.x + 40)
  const hit = placement(meta, undefined, false, true)
  expect(hit.enemyX).toBe(hit.x)
})

it('镜像时剑刃起点和受击者同步换侧', () => {
  const meta = { size: [136, 104], origin: [44, 92], actor: 2 } as const
  const a = placement(meta, 58, false, true),
    b = placement(meta, 58, true, true)
  expect(a.x + b.x).toBe(a.width - 1)
  expect(b.enemyX).toBe(b.x - 58)
  expect(a.enemyX).toBe(a.x + 58)
  expect(a.y).toBe(b.y)
})

it('角色按透明度生成像素掩码，并保留原图颜色', () => {
  const mask = spriteMask(new Uint8ClampedArray([15, 20, 31, 255, 0, 0, 0, 0]), 2, 1, 1)
  expect([...mask.mask.data]).toEqual([1, 0])
  expect(mask.pixels[0]).toBe(0xff1f140f)
})
