import type { Action, BattleState, DispatchResult } from '../types'
import { cheatDamage, cheatDraw, cheatEnergy, cheatStatus } from './cheats'
import { usePotion } from './potions'
import { playCard, resolvePending } from './play'
import { invalid } from './shared'
import { command, endTurn } from './turn'
export function dispatch(state: BattleState, action: Action): DispatchResult {
  if (state.phase === 'won' || state.phase === 'lost') return invalid(state, '战斗已结束')
  switch (action.type) {
    case 'playCard':
      return playCard(state, action.handIndex, action.target, action.pick)
    case 'endTurn':
      return endTurn(state)
    case 'resolve':
      return resolvePending(state, action.picks)
    case 'command':
      return command(state, action.minion, action.choice)
    case 'usePotion':
      return usePotion(state, action.potionId, action.target)
    case 'cheatDamage':
      return cheatDamage(state, action.amount)
    case 'cheatDraw':
      return cheatDraw(state, action.count)
    case 'cheatEnergy':
      return cheatEnergy(state, action.amount)
    case 'cheatStatus':
      return cheatStatus(state, action.side, action.enemyIndex, action.status, action.stacks)
  }
}
