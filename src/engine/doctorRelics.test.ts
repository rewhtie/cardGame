import { describe, expect, it } from 'vitest'
import { cards, classAllIds, starterDeck } from '@/data/cards'
import { characters } from '@/data/characters'
import { slime } from '@/data/enemies'
import { createBattle, dispatch } from './battle'
import { relicPotionSlots } from './relics'
import { maxPotions } from './run'
import type { BattleState, EnemyDef } from './types'

const idle: EnemyDef = { id: 'idle', name: '木桩', maxHp: 40, intents: [{ type: 'idle' }] }

const fight = (
  relics: string[],
  opts: {
    hand?: string[]
    energy?: number
    hp?: number
    discard?: string[]
    draw?: string[]
    enemies?: EnemyDef[]
    relicState?: Record<string, number>
  } = {},
): BattleState => {
  const s = createBattle({
    seed: 1,
    deck: starterDeck,
    enemies: opts.enemies ?? [slime],
    cards,
    relics,
    ...(opts.relicState && { relicState: opts.relicState }),
  }).state
  return {
    ...s,
    hand: opts.hand ?? s.hand,
    drawPile: opts.draw ?? s.drawPile,
    discardPile: opts.discard ?? s.discardPile,
    player: { ...s.player, energy: opts.energy ?? s.player.energy, hp: opts.hp ?? s.player.hp },
  }
}

const play = (s: BattleState, id: string, target = 0): BattleState =>
  dispatch(s, { type: 'playCard', handIndex: s.hand.indexOf(id), target }).state
const endTurn = (s: BattleState) => dispatch(s, { type: 'endTurn' }).state
const totalWounds = (s: BattleState) =>
  [...s.hand, ...s.drawPile, ...s.discardPile].filter((c) => c === 'wound').length

describe('鸦嘴医生遗物 · 治疗', () => {
  it('包扎：每次恢复生命把 1 张伤口置入弃牌堆', () => {
    const s = fight(['bandaging'], { hand: ['bandage'], energy: 2, hp: 40 })
    const after = play(s, 'bandage')
    expect(after.player.hp).toBe(46)
    expect(after.discardPile.filter((c) => c === 'wound')).toHaveLength(1)
  })

  it('香囊：恢复生命时获得 2 点格挡，且不产生伤口', () => {
    const s = fight(['herbalSachet'], { hand: ['bandage'], energy: 2, hp: 40 })
    const after = play(s, 'bandage')
    expect(after.player.block).toBe(2)
    expect(after.discardPile.filter((c) => c === 'wound')).toHaveLength(0)
  })

  it('包扎 + 香囊：一次治疗同时获得伤口与格挡', () => {
    const s = fight(['bandaging', 'herbalSachet'], { hand: ['bandage'], energy: 2, hp: 40 })
    const after = play(s, 'bandage')
    expect(after.player.block).toBe(2)
    expect(after.discardPile.filter((c) => c === 'wound')).toHaveLength(1)
  })

  it('满血时不触发治疗钩子（不白加伤口 / 格挡）', () => {
    const s = fight(['bandaging', 'herbalSachet'], { hand: ['bandage'], energy: 2, hp: 80 })
    const after = play(s, 'bandage')
    expect(after.player.block).toBe(0)
    expect(after.discardPile.filter((c) => c === 'wound')).toHaveLength(0)
  })
})

describe('鸦嘴医生遗物 · 战斗开始 / 回合开始', () => {
  it('毒囊：战斗开始所有敌人 6 层中毒', () => {
    const s = fight(['toxinSac'], { enemies: [slime, { ...slime, id: 's2' }] })
    expect(s.enemies.map((e) => e.statuses.poison)).toEqual([6, 6])
  })

  it('解剖刀：第一回合额外抽 2 张并塞 1 张伤口，之后回合不再触发', () => {
    const s = fight(['scalpel'])
    expect(s.hand).toHaveLength(7)
    expect(totalWounds(s)).toBe(1)
    const t2 = endTurn(s)
    expect(t2.hand).toHaveLength(5)
    expect(totalWounds(t2)).toBe(1)
  })

  it('渡鸦面具：最大能量 +1，每回合开始塞 2 张伤口', () => {
    const s = fight(['ravenMask'])
    expect(s.player.maxEnergy).toBe(4)
    expect(s.player.energy).toBe(4)
    expect(totalWounds(s)).toBe(2)
    const t2 = endTurn(s)
    expect(totalWounds(t2)).toBe(4)
  })

  it('疫苗：战斗开始获得 2 层再生并塞 1 张伤口，回合结束回复 2 点生命', () => {
    const s = fight(['vaccine'], { hp: 70, enemies: [idle] })
    expect(s.player.statuses.regen).toBe(2)
    expect(totalWounds(s)).toBe(1)
    const after = endTurn(s)
    expect(after.player.hp).toBe(72)
    expect(after.player.statuses.regen).toBe(1)
  })
})

