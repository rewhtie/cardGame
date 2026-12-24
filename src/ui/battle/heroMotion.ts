import { shallowRef } from 'vue'
import { rawId } from '@/engine/enchant'
import { motionDuration, type Motion } from '@/vfx/rules'
import doctor from '@/assets/characters/plagueDoctor/idle.png'
import saint from '@/assets/characters/swordSaint/idle.png'
import guard from '@/assets/characters/warrior/heavy-guard.png'
import greatsword from '@/assets/characters/warrior/heavy-greatsword.png'

// actions.png：每行 10 帧，攻击的第 5 帧是命中点。
export const warriorTracks = {
  idle: 0,
  attack: 1,
  guard: 2,
  bash: 3,
  heavy: 4,
  execute: 5,
  hurt: 6,
  death: 7,
  victory: 8,
}
export const tracks = {
  ...warriorTracks,
  thrust: 3,
  rise: 4,
  flash: 5,
  wave: 9,
  array: 10,
  scalpel: 1,
  peck: 3,
  vial: 4,
  mist: 5,
  treat: 9,
  ritual: 10,
}
type Action = keyof typeof tracks
export function hasFrames(id: string) {
  return id === 'warrior' || id === 'swordSaint' || id === 'plagueDoctor'
}
export const ARRAY_MS = 650
export interface HeroClip {
  action: Action
  key: number
  from: number
  to: number
  ms: number
  hold: boolean
}
export function heroMask(id: string, action?: Action) {
  if (id === 'plagueDoctor') return doctor
  if (id === 'swordSaint') return saint
  if (id !== 'warrior') return undefined
  return action === 'heavy' || action === 'execute' ? greatsword : guard
}
export function warriorAttack(card: string, motion: Motion) {
  if (motion !== 'dash' && motion !== 'heavy') return
  const id = rawId(card)
  if (id === 'legendSpear') return
  if (id === 'execute') return 'execute'
  if (id === 'bulwarkStrike' || id === 'shieldRush') return 'bash'
  return motion === 'heavy' ? 'heavy' : 'attack'
}

function saintAttack(card: string, motion: Motion, index: number): Action | undefined {
  const id = rawId(card)
  if (motion === 'shot') return id === 'swordQi' ? 'wave' : undefined
  if (motion !== 'dash' && motion !== 'heavy') return
  if (id === 'flash' || id === 'glint') return 'flash'
  if (id === 'swordQi') return 'wave'
  if (id === 'chainLightning') return 'thrust'
  if (['twinSlash', 'frenzySlash', 'bladeRain', 'swordBurial'].includes(id))
    return index % 2 ? 'attack' : 'rise'
  return motion === 'heavy' ? 'rise' : 'attack'
}

// 施毒牌可能只有状态事件，也可能有直接伤害，两种路径共用同一套动作。
export function doctorAction(card: string) {
  const id = rawId(card)
  if (['peck', 'carrionPeck'].includes(id)) return 'peck'
  if (['venom', 'deadlyPoison', 'plagueHerald', 'infection', 'witheringTouch'].includes(id))
    return 'vial'
  if (
    [
      'bloodMist',
      'miasma',
      'plagueMist',
      'plagueApostle',
      'plagueTide',
      'toxicBlood',
      'poisonBurst',
      'outbreak',
      'venomUnity',
    ].includes(id)
  )
    return 'mist'
  if (
    [
      'suture',
      'bandage',
      'firstAid',
      'transfusion',
      'rotToLife',
      'recover',
      'herbPouch',
      'undyingCrow',
      'debride',
      'purge',
      'bigPurge',
      'adrenaline',
    ].includes(id)
  )
    return 'treat'
  if (
    [
      'lancet',
      'scatterBlades',
      'poisonStab',
      'bloodletting',
      'lesion',
      'woundStrike',
      'carnage',
      'dissect',
      'gouge',
      'acupuncture',
    ].includes(id)
  )
    return 'scalpel'
  return 'ritual'
}
export function createHeroMotion(hero: () => string, speed: () => number) {
  function attack(card: string, motion: Motion, index = 1) {
    if (hero() === 'plagueDoctor') return motion === 'still' ? undefined : doctorAction(card)
    return hero() === 'swordSaint' ? saintAttack(card, motion, index) : warriorAttack(card, motion)
  }
  const clip = shallowRef<HeroClip>()
  let key = 0
  function play(action: Action, ms: number, from = 0, to = 9, hold = false) {
    if (!hasFrames(hero())) return
    clip.value = { action, key: ++key, from, to, hold, ms: action === 'array' ? ms : ms / speed() }
    return clip.value.ms
  }
  function reset() {
    clip.value = undefined
  }
  return {
    clip,
    reset,
    cast(card: string, motion: Motion) {
      if (hero() === 'plagueDoctor' && motion !== 'still') {
        const action = doctorAction(card)
        play(action, action === 'ritual' || action === 'mist' ? 360 : 300)
      }
      if (hero() === 'swordSaint' && motion === 'cast' && rawId(card) === 'bladeMasterPower')
        play('array', ARRAY_MS)
    },
    prepare(card: string, motion: Motion) {
      const action = attack(card, motion)
      if (action) play(action, motionDuration(motion), 0, 3, true)
    },
    hit(card: string, motion: Motion, ms: number, index = 1) {
      const action = attack(card, motion, index)
      if (action) play(action, ms, 4)
    },
    react(action: 'guard' | 'hurt', ms: number) {
      play(action, ms)
    },
    end(result: 'won' | 'lost') {
      return result === 'won' ? play('victory', 520, 0, 9, true) : play('death', 680, 0, 9, true)
    },
    finish(completed: number) {
      if (clip.value?.key === completed && !clip.value.hold) reset()
    },
  }
}
