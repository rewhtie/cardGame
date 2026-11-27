import { expect, it } from 'vitest'
import { cards } from '@/data/cards'
import { slimeGroup } from '@/data/enemies'
import { createBattle, dispatch } from '@/engine/battle'
import { applyDamage } from '@/engine/effects'
import type { BattleState, GameEvent } from '@/engine/types'

const setup = (): BattleState => {
  const s = createBattle({ seed: 1, deck: Array(10).fill('strike'), enemies: slimeGroup, cards }).state
  return structuredClone({ ...s, player: { ...s.player, statuses: { ...s.player.statuses, ferocious: 1 }, energy: 3 } })
}
const hit = (s: BattleState, n: number) => {
  const ev: GameEvent[] = []
  applyDamage(s, 'player', n, ev, 0, { source: { side: 'enemy', enemyIndex: 0 } })
}

it('受 20 伤 → 虚血 20；打出 6 伤 → 回 6，虚血失去', () => {
  let s = setup()
  hit(s, 20)
  expect(s.player.statuses.phantomHp).toBe(20)
  const hp = s.player.hp
  s = dispatch(s, { type: 'playCard', handIndex: 0, target: 0 }).state
  expect(s.player.hp).toBe(hp + 6)
  expect(s.player.statuses.phantomHp ?? 0).toBe(0)
})
it('10×2：只记最后一次 10', () => {
  const s = setup()
  hit(s, 10)
  hit(s, 10)
  expect(s.player.statuses.phantomHp).toBe(10)
})
it('回复不超过虚血', () => {
  let s = setup()
  hit(s, 3)
  const hp = s.player.hp
  s = dispatch(s, { type: 'playCard', handIndex: 0, target: 0 }).state
  expect(s.player.hp).toBe(hp + 3)
})
it('没有凶狠好斗不产生虚血', () => {
  const s0 = createBattle({ seed: 1, deck: ['ferocious', ...Array(9).fill('strike')], enemies: slimeGroup, cards }).state
  const s = structuredClone(s0)
  hit(s, 10)
  expect(s.player.statuses.phantomHp ?? 0).toBe(0)
})

it('伤害全被格挡：回不了血，虚血照样失去', () => {
  let s = setup()
  hit(s, 20)
  s.enemies[0]!.block = 50
  const hp = s.player.hp
  s = dispatch(s, { type: 'playCard', handIndex: 0, target: 0 }).state
  expect(s.player.hp).toBe(hp)
  expect(s.player.statuses.phantomHp ?? 0).toBe(0)
})
it('部分被格挡：只按敌人实际失去的生命回血', () => {
  let s = setup()
  hit(s, 20)
  s.enemies[0]!.block = 4
  const hp = s.player.hp
  s = dispatch(s, { type: 'playCard', handIndex: 0, target: 0 }).state
  expect(s.player.hp).toBe(hp + 2)
  expect(s.player.statuses.phantomHp ?? 0).toBe(0)
})
it('天命自动打出的伤害牌也会兑现虚血', () => {
  let s = setup()
  s.hand = ['destiny', ...s.hand.slice(1)]
  s.cards = { ...s.cards, destiny: cards.destiny! }
  s.drawPile = ['strike', ...s.drawPile]
  hit(s, 20)
  const hp = s.player.hp
  s = dispatch(s, { type: 'playCard', handIndex: 0 }).state
  expect(s.player.hp).toBe(hp + 6)
  expect(s.player.statuses.phantomHp ?? 0).toBe(0)
})
