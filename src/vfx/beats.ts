import type { GameEvent } from '@/engine/types'

type Source = Extract<GameEvent, { type: 'cardPlayed' | 'enemyActed' | 'potionUsed' }>
export interface Beat {
  source?: Source
  index: number
  total: number
  firstTarget?: number
  finisher?: boolean
}
/** 只在当前结算批次内分组；攻击者自己掉血、状态跳伤不计入攻击段数。 */
export function beats(events: GameEvent[]): Beat[] {
  let start: Beat | undefined
  let lethal: Beat | undefined
  const result: Beat[] = []
  for (const [i, e] of events.entries()) {
    const beat: Beat = { index: 0, total: 0 }
    result.push(beat)
    // 群攻只让真正结束战斗的那一段放慢；逃跑、复活、自爆不能沿用之前的击杀。
    if (e.type === 'damageDealt' && e.target === 'enemy' && e.amount > 0)
      lethal = e.kill ? beat : undefined
    if (
      e.type === 'enemyRevived' ||
      e.type === 'enemyFled' ||
      e.type === 'enemyExploded' ||
      e.type === 'enemySplit' ||
      e.type === 'enemySpawned'
    )
      lethal = undefined
    if (e.type === 'battleEnded' && e.result === 'won' && lethal) lethal.finisher = true
    if (e.type === 'cardPlayed' || e.type === 'enemyActed' || e.type === 'potionUsed') {
      start = beat
      start.source = e
    } else if (e.type === 'turnStarted' || e.type === 'battleEnded' || e.type === 'handDiscarded')
      start = undefined
    else if (start && e.type === 'damageDealt') {
      const prev = events[i - 1]
      if (
        prev?.type === 'cardTriggered' ||
        (prev?.type === 'statusTriggered' &&
          prev.target === e.target &&
          (prev.enemyIndex ?? 0) === (e.enemyIndex ?? 0))
      )
        continue
      if ((start.source?.type === 'enemyActed') !== (e.target === 'player')) continue
      beat.source = start.source
      beat.index = ++start.total
      start.firstTarget ??= e.enemyIndex ?? 0
    }
  }
  let total = 0
  for (const beat of result) {
    if (beat.source && !beat.index) total = beat.total
    else if (beat.index) beat.total = total
  }
  return result
}
