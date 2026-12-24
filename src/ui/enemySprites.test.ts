import { describe, expect, it } from 'vitest'
import { enemySprite, enemySpriteFlipped, FLIPPED_IDS } from './enemySprites'

describe('敌人立绘朝向：一律面向左侧的玩家', () => {
  it('原画已经朝左 / 对称的不镜像', () => {
    for (const id of ['goblin', 'beetle', 'slime', 'horse-face', 'hive', 'holy-pillar'])
      expect(enemySpriteFlipped(id), id).toBe(false)
  })

  it('原画朝右的镜像过来', () => {
    for (const id of ['ghost', 'elite-etch', 'drainer', 'statue', 'golem-guard'])
      expect(enemySpriteFlipped(id), id).toBe(true)
  })

  it.each(['glyph-wrong', 'slime-boss', 'summoner'])('%s 应镜像朝向左侧玩家', (id) => {
    expect(enemySpriteFlipped(id)).toBe(true)
  })

  it('同一形象的不同体型共用立绘，也就共用朝向', () => {
    expect(enemySpriteFlipped('ghost-wisp')).toBe(true)
    expect(enemySpriteFlipped('medium-spike-slime')).toBe(false)
  })

  it('换阶段后按新立绘判断', () => {
    expect(enemySpriteFlipped('eggshell')).toBe(false)
    expect(enemySpriteFlipped('eggshell', true)).toBe(true)
  })

  it('镜像名单里的每个 id 都真有立绘（防笔误写出空图）', () => {
    expect(FLIPPED_IDS.length).toBeGreaterThan(0)
    for (const id of FLIPPED_IDS) expect(enemySprite(id), id).toBeTruthy()
  })
})
