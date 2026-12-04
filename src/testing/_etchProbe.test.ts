import { it } from 'vitest'
import { cards } from '@/data/cards'
import { enemyCatalog } from '@/data/enemies'
import { createBattle, dispatch } from '@/engine/battle'
import { currentIntent } from '@/engine/intents'
import type { BattleState, EnemyDef } from '@/engine/types'

// 临时探针：单独看「蚀」的输出。玩家不出牌，每回合固定拿 block 点格挡，逐回合记录
const etch = enemyCatalog.find((e) => e.def.id === 'elite-etch')!.def
const TURNS = 20

function describe(e: BattleState['enemies'][number], s: BattleState) {
  const it = currentIntent(e, s.enemies)
  if (!it) return '?'
  return [it, ...((it as { also?: (typeof it)[] }).also ?? [])]
    .map((a) => {
      const x = a as { type: string; damage?: number; hits?: number; status?: string; stacks?: number; block?: number; cardId?: string; count?: number }
      if (x.type === 'attack') return `攻${x.damage}${x.hits ? `×${x.hits}` : ''}`
      if (x.type === 'defend') return `防${x.block}`
      if (x.type === 'addCards') return `塞${x.cardId}×${x.count}`
      return `${x.type}:${x.status}${x.stacks}`
    })
    .join('+')
}

function run(label: string, enemy: EnemyDef, blockPerTurn: number, enemyStartHp?: number) {
  let s = createBattle({ seed: 1, deck: Array(10).fill('strike'), enemies: [enemy], cards, playerMaxHp: 999 }).state
  if (enemyStartHp !== undefined) s.enemies[0]!.hp = enemyStartHp
  const lines = [`\n--- ${label}，每回合格挡 ${blockPerTurn}，起始血量 ${s.enemies[0]!.hp} ---`, '回合 | 意图 | 攻击掉血(被挡) | 中毒掉血 | 回合后你中毒 | 蚀力量 | 蚀中毒 | 蚀回血 | 蚀血量']
  let atkTotal = 0
  let poiTotal = 0
  for (let t = 1; t <= TURNS && s.phase === 'player'; t++) {
    const e = s.enemies[0]!
    const intent = describe(e, s)
    s = { ...s, player: { ...s.player, block: blockPerTurn } }
    const { state, events } = dispatch(s, { type: 'endTurn' })
    let atk = 0
    let blocked = 0
    let poi = 0
    let heal = 0
    let nextIsPoison = false
    for (const ev of events) {
      if (ev.type === 'statusTriggered' && ev.target === 'player') nextIsPoison = ev.status === 'poison'
      if (ev.type === 'damageDealt' && ev.target === 'player') {
        if (nextIsPoison) poi += ev.amount
        else { atk += ev.amount; blocked += ev.blocked }
        nextIsPoison = false
      }
      if (ev.type === 'healed' && ev.target === 'enemy') heal += ev.amount
    }
    atkTotal += atk
    poiTotal += poi
    s = state
    const e2 = s.enemies[0]!
    lines.push(`${t} | ${intent} | ${atk}(${blocked}) | ${poi} | ${s.player.statuses.poison ?? 0} | ${e2.statuses.strength ?? 0} | ${e2.statuses.poison ?? 0} | ${heal} | ${e2.hp}`)
  }
  lines.push(`合计：攻击 ${atkTotal}，中毒 ${poiTotal}，总计 ${atkTotal + poiTotal}`)
  return lines.join('\n')
}

it('蚀单体表现', () => {
  const noInfect = { ...etch, startStatuses: { ...etch.startStatuses, infectPoison: 0 } }
  console.log([
    `开局状态：${JSON.stringify(etch.startStatuses)}  血量 ${etch.maxHp}`,
    run('新版蚀', etch, 0),
    run('新版蚀', etch, 6),
    run('新版蚀', etch, 12),
    run('新版蚀（半血看再生）', etch, 12, 40),
    run('新版蚀（去掉感染）', noInfect, 12),
    run('旧版蚀（伤口滋生）', { ...etch, startStatuses: { woundSpawn: 1 } }, 12),
  ].join('\n'))
})
