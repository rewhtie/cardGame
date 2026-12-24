import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { h, shallowRef } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createBattle } from '@/engine/battle'
import { cards } from '@/data/cards'
import { enemyCatalog } from '@/data/enemies'
import { characterById } from '@/data/characters'
import { statusById } from '@/engine/statuses'

beforeEach(() => {
  vi.stubGlobal('localStorage', { getItem: () => null })
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn() }))
})
afterEach(() => {
  vi.unstubAllGlobals()
})
const character = 'swordSaint'
const battle = () =>
  createBattle({
    seed: 1,
    deck: ['strike'],
    cards,
    enemy: enemyCatalog[0]!.def,
    playerHp: 37,
    playerMaxHp: 80,
  }).state

it('自用药瓶、药液和像素特效都落在职业身上，投掷药仍落在敌人身上', async () => {
  const { useBattleFx } = await import('./battle/useBattleFx')
  const { usePixels } = await import('./battle/usePixels')
  const { useBattleCinema } = await import('./battle/useBattleCinema')
  const { clearFxHandler, setFxCards } = await import('@/composables/useFx')
  const state = battle()
  const node = (left: number) =>
    ({
      offsetWidth: 128,
      getBoundingClientRect: () => ({ width: 128, height: 144, left, top: 100 }),
      querySelector: () => null,
    }) as unknown as HTMLElement
  const enemy = node(800)
  const root = {
    offsetWidth: 1280,
    getBoundingClientRect: () => ({ width: 1280, left: 0, top: 0 }),
    querySelector: (selector: string) => (selector.includes('data-enemy-index="0"') ? enemy : null),
  } as unknown as HTMLElement
  const fx = useBattleFx({
    cards: () => cards,
    root: shallowRef(root),
    playerEl: shallowRef(node(100)),
    blockEl: shallowRef(null),
    energyEl: shallowRef(node(300)),
    vignette: shallowRef(null),
  })
  vi.useFakeTimers()
  vi.stubGlobal('window', globalThis)
  try {
    await renderToString(
      h({
        async setup() {
          const pixels = usePixels(
            fx,
            () => state,
            () => character,
            () => [],
          )
          const { playEvent } = useBattleCinema({ fx, pixels, cards: () => cards })
          try {
            for (const [potionId, enemyIndex, x] of [
              ['healPotion', undefined, 164],
              ['firePotion', 0, 864],
            ] as const) {
              const done = playEvent({ type: 'potionUsed', potionId, enemyIndex }, undefined, {
                index: 0,
                total: 0,
              })
              const flask = fx.floaters.value.at(-1)!
              expect(flask).toMatchObject({ kind: 'flask', x: 164, dx: x - 164 })
              await vi.advanceTimersByTimeAsync(560)
              await done
              expect(fx.floaters.value.at(-1)).toMatchObject({ kind: 'splash', x, y: 172 })
              expect(pixels.bursts.value.at(-1)).toMatchObject({ x, y: 172 })
            }
          } finally {
            clearFxHandler(playEvent)
            setFxCards(null)
          }
          return () => h('div')
        },
      }),
    )
  } finally {
    vi.useRealTimers()
  }
})

it('顶栏展示当前职业而不是固定头盔，并标明生命和金币', async () => {
  const { default: Hud } = await import('./RunHud.vue')
  const html = await renderToString(
    h(Hud, { character, hp: 37, maxHp: 80, gold: 61, potions: [], relics: [] }),
  )
  expect(html).toContain('swordSaint.webp')
  expect(html).toContain('生命 37/80')
  expect(html).toContain('金币 61')
})
it('战斗显示实际能量、生命和三个牌堆数量', async () => {
  const { default: Battle } = await import('./BattleView.vue')
  const state = battle()
  state.player.energy = 7
  const html = await renderToString(h(Battle, { state, character, readonly: true }))
  expect(html).toContain(`能量 7/${state.player.maxEnergy}`)
  expect(html).toContain(`${characterById(character).name} 生命 37/80`)
  for (const [label, count] of [
    ['抽牌堆', state.drawPile.length],
    ['弃牌堆', state.discardPile.length],
    ['消耗牌堆', state.exhaustPile.length],
  ])
    expect(html).toContain(`aria-label="${label} ${count}"`)
})
it('敌人铭牌按变身后的上限显示，保留格挡、状态和多段攻击', async () => {
  const { default: Enemy } = await import('./EnemyView.vue')
  const enemy = {
    ...battle().enemies[0]!,
    hp: 26,
    maxHpOverride: 56,
    block: 123,
    statuses: { vulnerable: 2 },
  }
  const html = await renderToString(
    h(Enemy, { enemy, playerStatuses: {}, intent: { type: 'attack', damage: 13, hits: 3 } }),
  )
  expect(html).toContain(`${enemy.def.name} 生命 26/56`)
  expect(html).toContain('格挡 123')
  expect(html).toContain(`${statusById.vulnerable!.name} 2 层`)
  expect(html).toMatch(/13\s*(?:<!--.*?-->)*×3/)
})
it.each([true, false])('胜负结算展示职业、楼层、牌组和遗物数量，通关=%s', async (victory) => {
  const { default: End } = await import('./EndView.vue')
  const html = await renderToString(
    h(End, {
      victory,
      character,
      deckCount: 19,
      relicCount: 6,
      seed: 'HudTest',
      progress: { stage: 2, floor: 9 },
    }),
  )
  for (const text of [
    victory ? '通关！' : '游戏结束',
    characterById(character).name,
    '第 9 层',
    '19 张牌',
    '6 件遗物',
    'HudTest',
    '同种子重来',
    '返回主菜单',
  ])
    expect(html).toContain(text)
})

