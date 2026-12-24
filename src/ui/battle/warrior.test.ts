import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { warriorAttack, warriorTracks, createHeroMotion } from './heroMotion'

describe('战士双武器演出', () => {
  it('原卡、锻造附魔实例和多段攻击使用匹配的武器，尊重演出编辑器', () => {
    expect(warriorAttack('strike', 'dash')).toBe('attack')
    expect(warriorAttack('bulwarkStrike+@flame#4', 'dash')).toBe('bash')
    expect(warriorAttack('shieldRush', 'dash')).toBe('bash')
    expect(warriorAttack('heavyBlow+', 'heavy')).toBe('heavy')
    expect(warriorAttack('execute+@flame#1', 'heavy')).toBe('execute')
    expect(warriorAttack('throwSpear', 'shot')).toBeUndefined()
    expect(warriorAttack('strike', 'cast')).toBeUndefined()
    expect(warriorAttack('execute', 'still')).toBeUndefined()
  })
  it('重击在伤害前停在蓄力帧，命中时才下劈，连击重新触发，速度只缩放一次', () => {
    const actor = createHeroMotion(
      () => 'warrior',
      () => 2,
    )
    actor.prepare('heavyBlow', 'heavy')
    expect(actor.clip.value).toMatchObject({ action: 'heavy', to: 3, ms: 102, hold: true })
    actor.hit('heavyBlow', 'heavy', 100)
    const first = actor.clip.value!
    expect(first).toMatchObject({ action: 'heavy', from: 4, ms: 50 })
    actor.hit('heavyBlow', 'heavy', 208)
    expect(actor.clip.value!.key).not.toBe(first.key)
    actor.finish(first.key)
    expect(actor.clip.value?.ms).toBe(104)
    actor.finish(actor.clip.value!.key)
    expect(actor.clip.value).toBeUndefined()
  })
  it('格挡、受击可打断动作，终局保持最后一帧直到重置，停用后不再触发', () => {
    let enabled = true
    const actor = createHeroMotion(
      () => (enabled ? 'warrior' : ''),
      () => 1,
    )
    actor.react('guard', 210)
    expect(actor.clip.value?.action).toBe('guard')
    actor.react('hurt', 175)
    expect(actor.clip.value?.action).toBe('hurt')
    for (const result of ['lost', 'won'] as const) {
      const duration = actor.end(result)
      const last = actor.clip.value!
      expect(last.action).toBe(result === 'lost' ? 'death' : 'victory')
      expect(last.ms).toBe(duration)
      actor.finish(last.key)
      expect(actor.clip.value).toBe(last)
      actor.reset()
      expect(actor.clip.value).toBeUndefined()
    }
    enabled = false
    actor.prepare('strike', 'dash')
    actor.hit('strike', 'dash', 175)
    actor.react('hurt', 175)
    expect(actor.end('won')).toBeUndefined()
    expect(actor.clip.value).toBeUndefined()
  })
  it('图集尺寸与九行动作一致', () => {
    const png = readFileSync(
      new URL('../../assets/characters/warrior/actions.png', import.meta.url),
    )
    expect(Object.keys(warriorTracks)).toHaveLength(9)
    expect(png.readUInt32BE(16)).toBe(200 * 10)
    expect(png.readUInt32BE(20)).toBe(176 * 9)
  })
  it('战士使用新版模型，减少动态效果时不播放待机循环；其他职业不换图', async () => {
    const { default: Character } = await import('../CharacterView.vue')
    const props = { id: 'warrior', name: '战士', icon: '⚔' }
    expect(await renderToString(h(Character, props))).toContain('data-action="idle"')
    const still = await renderToString(h(Character, { ...props, still: true }))
    expect(still).toContain('heavy-guard.png')
    expect(still).not.toContain('data-action="idle"')
    expect(await renderToString(h(Character, { ...props, id: 'ancientTree' }))).toContain(
      'ancientTree.webp',
    )
  })
})
