import { POTION_RULES } from '../potions'
import { draft, firstTargetableEnemy, isAlive, isTargetable, resolveEffect } from '../effects'
import { endBattleIfOver, invalid } from './shared'
import type { BattleState, DispatchResult, Effect, GameEvent } from '../types'
/** 贤者水晶：药水数值翻倍（上限 999） */
export const SAGE_CRYSTAL = 'sageCrystal'
export const SAGE_MULT = 3
function scalePotionEffect(effect: Effect, mult: number): Effect {
  if (mult === 1) return effect
  const x = (n: number) => Math.min(999, n * mult)
  switch (effect.type) {
    case 'damage':
    case 'block':
    case 'heal':
    case 'gainEnergy':
      return { ...effect, amount: x(effect.amount) }
    case 'applyStatus':
      return { ...effect, stacks: x(effect.stacks) }
    case 'draw':
    case 'fetch':
      return { ...effect, count: x(effect.count) }
    default:
      return effect
  }
}

export function usePotion(state: BattleState, potionId: string, target?: number): DispatchResult {
  if (state.phase !== 'player') return invalid(state, '当前不是玩家回合')
  if (state.pending) return invalid(state, '请先完成当前的选择')
  const rule = POTION_RULES[potionId]
  if (!rule) return invalid(state, `未知药水 ${potionId}`)

  let enemyIndex = 0
  if (rule.target === 'enemy') {
    enemyIndex = target ?? firstTargetableEnemy(state)
    const t = state.enemies[enemyIndex]
    if (!Number.isInteger(enemyIndex) || !t || !isAlive(t)) return invalid(state, '目标无效')
    if (!isTargetable(t)) return invalid(state, '它正被保护，无法选中')
  }

  const s = draft(state)
  const events: GameEvent[] = [
    { type: 'potionUsed', potionId, ...(rule.target === 'enemy' && { enemyIndex }) },
  ]
  const mult = s.relics.includes(SAGE_CRYSTAL) ? SAGE_MULT : 1
  for (const effect of rule.effects)
    resolveEffect(s, scalePotionEffect(effect, mult), events, 0, enemyIndex)
  endBattleIfOver(s, events)
  return { state: s, events }
}
