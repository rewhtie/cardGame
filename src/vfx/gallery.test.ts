import { expect, it } from 'vitest'
import { catalog, matches } from './catalog'

it('每个特效源码都有唯一的中英文目录项，不收录辅助模块', () => {
  const files = import.meta.glob(['../vendor/pixelfx/fx/*/*.js', '!../vendor/pixelfx/fx/*/_*.js'])
  const ids = Object.keys(files).map((path) => path.split('/fx/')[1]!.slice(0, -3))
  expect(new Set(catalog.map((f) => f.category)).size).toBe(21)
  expect(catalog).toHaveLength(244)
  expect(catalog.map((f) => f.id).sort()).toEqual(ids.sort())
  expect(catalog.every((f) => /[\u4e00-\u9fff]/.test(f.name))).toBe(true)
})

it('按中文、英文及路径查找同一特效', () => {
  for (const q of ['剑刃斩击', '  Sword Slash ', 'melee/sword-slash']) {
    expect(catalog.filter((f) => matches(f, q)).map((f) => f.id)).toEqual(['melee/sword-slash'])
  }
})
