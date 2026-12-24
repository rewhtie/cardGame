import { rawId } from '@/engine/enchant'
import type { GameEvent } from '@/engine/types'
import type { Beat } from './beats'

// 停顿取最大值，不让秒杀、超额、Boss 和终局逐项累加。
const levels = [
  { min: 999, fx: 'holy/sunburst', size: 4, shake: 13, hold: 125 },
  { min: 300, fx: 'explosions/plasma-explosion', size: 3.6, shake: 11, hold: 95 },
  { min: 100, fx: 'impacts/ground-slam', size: 3.3, shake: 9, hold: 65 },
  { min: 50, fx: 'impacts/crit-hit', size: 3, shake: 6, hold: 0 },
  { min: 25, fx: 'impacts/crit-hit', size: 2.6, shake: 0, hold: 0 },
  { min: 10, fx: 'impacts/blunt-hit', size: 2.2, shake: 0, hold: 0 },
  { min: 0, fx: 'impacts/hit-spark', size: 1.8, shake: 0, hold: 0 },
]
export function damageLevel(amount: number, final: boolean) {
  const strength = Math.max(amount, final ? 25 : 0)
  return levels.find((level) => strength >= level.min)!
}

const elements: Record<string, string> = {
  burn: 'spawn/dissolve-burn',
  poison: 'nature/acid-splash',
  frost: 'ice/ice-shatter',
  shock: 'lightning/lightning-strike',
}
// 以实际伤害来源为准，不能仅因目标挂着中毒就判为毒杀。
export function elementalFinish(beat: Beat, prev: GameEvent | undefined, index: number) {
  if (
    prev?.type === 'statusTriggered' &&
    prev.target === 'enemy' &&
    (prev.enemyIndex ?? 0) === index &&
    elements[prev.status]
  )
    return elements[prev.status]
  const source = beat.source
  if (source?.type === 'potionUsed')
    return source.potionId === 'firePotion' ? elements.burn : undefined
  if (source?.type !== 'cardPlayed') return
  const id = rawId(source.cardId)
  if (['infernoSlash', 'flameTongue', 'burnSky', 'skyfall'].includes(id)) return elements.burn
  if (['frostSlash', 'frostWorld'].includes(id)) return elements.frost
  if (['thunderClap', 'chainLightning'].includes(id)) return elements.shock
  if (
    [
      'plagueTide',
      'plagueApostle',
      'venomUnity',
      'poisonBurst',
      'miasma',
      'plagueMist',
      'infection',
      'outbreak',
      'toxicBlood',
      'witheringTouch',
    ].includes(id)
  )
    return elements.poison
}
