import { expect, it } from 'vitest'
import { h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import Character from '../CharacterView.vue'
import { createHeroMotion, heroMask } from './heroMotion'

const doctor = () =>
  createHeroMotion(
    () => 'plagueDoctor',
    () => 1.5,
  )

it('医生使用独立图集和单帧遮罩，减少动态时保留像素模型', async () => {
  const props = { id: 'plagueDoctor', name: '瘟疫医生', icon: '鸟' }
  const idle = await renderToString(h(Character, props))
  expect(idle).toContain('data-action="idle"')
  expect(idle).toContain('doctor')
  const still = await renderToString(h(Character, { ...props, still: true }))
  expect(heroMask(props.id)).toContain('plagueDoctor/idle.png')
  expect(still).toContain('plagueDoctor/idle.png')
  expect(still).not.toContain('data-action')
})
it.each([
  ['venom', 'vial'],
  ['deadlyPoison+@flame#4', 'vial'],
  ['plagueMist', 'mist'],
  ['plagueApostle', 'mist'],
  ['bandage', 'treat'],
  ['suture', 'treat'],
  ['doctorsOath', 'ritual'],
])('%s 没有伤害拍也能完成演出', (id, action) => {
  const actor = doctor()
  actor.cast(id, 'cast')
  expect(actor.clip.value).toMatchObject({ action, from: 0, to: 9, hold: false })
  actor.finish(actor.clip.value!.key)
  expect(actor.clip.value).toBeUndefined()
  actor.cast(id, 'still')
  expect(actor.clip.value).toBeUndefined()
})
it.each([
  ['peck', 'peck'],
  ['carrionPeck', 'peck'],
  ['poisonStab', 'scalpel'],
  ['lancet', 'scalpel'],
  ['infection', 'vial'],
  ['bloodMist', 'mist'],
  ['poisonBurst', 'mist'],
])('%s 按起手与命中分段播放，架杖与受击可抢占', (id, action) => {
  const actor = doctor()
  actor.prepare(id, 'dash')
  expect(actor.clip.value).toMatchObject({ action, to: 3, hold: true })
  actor.hit(id, 'dash', 150)
  expect(actor.clip.value).toMatchObject({ action, from: 4, ms: 100 })
  actor.react('guard', 210)
  expect(actor.clip.value?.action).toBe('guard')
  actor.react('hurt', 175)
  expect(actor.clip.value?.action).toBe('hurt')
  actor.end('lost')
  expect(actor.clip.value).toMatchObject({ action: 'death', hold: true })
})
