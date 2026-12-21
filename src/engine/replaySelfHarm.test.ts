import { describe, expect, it } from 'vitest'
import { createBattle, dispatch } from './battle'
import type { BattleState, CardDef, EnemyDef } from './types'

/** 透支：先按当前力量打 30，再失去 30 点力量（下回合结束才恢复） */
const overdraft: CardDef = {
  id: 'od',
  rarity: 'gold',
  name: '透支',
  cost: 0,
  target: 'enemy',
  kind: 'attack',
  effects: [
    { type: 'damage', amount: 30 },
    { type: 'overdraft', amount: 30 },
  ],
  text: '',
}
const cards: Record<string, CardDef> = { od: overdraft }
const dummy: EnemyDef = { id: 'dummy', name: 'dummy', maxHp: 500, intents: [{ type: 'idle' }] }

const fight = (relics: string[]): BattleState =>
  createBattle({ seed: 1, deck: Array(10).fill('od'), enemies: [dummy], cards, relics }).state
const play = (s: BattleState) => dispatch(s, { type: 'playCard', handIndex: 0, target: 0 }).state
const strength = (s: BattleState) => s.player.statuses.strength ?? 0

describe('重放与自损：代价最后结算', () => {
  it('没有重放时照常：打 30 点，失去 30 点力量', () => {
    const s = play(fight([]))
    expect(500 - s.enemies[0]!.hp).toBe(30)
    expect(strength(s)).toBe(-30)
  })

  it('杀戮人偶：重放的一击仍按原力量算，两段各 30，代价只付一次', () => {
    const s = play(fight(['killingDoll']))
    expect(500 - s.enemies[0]!.hp).toBe(60)
    expect(strength(s)).toBe(-30)
  })

  it('二重长矛：三段各 30，代价只付一次', () => {
    const s = play(fight(['doubleSpear']))
    expect(500 - s.enemies[0]!.hp).toBe(90)
    expect(strength(s)).toBe(-30)
  })

  it('重放之后力量确实掉了：下一张透支只打 0 点', () => {
    let s = play(fight(['killingDoll']))
    s = play(s)
    expect(500 - s.enemies[0]!.hp).toBe(60) // 第二张力量 -30，30 - 30 = 0
    expect(strength(s)).toBe(-60)
  })
})
