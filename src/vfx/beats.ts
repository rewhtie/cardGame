import type { GameEvent } from '@/engine/types'

type Source = Extract<GameEvent, { type: 'cardPlayed' | 'enemyActed' | 'potionUsed' }>
export interface Beat {
  source?: Source
  index: number
  total: number
  firstTarget?: number
}
/** 只在当前结算批次内分组；攻击者自己掉血、状态跳伤不计入攻击段数。 */
export function beats(events: GameEvent[]): Beat[] {
  let start: Beat | undefined
  const result: Beat[] = []
  for (const [i, e] of events.entries()) {
    const beat: Beat = { index: 0, total: 0 }
    result.push(beat)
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
