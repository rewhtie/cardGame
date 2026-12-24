import { catalog } from './catalog'
import { validSettings, type Settings } from './library'
export const slots = {
  card: { attack: '出招', hit: '命中' },
  enemy: { attack: '攻击', boost: '强化', spawn: '登场', death: '死亡' },
  status: { gain: '获得', aura: '持续', trigger: '触发', remove: '消失' },
}
export const motions = { dash: '突进', heavy: '重击', cast: '施法', shot: '投射', still: '原地' }
export type Group = keyof typeof slots
export type Motion = keyof typeof motions
export function motionDuration(motion: Motion) {
  return motion === 'heavy' ? 204 : motion === 'shot' ? 192 : 134
}
export interface Cue {
  id: string
  settings: Settings
}
export type Visual = Cue | string
export type Rule = Partial<
  Record<
    'attack' | 'hit' | 'boost' | 'spawn' | 'death' | 'gain' | 'aura' | 'trigger' | 'remove',
    Cue
  >
> & { motion?: Motion }
const ids = new Set(catalog.map((x) => x.id))
export function cleanRule(group: Group, input: unknown): Rule {
  const rule: Rule = {}
  if (!input || typeof input !== 'object') return rule
  const data = input as Rule
  if (group === 'card' && data.motion && Object.hasOwn(motions, data.motion))
    rule.motion = data.motion
  for (const key of Object.keys(slots[group]) as (keyof Omit<Rule, 'motion'>)[]) {
    const cue = data[key]
    if (cue && ids.has(cue.id) && validSettings(cue.settings)) {
      const { speed, scale, hue, flip } = cue.settings
      rule[key] = { id: cue.id, settings: { speed, scale, hue, flip } }
    }
  }
  return rule
}