describe('鸦嘴医生遗物 · 回合结束 / 战斗胜利', () => {
  it('骨灰罐：弃牌堆每 3 张伤口给 2 格挡，挡掉等量攻击', () => {
    const s = fight(['boneUrn'], { discard: ['wound', 'wound', 'wound'], hand: [] })
    const after = endTurn(s) // 史莱姆攻击 8，先被 2 点格挡吸收
    expect(after.player.hp).toBe(74)
  })

  it('骨灰罐：向下取整，5 张伤口仍只给 2 格挡', () => {
    const s = fight(['boneUrn'], { discard: ['wound', 'wound', 'wound', 'wound', 'wound'], hand: [] })
    expect(endTurn(s).player.hp).toBe(74)
  })

  it('病历簿：战斗胜利时每 5 张伤口回复 2 点生命', () => {
    const s = fight(['caseFile'], { hand: ['strike', 'wound', 'wound', 'wound', 'wound', 'wound'], hp: 50 })
    s.enemies[0]!.hp = 1
    const after = play(s, 'strike')
    expect(after.phase).toBe('won')
    expect(after.player.hp).toBe(52)
  })

  it('病榻护符：回合结束生命不高于一半时回复 3 点，高于一半不触发', () => {
    const low = fight(['sickbedAmulet'], { hp: 40, enemies: [idle], hand: [] })
    expect(endTurn(low).player.hp).toBe(43)
    const high = fight(['sickbedAmulet'], { hp: 41, enemies: [idle], hand: [] })
    expect(endTurn(high).player.hp).toBe(41)
  })
})

describe('鸦嘴医生遗物 · 出牌 / 计数', () => {
  it('培养皿：每打出一张能力牌，所有敌人 8 层中毒', () => {
    const s = fight(['petriDish'], { hand: ['pusBlood'], energy: 2, enemies: [slime, { ...slime, id: 's2' }] })
    const after = play(s, 'pusBlood')
    expect(after.enemies.map((e) => e.statuses.poison)).toEqual([8, 8])
  })

  it('瘟疫之钟：每 3 个回合给所有敌人 3 层中毒，计数跨战斗保留', () => {
    let s = fight(['plagueBell'], { enemies: [idle] })
    expect(s.enemies[0]!.statuses.poison).toBeUndefined()
    s = endTurn(s) // 第 2 回合，计数 2
    expect(s.enemies[0]!.statuses.poison).toBeUndefined()
    s = endTurn(s) // 第 3 回合触发
    expect(s.enemies[0]!.statuses.poison).toBe(3)

    const carried = fight(['plagueBell'], { enemies: [idle], relicState: { plagueBell: 2 } })
    expect(carried.enemies[0]!.statuses.poison).toBe(3)
  })

  it('手术包：每打出 5 张牌回复 1 点生命', () => {
    const s = fight(['surgicalKit'], { hand: ['strike', 'strike', 'strike', 'strike', 'strike'], energy: 5, hp: 70 })
    let cur = s
    for (let i = 0; i < 5; i++) cur = play(cur, 'strike')
    expect(cur.player.hp).toBe(71)
  })

  it('药箱：药水栏位 +2', () => {
    expect(relicPotionSlots(['medicineChest'])).toBe(2)
    expect(maxPotions(['medicineChest'])).toBe(5)
  })
})

describe('鸦嘴医生遗物 × 卡牌适配', () => {
  it('毒囊 + 毒针：中毒层数叠加', () => {
    const s = fight(['toxinSac'], { hand: ['venom'], energy: 1 })
    expect(s.enemies[0]!.statuses.poison).toBe(6)
    expect(play(s, 'venom').enemies[0]!.statuses.poison).toBe(10)
  })

  it('培养皿 + 脓血：能力牌同时给玩家脓血与全场中毒', () => {
    const s = fight(['petriDish'], { hand: ['pusBlood'], energy: 2 })
    const after = play(s, 'pusBlood')
    expect(after.player.statuses.pus).toBe(1)
    expect(after.enemies[0]!.statuses.poison).toBe(8)
  })

  it('培养皿：医生的每张能力牌都触发全场中毒', () => {
    const powerIds = (classAllIds.doctor ?? []).filter((id) => cards[id]?.kind === 'power')
    expect(powerIds.length).toBeGreaterThan(0)
    for (const id of powerIds) {
      const cost = typeof cards[id]!.cost === 'number' ? (cards[id]!.cost as number) : 0
      const s = fight(['petriDish'], { hand: [id], energy: Math.max(3, cost), enemies: [idle] })
      const after = play(s, id)
      expect(after.enemies[0]!.statuses.poison, `${id} 应触发培养皿`).toBe(8)
    }
  })

  it('渡鸦面具 + 裹尸布：伤口一直留在弃牌堆，不参与洗牌', () => {
    const s = fight(['ravenMask', 'shroud'], { enemies: [idle] })
    expect(totalWounds(s)).toBe(2)
    const after = endTurn(s)
    expect(after.discardPile.filter((c) => c === 'wound')).toHaveLength(4)
    expect([...after.hand, ...after.drawPile].filter((c) => c === 'wound')).toHaveLength(0)
  })
})

describe('鸦嘴医生 · 遗物池一致性', () => {
  it('items 里标注「鸦嘴医生专属」的遗物都应进入医生的专属遗物池', () => {
    const doctor = characters.find((c) => c.id === 'plagueDoctor')!
    const exclusive = new Set(doctor.exclusiveRelics ?? [])
    for (const id of ['toxinSac', 'plagueBell', 'medicineChest', 'sickbedAmulet', 'scalpel', 'caseFile', 'boneUrn', 'ravenMask', 'herbalSachet', 'vaccine', 'petriDish', 'surgicalKit', 'shroud', 'abandonBadge'])
      expect(exclusive.has(id), `${id} 应是医生专属遗物`).toBe(true)
  })
})
