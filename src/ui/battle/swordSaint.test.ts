import { expect, it } from 'vitest'
import { h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import Character from '../CharacterView.vue'
import { createHeroMotion } from './heroMotion'

it('剑圣战斗使用逐帧图，减少动态时保留白袍像素像', async () => {
  const props = { id: 'swordSaint', name: '剑圣', icon: '剑' }
  expect(await renderToString(h(Character, props))).toContain('data-action="idle"')
  expect(await renderToString(h(Character, { ...props, still: true }))).toContain(
    'swordSaint/idle.png',
  )
})
it('连斩按实际段数上下交替，连刺保持突刺，剑气和一闪独立起手', () => {
  const actor = createHeroMotion(
    () => 'swordSaint',
    () => 1,
  )
  actor.prepare('swordQi', 'shot')
  expect(actor.clip.value).toMatchObject({ action: 'wave', ms: 192, to: 3 })
  actor.prepare('flash+@flame#4', 'heavy')
  expect(actor.clip.value?.action).toBe('flash')
  for (const index of [1, 2, 3]) {
    actor.hit('frenzySlash', 'dash', 100, index)
    expect(actor.clip.value?.action).toBe(index % 2 ? 'attack' : 'rise')
    actor.hit('chainLightning', 'dash', 100, index)
    expect(actor.clip.value?.action).toBe('thrust')
  }
  actor.reset()
  actor.prepare('flash', 'still')
  expect(actor.clip.value).toBeUndefined()
  actor.cast('bladeMasterPower', 'cast')
  expect(actor.clip.value).toMatchObject({ action: 'array', ms: 650, hold: false })
})

it('剑阵起势与原有固定时长的落剑演出同步，普通攻击仍随战斗倍速', () => {
  const actor = createHeroMotion(
    () => 'swordSaint',
    () => 2,
  )
  actor.cast('bladeMasterPower', 'cast')
  expect(actor.clip.value?.ms).toBe(650)
  actor.prepare('swordStrike0', 'dash')
  expect(actor.clip.value?.ms).toBe(67)
})
