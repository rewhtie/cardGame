import { h, shallowRef } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { usePixels } from '@/ui/battle/usePixels'
import { options } from './game'
import { expect, it, vi, afterEach } from 'vitest'
import { createBattle } from '@/engine/battle'
import { applyDamage, loseHp } from '@/engine/effects/damage'
import type { GameEvent } from '@/engine/types'
import { cards } from '@/data/cards'
import { enemyCatalog } from '@/data/enemies'
import { beats } from './beats'

function setup() {
  const { state } = createBattle({
    seed: 1,
    deck: ['strike'],
    cards,
    enemy: { id: 'dummy', name: '木桩', maxHp: 30, intents: [{ type: 'defend', block: 1 }] },
    playerHp: 37,
    playerMaxHp: 80,
  })
  const enemy = state.enemies[0]!
  enemy.hp = enemy.maxHpOverride = 25
  enemy.statuses = {}
  enemy.block = 0
  const events: GameEvent[] = []
  return { state, enemy, events }
}

it('超额按穿盾后伤害，扣血仍按剩余生命；整批只有赢得战斗的一击收尾', () => {
  const { state, enemy, events } = setup()
  state.enemies.push({ ...enemy, hp: 5, block: 10, statuses: {} })
  applyDamage(state, 'enemy', 25, events)
  applyDamage(state, 'enemy', 16, events, 1)
  expect(events[0]).toMatchObject({ amount: 25, kill: { oneShot: true, overkill: false } })
  expect(events[1]).toMatchObject({
    amount: 5,
    blocked: 10,
    kill: { oneShot: false, overkill: true },
  })
  expect(beats(events).some((b) => b.finisher)).toBe(false)
  expect(
    beats([...events, { type: 'battleEnded', result: 'won' }]).map((b) => !!b.finisher),
  ).toEqual([false, true, false])
})
it('延迟自爆不算击杀，直接失去生命按实际致死段判定', () => {
  const { state, enemy, events } = setup()
  loseHp(state, 'enemy', 0, 10, events)
  expect(events[0]).not.toHaveProperty('kill')
  loseHp(state, 'enemy', 0, 15, events)
  expect(events[1]).toMatchObject({ kill: { oneShot: false, overkill: false } })
  const other = setup()
  other.enemy.def = { ...enemy.def, delayedExplosion: true }
  applyDamage(other.state, 'enemy', 50, other.events)
  expect(other.events[0]).not.toHaveProperty('kill')
})
it('精准格挡只在盾值恰好等于来伤时出现，荆棘标记在反击段', () => {
  const { state, enemy, events } = setup()
  enemy.block = 10
  enemy.statuses.thorns = 3
  applyDamage(state, 'enemy', 4, events)
  expect(events[0]).not.toHaveProperty('exactBlock')
  applyDamage(state, 'enemy', 6, events, 0, { source: { side: 'player' } })
  expect(events[1]).toMatchObject({ exactBlock: true, amount: 0, blocked: 6 })
  expect(events.at(-1)).toMatchObject({ target: 'player', reflected: true, amount: 3 })
})

afterEach(() => vi.unstubAllGlobals())

async function scene(run: (p: ReturnType<typeof usePixels>) => void, boss = false) {
  const { state, enemy } = setup()
  if (boss) enemy.def = enemyCatalog.find((x) => x.role === 'boss')!.def
  const sprite = {
    offsetWidth: 128,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 128, height: 144 }),
    querySelector: () => null,
  } as unknown as HTMLElement
  vi.stubGlobal('localStorage', { getItem: () => null })
  const { useBattleFx } = await import('@/ui/battle/useBattleFx')
  const fx = useBattleFx({
    root: shallowRef(null),
    playerEl: shallowRef(null),
    blockEl: shallowRef(null),
    energyEl: shallowRef(null),
    vignette: shallowRef(null),
    cards: () => cards,
  })
  await renderToString(
    h({
      setup() {
        const p = usePixels(
          { ...fx, spriteOf: (side) => (side === 'enemy' ? sprite : null) },
          () => state,
          () => 'warrior',
          () => state.enemies,
        )
        run(p)
        return () => h('div')
      },
    }),
  )
}
const hit = { type: 'damageDealt', target: 'enemy', amount: 5, blocked: 0 } as const
const solo = {
  index: 1,
  total: 1,
  source: { type: 'cardPlayed', cardId: 'strike', handIndex: 0 },
} as const
const kill = { oneShot: false, overkill: false }
it('七档按实扣分界，999有独立日耀，连击末段仍有强化', () =>
  scene((p) => {
    const fx = (amount: number) => {
      p.reset()
      p.damage({ ...hit, amount }, solo)
      return p.bursts.value.at(-1)
    }
    expect([1, 9, 10, 24, 25, 49, 50, 99, 100, 299, 300, 998, 999].map((n) => fx(n)?.size)).toEqual(
      [1.8, 1.8, 2.2, 2.2, 2.6, 2.6, 3, 3, 3.3, 3.3, 3.6, 3.6, 4],
    )
    expect(fx(999)?.fx).toBe('holy/sunburst')
    p.damage(hit, { ...solo, index: 2, total: 2 })
    expect(p.bursts.value.at(-1)?.fx).toBe('impacts/crit-hit')
  }))
