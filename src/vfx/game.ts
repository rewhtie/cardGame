import { rawId } from '@/engine/enchant'
import { computed, reactive, ref, watch } from 'vue'
import base from '@/data/visuals.json'
import { cleanRule, type Group, type Rule } from './rules'

export function readOptions(raw: string | null) {
  let v
  try {
    v = JSON.parse(raw ?? '{}')
  } catch {
    v = {}
  }
  return {
    speed: [1, 1.5, 2].includes(v?.speed) ? Number(v.speed) : 1,
    quality: [0, 1, 2].includes(v?.quality) ? Number(v.quality) : 2,
  }
}
const key = 'cardFire:fxOptions'
export const ruleKey = 'cardFire:visuals'
function stored(name: string) {
  try {
    return typeof window === 'undefined' ? null : window.localStorage.getItem(name)
  } catch {
    return null
  }
}
export const options = reactive(readOptions(stored(key)))
watch(options, () => {
  try {
    localStorage.setItem(key, JSON.stringify(options))
  } catch {
    /* 本次游玩仍然生效 */
  }
})
const media =
  typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null
export const reduced = ref(!!media?.matches)
media?.addEventListener('change', (e) => (reduced.value = e.matches))
export const quality = computed(() => (reduced.value ? 0 : options.quality))
export const rules = reactive<Record<string, Rule>>({ ...base })
if (!import.meta.env.DEV) {
  try {
    Object.assign(rules, JSON.parse(stored(ruleKey) ?? '{}'))
  } catch {
    /* 忽略损坏的本机覆盖 */
  }
}
export const ruleFor = (group: Group, id: string) => cleanRule(group, rules[group + ':' + id])

export const auras: Record<string, string> = {
  stunned: 'status/stunned',
  frost: 'status/frozen',
  shock: 'lightning/electrified',
  burn: 'status/burning',
  poison: 'status/poisoned',
  parasite: 'nature/spore-burst',
  gash: 'status/bleeding',
  weak: 'status/slowed',
  vulnerable: 'status/cursed',
  thorns: 'nature/thorns',
  regen: 'nature/healing-bloom',
  strength: 'status/rage',
  swordIntent: 'arcane/rune-circle',
  rootGrow: 'nature/root-snare',
  guarded: 'holy/halo',
  bloodDrain: 'shadow/shadow-flames',
}
export function activeAuras(statuses: Record<string, number>, limit: number) {
  return [...new Set([...Object.keys(auras), ...Object.keys(statuses)])]
    .filter((id) => (statuses[id] ?? 0) > 0 && (auras[id] || ruleFor('status', id).aura))
    .slice(0, limit)
}
export const attacks: Record<string, string> = {
  strike: 'melee/sword-slash',
  spinStrike: 'melee/spin-slash',
  ironFist: 'melee/uppercut',
  sweepKick: 'impacts/ground-slam',
  hammerBlow: 'melee/hammer-smash',
  heavyBlow: 'melee/heavy-cleave',
  quakeStomp: 'nature/quake',
  skyfall: 'fire/meteor',
  execute: 'melee/scythe-reap',
  annihilate: 'shadow/black-hole',
  shieldRush: 'impacts/blunt-hit',
  throwSpear: 'projectiles/arrow',
  legendSpear: 'melee/spear-sweep',
  infernoSlash: 'fire/flame-pillar',
  frostSlash: 'ice/ice-shatter',
  thunderClap: 'lightning/lightning-strike',
  flameTongue: 'fire/fire-ring',
  cutWater: 'water/wave-crash',
  twinSlash: 'melee/double-slash',
  frenzySlash: 'melee/dagger-flurry',
  glint: 'melee/thrust',
  bladeRain: 'arcane/star-fall',
  swordQi: 'projectiles/energy-disc',
  chainLightning: 'lightning/chain-lightning',
  burnSky: 'fire/fire-tornado',
  frostWorld: 'ice/frost-nova',
  flash: 'moves/dash-strike',
  peck: 'melee/thrust',
  carrionPeck: 'melee/thrust',
  lancet: 'melee/thrust',
  scatterBlades: 'melee/dagger-flurry',
  bloodletting: 'status/bleeding',
  plagueTide: 'nature/poison-cloud',
  plagueApostle: 'nature/poison-cloud',
  venomUnity: 'nature/spore-burst',
  poisonBurst: 'nature/poison-cloud',
  bloodMist: 'status/bleeding',
  miasma: 'nature/poison-cloud',
  dissect: 'melee/claw-swipe',
  transfusion: 'shadow/life-steal',
  firstAid: 'holy/heal',
  plagueMist: 'nature/spore-burst',
  lifeOverload: 'shadow/dark-explosion',
  mentalOverload: 'arcane/time-stop',
  bladeMasterPower: 'arcane/magic-circle-cast',
}
export const styles: Record<string, string> = {
  warrior: 'melee/heavy-cleave',
  swordSaint: 'melee/sword-slash',
  plagueDoctor: 'nature/acid-splash',
  ancientTree: 'nature/vine-whip',
}
export const monsterAttacks: Record<string, string> = {
  ghost: 'shadow/grasping-hands',
  'bull-head': 'melee/hammer-smash',
  'horse-face': 'shadow/necro-skulls',
  'slime-boss': 'nature/quake',
  drainer: 'shadow/soul-drain',
  treant: 'nature/earth-spike',
  hive: 'nature/spore-burst',
  'golem-striker': 'impacts/ground-slam',
  summoner: 'arcane/arcane-missiles',
  statue: 'holy/smite',
  beetle: 'melee/thrust',
  goblin: 'melee/dagger-flurry',
}

const backdrops: Record<string, string> = {
  execute: 'transitions/slash-wipe',
  frostWorld: 'weather/blizzard',
  plagueMist: 'weather/fog',
  flash: 'weather/shooting-stars',
}
export const cardBackdrop = (id: string) => backdrops[rawId(id)]
