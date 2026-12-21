import { rawId } from '../enchant'
import { fireRelics } from '../relics'
import { STATUSES } from '../statuses'
import {
  addStatus,
  applyDamage,
  deathSplits,
  drawCards,
  exhaustCard,
  isAlive,
  isCombatRemaining,
  shiftStatus,
} from '../effects'
import type { BattleState, DispatchResult, GameEvent } from '../types'
export function invalid(state: BattleState, reason: string): DispatchResult {
  return { state, events: [{ type: 'invalidAction', reason }] }
}

export function endBattleIfOver(s: BattleState, events: GameEvent[]): boolean {
  deathSplits(s, events)
  if (
    (s.pendingOneShotCards?.length || s.pendingBlazeCards?.length || s.pendingReplays?.length) &&
    s.pending &&
    s.player.hp > 0
  )
    return false
  if (s.pendingOneShotCards?.length) {
    for (const id of s.pendingOneShotCards) removeOneShot(s, id)
    delete s.pendingOneShotCards
  }
  if (s.pendingBlazeCards?.length) {
    const queued = s.pendingBlazeCards
    delete s.pendingBlazeCards
    for (const { cardId, exhaust } of queued) blazeSettle(s, cardId, exhaust, events)
  }
  if (!s.enemies.some(isCombatRemaining) && s.player.hp > 0) {
    s.phase = 'won'
    fireRelics(s, 'onBattleWon', events)
    events.push({ type: 'battleEnded', result: 'won' })
    return true
  }
  if (s.player.hp <= 0) {
    s.phase = 'lost'
    events.push({ type: 'battleEnded', result: 'lost' })
    return true
  }
  return false
}

export function removeOneShot(s: BattleState, cardId: string) {
  const index = s.deckOrigins?.[cardId]
  if (index === undefined || s.removedDeckIndices?.includes(index)) return
  s.removedDeckIndices = [...(s.removedDeckIndices ?? []), index]
}

export function finishOneShot(s: BattleState, cardId: string) {
  if (s.pending && s.player.hp > 0) {
    s.pendingOneShotCards = [...(s.pendingOneShotCards ?? []), cardId]
  } else removeOneShot(s, cardId)
}

/** 待选牌的俱焚结算延迟到选择结束。 */
export function blazeAfterPlay(
  s: BattleState,
  cardId: string,
  exhaust: boolean,
  events: GameEvent[],
) {
  if (s.pending && s.player.hp > 0) {
    s.pendingBlazeCards = [...(s.pendingBlazeCards ?? []), { cardId, exhaust }]
  } else blazeSettle(s, cardId, exhaust, events)
}

export function blazeSettle(s: BattleState, cardId: string, exhaust: boolean, events: GameEvent[]) {
  if (exhaust) {
    exhaustCard(s, restoreId(cardId), events, false)
    events.push({ type: 'cardExhausted', cardId })
  }
  if (s.player.hp > 0) drawCards(s, 1, events)
}

/** 蓄势的成长实例（#g）离开手牌后变回原牌，下次重新从头累积 */
export const restoreId = (id: string) => id.replace(/#g\d+$/, '')

export function triggerPossession(s: BattleState, events: GameEvent[]) {
  for (const id of s.hand) {
    if (rawId(id) !== 'possession' || s.player.hp <= 0) continue
    events.push({ type: 'cardTriggered', cardId: id })
    applyDamage(s, 'player', 1, events)
  }
}

/** 出牌结算完后，存活敌人身上的"汲取"类被动削弱玩家的力量和敏捷，削弱量记在玩家的"枯竭"上 */
export function drainPlayer(s: BattleState, events: GameEvent[]) {
  for (const enemy of s.enemies) {
    if (!isAlive(enemy)) continue
    for (const def of STATUSES) {
      const stacks = enemy.statuses[def.id] ?? 0
      if (stacks <= 0 || !def.afterPlayerCard) continue
      const d = def.afterPlayerCard(stacks)
      shiftStatus(s, 'player', 0, 'strength', -d.strength, events)
      shiftStatus(s, 'player', 0, 'dexterity', -d.dexterity, events)
      shiftStatus(s, 'player', 0, 'drained', d.strength, events)
    }
  }
}

/** 出牌结算完后，存活敌人身上带 onPlayerCard 的被动给自己加层（如雕像的"受创"、蛋壳的"时机"） */
export function crackEnemies(s: BattleState, events: GameEvent[], onlyUnlessHit = false) {
  s.enemies.forEach((enemy, enemyIndex) => {
    const struck = enemy.struck
    delete enemy.struck
    if (!isAlive(enemy)) return
    for (const def of STATUSES) {
      const stacks = enemy.statuses[def.id] ?? 0
      if (stacks <= 0 || !def.onPlayerCard) continue
      const r = def.onPlayerCard(stacks)
      if (r.unlessHit ? struck : onlyUnlessHit) continue
      addStatus(s, 'enemy', enemyIndex, r.status, r.stacks, events)
    }
  })
}

/** 透支：每笔透支在打出的那一回合结束时还不动，等到下个回合结束时才把这一笔还回去 */
export function restoreOverdraft(s: BattleState, events: GameEvent[]) {
  const due = s.overdraftDue
  if (!due?.length) return
  const keep: typeof due = []
  let strength = 0
  let dexterity = 0
  for (const entry of due) {
    // 打出的当回合还不还：要跨到下一回合结束
    if (s.turn - entry.turn < 1) {
      keep.push(entry)
      continue
    }
    strength += entry.strength
    dexterity += entry.dexterity
  }
  if (keep.length) s.overdraftDue = keep
  else delete s.overdraftDue
  for (const [record, stat, n] of [
    ['overdraft', 'strength', strength],
    ['overdraftDex', 'dexterity', dexterity],
  ] as const) {
    if (n <= 0) continue
    shiftStatus(s, 'player', 0, stat, n, events)
    const have = s.player.statuses[record] ?? 0
    if (have > 0) shiftStatus(s, 'player', 0, record, -Math.min(have, n), events)
  }
}

/** 玩家回合结束：把本回合被汲取的力量和敏捷加回去 */
export function restoreDrained(s: BattleState, events: GameEvent[]) {
  const n = s.player.statuses.drained ?? 0
  if (n <= 0) return
  shiftStatus(s, 'player', 0, 'strength', n, events)
  shiftStatus(s, 'player', 0, 'dexterity', n, events)
  shiftStatus(s, 'player', 0, 'drained', -n, events)
}