it('医生施毒不等待伤害，毒跳不再次抛瓶，招架火花落在横杖上', async () => {
  const { useBattleFx } = await import('./battle/useBattleFx')
  const { usePixels } = await import('./battle/usePixels')
  const state = battle()
  const playerEl = shallowRef<HTMLElement | null>(null)
  const fx = useBattleFx({
    cards: () => cards,
    root: shallowRef(null),
    playerEl,
    blockEl: shallowRef(null),
    energyEl: shallowRef(null),
    vignette: shallowRef(null),
  })
  await renderToString(
    h({
      setup() {
        const pixels = usePixels(
          fx,
          () => state,
          () => 'plagueDoctor',
          () => [],
        )
        const noHit = { index: 0, total: 0 }
        pixels.playCard('deadlyPoison', noHit)
        const cast = pixels.actor.clip.value!
        expect(cast).toMatchObject({ action: 'vial', hold: false })
        pixels.actor.finish(cast.key)
        pixels.damage({ type: 'damageDealt', target: 'enemy', amount: 6, blocked: 0 }, noHit)
        expect(pixels.actor.clip.value).toBeUndefined()
        playerEl.value = {
          offsetWidth: 128,
          getBoundingClientRect: () => ({ width: 128, height: 144, left: 0, top: 0 }),
        } as HTMLElement
        pixels.damage({ type: 'damageDealt', target: 'player', amount: 0, blocked: 4 }, noHit)
        expect(pixels.bursts.value.at(-1)).toMatchObject({
          fx: 'impacts/shield-block',
          x: 96,
          y: 68,
        })
        return () => h('div')
      },
    }),
  )
})

it('战士按实际伤害事件切换武器，全挡火花落在举起的狮盾而非胸口', async () => {
  const { useBattleFx } = await import('./battle/useBattleFx')
  const { usePixels } = await import('./battle/usePixels')
  const state = battle()
  const playerEl = shallowRef<HTMLElement | null>(null)
  const fx = useBattleFx({
    cards: () => cards,
    root: shallowRef(null),
    playerEl,
    blockEl: shallowRef(null),
    energyEl: shallowRef(null),
    vignette: shallowRef(null),
  })
  await renderToString(
    h({
      setup() {
        const pixels = usePixels(
          fx,
          () => state,
          () => 'warrior',
          () => [],
        )
        const source = { type: 'cardPlayed' as const, cardId: 'execute', handIndex: 0 }
        const beat = { source, index: 0, total: 1 }
        pixels.playCard('strike', { index: 0, total: 0 })
        expect(pixels.actor.clip.value).toBeUndefined()
        pixels.playCard('execute', beat)
        expect(pixels.actor.clip.value).toMatchObject({ action: 'execute', to: 3 })
        expect(pixels.playerActor.value).toContain('heavy-greatsword.png')
        pixels.damage(
          { type: 'damageDealt', target: 'enemy', amount: 25, blocked: 0 },
          { ...beat, index: 1 },
        )
        expect(pixels.actor.clip.value).toMatchObject({ action: 'execute', from: 4 })
        playerEl.value = {
          offsetWidth: 128,
          getBoundingClientRect: () => ({ width: 128, height: 144, left: 0, top: 0 }),
        } as HTMLElement
        pixels.damage(
          { type: 'damageDealt', target: 'player', amount: 0, blocked: 5 },
          { index: 0, total: 0 },
        )
        expect(pixels.actor.clip.value?.action).toBe('guard')
        expect(pixels.bursts.value.at(-1)).toMatchObject({
          fx: 'impacts/shield-block',
          x: 86,
          y: 72,
        })
        pixels.damage(
          { type: 'damageDealt', target: 'player', amount: 3, blocked: 0 },
          { index: 0, total: 0 },
        )
        expect(pixels.actor.clip.value?.action).toBe('hurt')
        expect(pixels.bursts.value.at(-1)?.x).toBe(64)
        return () => h('div')
      },
    }),
  )
})
