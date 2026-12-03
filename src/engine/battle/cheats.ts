import { addStatus, applyDamage, draft, drawCards, shiftStatus } from '../effects'
import { statusById } from '../statuses'
import { endBattleIfOver, invalid } from './shared'
import type { BattleState, DispatchResult, GameEvent, Side } from '../types'
export function cheatDamage(state: BattleState, amount: number): DispatchResult {
  if (state.phase !== 'player') return invalid(state, '当前不是玩家回合')
  const s = draft(state)
  const events: GameEvent[] = []
  s.enemies.forEach((_, i) => applyDamage(s, 'enemy', amount, events, i))
  endBattleIfOver(s, events)
  return { state: s, events }
}

export function cheatDraw(state: BattleState, count: number): DispatchResult {
  if (state.phase !== 'player') return invalid(state, '当前不是玩家回合')
  const s = draft(state)
  const events: GameEvent[] = []
  drawCards(s, count, events)
  return { state: s, events }
}

export function cheatEnergy(state: BattleState, amount: number): DispatchResult {
  if (state.phase !== 'player') return invalid(state, '当前不是玩家回合')
  const s = draft(state)
  s.player.energy += amount
  return { state: s, events: [] }
}

export function cheatStatus(
  state: BattleState,
  side: Side,
  enemyIndex: number,
  status: string,
  stacks: number,
): DispatchResult {
  if (state.phase !== 'player') return invalid(state, '当前不是玩家回合')
  if (!statusById[status]) return invalid(state, `未知状态：${status}`)
  if (stacks === 0) return invalid(state, '层数不能为 0')
  const s = draft(state)
  const events: GameEvent[] = []
  if (stacks > 0) {
    addStatus(s, side, enemyIndex, status, stacks, events)
    return { state: s, events }
  }
  // 负数：扣层，扣到 0 以下直接移除（不会变成负的力量 / 敏捷）
  const owner = side === 'player' ? s.player : s.enemies[enemyIndex]
  const have = owner?.statuses[status] ?? 0
  if (!owner || have === 0) return { state: s, events }
  if (have + stacks <= 0) {
    delete owner.statuses[status]
    events.push({
      type: 'statusRemoved',
      target: side,
      status,
      ...(side === 'enemy' ? { enemyIndex } : {}),
    })
  } else {
    shiftStatus(s, side, enemyIndex, status, stacks, events)
  }
  return { state: s, events }
}
