import { describe, expect, it } from 'vitest'
import { createBattle, dispatch } from './battle'
import type { BattleState, CardDef, EnemyDef } from './types'

/** 透支：造成 30 点伤害并失去 30 点力量，直到下个回合结束前 */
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

const fight = (relics: string[] = []): BattleState =>
  createBattle({ seed: 1, deck: Array(10).fill('od'), enemies: [dummy], cards, relics }).state
const play = (s: BattleState) => dispatch(s, { type: 'playCard', handIndex: 0, target: 0 }).state
const end = (s: BattleState) => dispatch(s, { type: 'endTurn' }).state
const strength = (s: BattleState) => s.player.statuses.strength ?? 0
const due = (s: BattleState) => s.player.statuses.overdraft ?? 0

describe('透支的恢复时机：每笔各自记回合', () => {
  it('打出的当回合不恢复，下个回合结束才还回来', () => {
    let s = play(fight())
    expect([strength(s), due(s)]).toEqual([-30, 30])
    s = end(s)
    expect([strength(s), due(s)]).toEqual([-30, 30])
    s = end(s)
    expect([strength(s), due(s)]).toEqual([0, 0])
  })

  it('重放只多打收益，代价还是只付一次', () => {
    let s = play(fight(['killingDoll']))
    expect(500 - s.enemies[0]!.hp).toBe(60)
    expect([strength(s), due(s)]).toEqual([-30, 30])
    s = end(s)
    s = end(s)
    expect([strength(s), due(s)]).toEqual([0, 0])
  })

  it('隔一回合再打一张：第 2 回合是 -60，但只还第 1 笔', () => {
    let s = play(fight())
    s = end(s)
    s = play(s)
    expect([strength(s), due(s)]).toEqual([-60, 60])
    s = end(s)
    // 只恢复第 1 回合那笔，第 2 回合的还要再等一回合
    expect([strength(s), due(s)]).toEqual([-30, 30])
    s = end(s)
    expect([strength(s), due(s)]).toEqual([0, 0])
  })

  it('同一回合打两张：两笔同时到期，一起恢复', () => {
    let s = play(fight())
    s = play(s)
    expect([strength(s), due(s)]).toEqual([-60, 60])
    s = end(s)
    expect([strength(s), due(s)]).toEqual([-60, 60])
    s = end(s)
    expect([strength(s), due(s)]).toEqual([0, 0])
  })
})
