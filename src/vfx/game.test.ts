import { hitTime, nativeAnchor } from './layout'
import { beats } from './beats'
import { expect, it } from 'vitest'
import { activeAuras, readOptions, cardBackdrop } from './game'
import { cleanRule } from './rules'
import { catalog } from './catalog'
import { defaults } from './library'
const hit = { type: 'damageDealt', target: 'enemy', amount: 2, blocked: 0 } as const
const card = { type: 'cardPlayed', cardId: 'ironFist', handIndex: 0 } as const
it('按动作分段，不把反伤、毒和下一批伤害算进连击', () => {
  const b = beats([
    card,
    hit,
    { ...hit, target: 'player' },
    { type: 'statusTriggered', target: 'enemy', status: 'poison' },
    hit,
    hit,
    card,
    hit,
  ])
  expect(b.map((x) => x.index)).toEqual([0, 1, 0, 0, 0, 2, 0, 1])
  expect(b[0]?.total).toBe(2)
  expect(b[7]?.total).toBe(1)
  expect(beats([hit])[0]?.source).toBeUndefined()
})
it('常驻状态限量，优先控制和持续伤害', () =>
  expect(activeAuras({ strength: 3, poison: 2, stunned: 1, burn: 0 }, 2)).toEqual([
    'stunned',
    'poison',
  ]))
it('坏设置恢复默认值', () =>
  expect(readOptions('{"speed":-1,"quality":9}')).toEqual({ speed: 1, quality: 2 }))
it('仅保留有效槽位、图鉴素材和预设参数', () => {
  const attack = { id: 'fire/fireball', settings: defaults }
  expect(
    cleanRule('card', { attack, death: attack, hit: { ...attack, id: 'bad' }, motion: 'dash' }),
  ).toEqual({ attack, motion: 'dash' })
})
it('游戏的静态素材引用都能在图鉴找到', () => {
  const files = import.meta.glob(
    ['./*.ts', '!./*.test.ts', '../ui/**/*.vue', '../ui/battle/*.ts'],
    { query: '?raw', import: 'default', eager: true },
  ) as Record<string, string>
  const ids = new Set(catalog.map((x) => x.id))
  const refs = Object.values(files)
    .flatMap((s) => Array.from(s.matchAll(/['"]([a-z]+\/[a-z-]+)['"]/g), (m) => m[1]!))
    .filter((id) => catalog.some((c) => id.startsWith(c.category + '/')))
  expect(refs.filter((id) => !ids.has(id))).toEqual([])
  expect(new Set(refs).size).toBeGreaterThan(40)
})

it('实战镜像以受击点为轴，场景中心不受脚点影响', () => {
  const meta = { size: [136, 104], origin: [44, 92] } as const
  expect(nativeAnchor(meta, 58, false, false)).toEqual([102, 73])
  expect(nativeAnchor(meta, 58, true, false)).toEqual([33, 73])
  expect(nativeAnchor(meta, undefined, false, true)).toEqual([68, 52])
})
it('从原素材打击帧开始并短暂顿帧，收尾不延长演出', () => {
  const hit = { t: 0.335, stop: 0.2 }
  expect(hitTime(0, 1, hit)).toBe(0.335)
  expect(hitTime(0.05, 1, hit)).toBe(0.335)
  expect(hitTime(1, 1, hit)).toBeCloseTo(1)
  expect(hitTime(0.5, 2)).toBe(1)
})
it('敌方出击仅统计对玩家的伤害，药水开启新分组', () => {
  const list = beats([
    { type: 'enemyActed', enemyIndex: 0, intent: { type: 'attack', damage: 3 } },
    hit,
    { ...hit, target: 'player' },
    { type: 'potionUsed', potionId: 'firePotion', enemyIndex: 1 },
    { ...hit, enemyIndex: 1 },
  ])
  expect(list.map((b) => b.index)).toEqual([0, 0, 1, 0, 1])
  expect(list[3]?.firstTarget).toBe(1)
})

it('仅指定牌触发短背景，升级牌沿用原卡，普通打击不触发', () => {
  expect(cardBackdrop('strike')).toBeUndefined()
  expect(cardBackdrop('execute')).toBe('transitions/slash-wipe')
  expect(cardBackdrop('frostWorld+')).toBe('weather/blizzard')
  expect(cardBackdrop('plagueMist')).toBe('weather/fog')
})