it('四档格挡只在30起双层，精准格挡、破盾、反伤互相区分', () =>
  scene((p) => {
    const shields = (n: number) => {
      p.reset()
      p.block({ type: 'blockGained', target: 'enemy', amount: n })
      return p.bursts.value.map((b) => b.size)
    }
    expect([0, 1, 9, 10, 29, 30, 99, 100].map(shields)).toEqual([
      [],
      [1.8],
      [1.8],
      [2.6],
      [2.6],
      [2.1, 2.9],
      [2.1, 2.9],
      [2.6, 3.5],
    ])
    p.damage({ ...hit, amount: 0, blocked: 5, exactBlock: true }, solo)
    expect(p.bursts.value.at(-1)?.fx).toBe('impacts/parry')
    p.damage({ ...hit, blocked: 3 }, solo)
    expect(p.bursts.value.at(-1)?.fx).toBe('ice/ice-shatter')
    p.damage({ ...hit, reflected: true }, { index: 0, total: 0 })
    expect(p.bursts.value.at(-1)?.fx).toBe('nature/thorns')
  }))
it('斩杀牌未击杀没有斩屏，超额有冲击，满血秒杀和胜利终击分别强化', () =>
  scene((p) => {
    const beat = { ...solo, source: { ...solo.source, cardId: 'execute+' } }
    p.playCard('execute+', beat)
    p.damage(hit, beat)
    expect(p.backdrop.value).toBeUndefined()
    p.damage({ ...hit, kill }, beat)
    expect(p.backdrop.value?.id).toBe('transitions/slash-wipe')
    p.reset()
    p.damage({ ...hit, kill: { ...kill, overkill: true } }, solo)
    expect(p.bursts.value.map((b) => b.fx)).toContain('impacts/ground-slam')
    expect(p.damage({ ...hit, kill: { ...kill, oneShot: true } }, solo).duration).toBeGreaterThan(
      175,
    )
    expect(p.damage({ ...hit, kill }, { ...solo, finisher: true }).duration).toBeGreaterThan(300)
  }))
it.each([
  ['frostSlash', 'ice/ice-shatter'],
  ['burnSky', 'spawn/dissolve-burn'],
  ['chainLightning', 'lightning/lightning-strike'],
  ['poisonBurst', 'nature/acid-splash'],
])('%s 只在致死时追加元素终结', (cardId, fx) =>
  scene((p) => {
    const beat = { ...solo, source: { ...solo.source, cardId } }
    p.damage({ ...hit, kill }, beat)
    expect(p.bursts.value.at(-1)?.fx).toBe(fx)
  }),
)
it('毒跳可以终结 Boss，关闭特效则不加停顿或粒子', () =>
  scene((p) => {
    const beat = { index: 0, total: 0, finisher: true }
    const prev = { type: 'statusTriggered', target: 'enemy', status: 'poison' } as const
    p.damage({ ...hit, kill }, beat, prev)
    expect(p.bursts.value.map((b) => b.fx)).toEqual(
      expect.arrayContaining(['nature/acid-splash', 'explosions/plasma-explosion']),
    )
    p.reset()
    const saved = options.quality
    try {
      options.quality = 0
      expect(p.damage({ ...hit, kill }, beat, prev)).toEqual({ duration: 175, hold: 0 })
      expect(p.bursts.value).toHaveLength(0)
    } finally {
      options.quality = saved
    }
  }, true))

it('破盾后实扣999仍有极限反馈，停顿仅算一次', () =>
  scene((p) => {
    const timing = p.damage(
      { ...hit, amount: 999, blocked: 1, kill: { oneShot: true, overkill: true } },
      solo,
    )
    expect(p.bursts.value.map((b) => b.fx)).toEqual(
      expect.arrayContaining(['ice/ice-shatter', 'holy/sunburst']),
    )
    expect(timing).toEqual({ duration: 300, hold: 125 })
  }))
it('胜利前的逃跑或复活不把前段击杀误判为终击', () => {
  const won = { type: 'battleEnded', result: 'won' } as const
  for (const event of [
    { type: 'enemyFled', enemyIndex: 1 },
    { type: 'enemyRevived', enemyIndex: 0, amount: 5 },
  ] as const) {
    expect(beats([{ ...hit, kill }, event, won])[0]?.finisher).toBeFalsy()
  }
})
