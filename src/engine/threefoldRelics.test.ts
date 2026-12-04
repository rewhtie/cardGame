import { describe, expect, it } from 'vitest'
import { createBattle, dispatch } from './battle'
import type { BattleState, CardDef, EnemyDef } from './types'

const attack = (id: string): CardDef => ({
  id,
  rarity: 'white',
  name: id,
  cost: 0,
  target: 'enemy',
  kind: 'attack',
  effects: [{ type: 'damage', amount: 1 }],
  text: '',
})
const skill = (id: string): CardDef => ({
  id,
  rarity: 'white',
  name: id,
  cost: 0,
  target: 'self',
  kind: 'skill',
  effects: [{ type: 'block', amount: 5 }],
  text: '',
})
const cards: Record<string, CardDef> = { a: attack('a'), sk: skill('sk') }
/** 纯蓄力的木桩：不会挡伤害，方便逐点核对命中次数 */
const dummy: EnemyDef = { id: 'dummy', name: 'dummy', maxHp: 500, intents: [{ type: 'idle' }] }

const fight = (relics: string[], deck: string[]): BattleState =>
  createBattle({ seed: 1, deck, enemies: [dummy], cards, relics }).state
const play = (s: BattleState, handIndex = 0) =>
  dispatch(s, { type: 'playCard', handIndex, target: 0 }).state
const endTurn = (s: BattleState) => dispatch(s, { type: 'endTurn' }).state
const enemyHp = (s: BattleState) => s.enemies[0]!.hp

describe('三相圣物：每场战斗只触发一次', () => {
  it('杀戮人偶：第一张攻击牌重放 1 次并消耗', () => {
    let s = fight(['killingDoll'], Array(10).fill('a'))
    const start = enemyHp(s)
    s = play(s)
    expect(start - enemyHp(s)).toBe(2) // 本体 1 点 + 重放 1 点
    expect(s.exhaustPile).toContain('a') // 重放过的攻击牌被消耗
  })

  it('杀戮人偶：同一场战斗的第二张攻击牌不再重放，换回合也不恢复', () => {
    let s = fight(['killingDoll'], Array(10).fill('a'))
    const start = enemyHp(s)
    s = play(s)
    s = play(s)
    expect(start - enemyHp(s)).toBe(3) // 第二张只命中 1 点
    s = play(endTurn(s))
    expect(start - enemyHp(s)).toBe(4) // 下一回合仍然不重放
  })

  it('混沌之戒：第一张技能牌把抽牌堆里的同名牌全部打出', () => {
    const base = fight(['chaosRing'], Array(10).fill('sk'))
    // 手牌 2 张、抽牌堆 3 张同名技能牌，其余留在弃牌堆，便于精确计数
    const s: BattleState = {
      ...base,
      hand: ['sk', 'sk'],
      drawPile: ['sk', 'sk', 'sk'],
      discardPile: [],
      player: { ...base.player, energy: 10 },
    }
    const first = play(s)
    expect(first.player.block).toBe(20) // 打出 1 张 + 自动打出抽牌堆 3 张，每张 5 点
    const second = play(first)
    expect(second.player.block).toBe(25) // 第二张技能牌不再触发，只加自己的 5 点
  })

  it('混沌之戒：换场战斗后重新生效', () => {
    // 两场独立战斗，各自的第一张技能牌都要触发
    for (let round = 0; round < 2; round++) {
      const base = fight(['chaosRing'], Array(10).fill('sk'))
      const s: BattleState = {
        ...base,
        hand: ['sk'],
        drawPile: ['sk', 'sk'],
        discardPile: [],
        player: { ...base.player, energy: 10 },
      }
      expect(play(s).player.block).toBe(15)
    }
  })
})
