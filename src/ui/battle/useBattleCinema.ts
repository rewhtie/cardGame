import { ARRAY_MS } from './heroMotion'
import type { Beat } from '@/vfx/beats'
import { quality, options, reduced } from '@/vfx/game'
import type { usePixels } from './usePixels'
import { onBeforeUnmount, ref, watch } from 'vue'
import { clearFxHandler, fxBatch, fxTimes, setFxCards, setFxHandler } from '@/composables/useFx'
import { playSfx } from '@/composables/useSfx'
import { playLifeOverloadMusic, stopLifeOverloadMusic } from '@/composables/useMusic'
import { rawId } from '@/engine/enchant'
import { statusById } from '@/engine/statuses'
import type { CardDef, GameEvent } from '@/engine/types'
import type { useBattleFx } from './useBattleFx'

type Ev<T extends GameEvent['type']> = Extract<GameEvent, { type: T }>
type PlayCtx = { prev?: GameEvent; beat: Beat }

/**
 * 引擎事件 -> 演出。每种事件登记一个播放函数，动画演完才兑现，
 * 演出队列据此保证"动作 -> 动画 -> 数值"逐个结算。
 */
export function useBattleCinema(opts: {
  cards: () => Record<string, CardDef>
  pixels: ReturnType<typeof usePixels>
  fx: ReturnType<typeof useBattleFx>
}) {
  const {
    spriteOf,
    float,
    shieldUp,
    healRing,
    flyToPile,
    swordArray,
    throwPotion,
    slash,
    hitReact,
    glow,
    screenHit,
    later,
    GLOW,
    blockEl,
    energyEl,
    root,
    toStage,
    addedCards,
    nextFloaterId,
  } = opts.fx
  const { pixels } = opts
  const { burst } = pixels
  const mentalFx = ref<{ key: number; card: CardDef } | null>(null)
  const overloadFx = ref<{ key: number; card: CardDef } | null>(null)
  let overloadKey = 0
  const spearFx = ref<{ key: number; delay: number } | null>(null)
  let spearKey = 0
  watch(fxBatch, (b) => {
    const times = fxTimes(b.events)
    const i = b.events.findIndex((e) => e.type === 'cardPlayed' && e.cardId === 'legendSpear')
    if (i < 0) return
    spearFx.value = { key: ++spearKey, delay: times[i] ?? 0 }
  })
  const statusTone = (kind?: string) => (kind === 'buff' ? 'buff' : 'debuff')
  const cardLabel = (id: string) => {
    const card = opts.cards()[id]
    return `${card?.icon ?? '🃏'} ${card?.name ?? ''}`
  }

  /** 扣血的成因：由紧邻其前的触发事件决定，用来区分斩击特效与毒的绿光 */
  function damageCause(e: Ev<'damageDealt'>, prev?: GameEvent): 'attack' | 'poison' | 'trigger' {
    if (prev?.type === 'cardTriggered') return e.target === 'player' ? 'trigger' : 'attack'
    if (prev?.type !== 'statusTriggered') return 'attack'
    if (prev.target !== e.target || (prev.enemyIndex ?? 0) !== (e.enemyIndex ?? 0)) return 'attack'
    return prev.status === 'poison' ? 'poison' : 'trigger'
  }

  async function playDamage(e: Ev<'damageDealt'>, { prev, beat }: PlayCtx) {
    const cause = damageCause(e, prev)
    const el = spriteOf(e.target, e.enemyIndex)
    const duration = pixels.damage(e, beat)
    if (cause === 'poison') {
      if (e.amount > 0) float(el, `☠ -${e.amount}`, 'fx-poison')
      return void (await glow(el, GLOW.poison))
    }
    if (e.blocked > 0) float(el, `🛡 -${e.blocked}`, 'fx-blocked')
    if (e.amount <= 0) {
      if (e.blocked > 0) {
        await glow(el, GLOW.block, duration)
      }
      return
    }
    if (cause === 'attack' && beat.index && !quality.value && !reduced.value) slash(el)
    float(el, `-${e.amount}`, e.target === 'player' ? 'fx-hurt' : 'fx-damage')
    if (e.target === 'player') screenHit(e.amount >= 10)
    await hitReact(el, duration)
  }

  /** 每种事件的演出；没登记的事件不占队列时间。动画演完才兑现，队列据此保证"动作 -> 动画 -> 数值"逐个结算 */
  const players: {
    [T in GameEvent['type']]?: (e: Ev<T>, ctx: PlayCtx) => Promise<unknown> | void
  } = {
    battleEnded: (e) => {
      const duration = pixels.actor.end(e.result)
      if (!quality.value && !duration) return
      // 只等胜负动作的主拍，不等粒子。否则最后一击结算时舞台会立即卸载。
      burst(spriteOf('player'), e.result === 'won' ? 'holy/blessing' : 'shadow/curse', 2.8, 370)
      return new Promise<void>((resolve) => later(duration ?? 320 / options.speed, resolve))
    },
    enemyActed: (e, { beat }) => pixels.enemyAction(e, beat),
    cardPlayed: (e, { beat }) => {
      const id = rawId(e.cardId)
      const action = pixels.playCard(e.cardId, beat)
      if (['lifeOverload', 'sensoryOverload', 'mentalOverload'].includes(id))
        playLifeOverloadMusic()
      if (id === 'lifeOverload') {
        const card = opts.cards()[e.cardId]
        if (!card) return
        overloadFx.value = { key: ++overloadKey, card }
        return new Promise((resolve) => later(1500, () => resolve(undefined)))
      }
      if (id === 'mentalOverload') {
        const card = opts.cards()[e.cardId]
        if (!card) return
        mentalFx.value = { key: ++overloadKey, card }
        return new Promise((resolve) => later(1500, () => resolve(undefined)))
      }
      if (id !== 'bladeMasterPower') return action
      swordArray()
      return new Promise((resolve) => later(ARRAY_MS, () => resolve(undefined)))
    },
    potionUsed: async (e) => {
      await throwPotion(e.potionId, e.enemyIndex)
      burst(
        e.enemyIndex === undefined ? energyEl.value : spriteOf('enemy', e.enemyIndex),
        e.potionId === 'firePotion'
          ? 'explosions/small-explosion'
          : e.potionId === 'poisonPotion'
            ? 'nature/acid-splash'
            : 'water/splash',
        1.7,
      )
    },
    cardDiscarded: async (e, { prev }) => {
      // 虚无牌先消耗，消耗动画演完再弃剩下的手牌
      if (prev?.type === 'cardExhausted') await new Promise((r) => later(350, () => r(undefined)))
      flyToPile(e.cardId, 'discard')
      await new Promise((r) => later(70 / options.speed, () => r(undefined)))
    },
    cardExhausted: async (e) => {
      burst(
        root.value?.querySelector<HTMLElement>('[data-pile=exhaust]') ?? spriteOf('player'),
        'fire/spirit-flame',
        1.5,
      )
      flyToPile(e.cardId, 'exhaust')
      await new Promise((r) => later(110 / options.speed, () => r(undefined)))
    },
    damageDealt: playDamage,
    maxHpDrained: async (e) => {
      if (e.amount > 0) pixels.actor.react('hurt', 180)
      else if (e.blocked > 0) pixels.actor.react('guard', 210)
      const el = spriteOf('player')
      if (e.blocked > 0) float(el, `🛡 -${e.blocked}`, 'fx-blocked')
      if (e.amount > 0) {
        float(el, `-${e.amount} 上限`, 'fx-hurt')
        screenHit(e.amount >= 10)
        await hitReact(el)
      } else if (e.blocked > 0) {
        await glow(el, GLOW.block)
      }
    },
    blockGained: (e) => {
      // 玩家的防御只在徽章上演，不动整块左栏
      const isPlayer = e.target === 'player'
      if (isPlayer && e.amount > 0) pixels.actor.react('guard', 210)
      const el = isPlayer ? blockEl.value : spriteOf(e.target, e.enemyIndex)
      burst(spriteOf(e.target, e.enemyIndex), 'holy/divine-shield', 2.6)
      shieldUp(el, isPlayer ? 'fx-shield-sm' : undefined)
      float(el, `+${e.amount} 🛡`, 'fx-block')
      return glow(el, GLOW.block)
    },
    energyGained: (e) => {
      burst(energyEl.value, 'arcane/mana-burst', 1.4)
      float(energyEl.value, `+${e.amount} ⚡`, 'fx-energy')
      return glow(energyEl.value, GLOW.energy)
    },
    enemyExplosionPending: (e) => {
      const el = spriteOf('enemy', e.enemyIndex)
      float(el, `待爆炸 ${e.damage}`, 'fx-debuff')
      return glow(el, GLOW.enemyAct)
    },
    enemyExploded: (e) => {
      const el = spriteOf('enemy', e.enemyIndex)
      burst(el, 'explosions/big-explosion', 2.4)
      return glow(el, GLOW.enemyAct)
    },
    enemyRevived: (e) => {
      const el = spriteOf('enemy', e.enemyIndex)
      burst(el, 'holy/resurrection', 2.7, 800)
      healRing(el)
      float(el, `复活 +${e.amount} ❤`, 'fx-heal')
      return glow(el, GLOW.heal)
    },
    healed: (e, { prev }) => {
      burst(
        spriteOf(e.target, e.enemyIndex),
        prev?.type === 'damageDealt' && prev.target !== e.target
          ? 'shadow/life-steal'
          : 'holy/heal',
        2.5,
      )
      const el = spriteOf(e.target, e.enemyIndex)
      healRing(el)
      float(el, `+${e.amount} ❤`, 'fx-heal')
      return glow(el, GLOW.heal)
    },
    statusRemoved: pixels.status,
    statusTriggered: (e) => {
      pixels.status(e)
      const def = statusById[e.status]
      const el = spriteOf(e.target, e.enemyIndex)
      const tone = statusTone(def?.kind)
      if (def) float(el, `${def.icon} ${def.name}`, `fx-${tone}`)
      return glow(el, GLOW[tone])
    },
    cardTriggered: (e) => {
      const el = spriteOf('player')
      float(el, cardLabel(e.cardId), 'fx-debuff')
      return glow(el, GLOW.cardHurt)
    },
    cardAdded: async (e) => {
      const card = opts.cards()[e.cardId]
      if (!card || e.count <= 0) return
      const bad = card.rarity === 'curse' || card.rarity === 'status'
      if (e.to === 'hand') {
        void playSfx(bad ? 'battle.cardAdded.bad' : 'battle.cardAdded.normal')
        return
      }
      const pile = e.to ?? 'discard'
      const target = root.value?.querySelector<HTMLElement>(`[data-pile="${pile}"]`)
      if (!target) return
      const rect = target.getBoundingClientRect()
      const destination = toStage(rect.left + rect.width / 2, rect.top + rect.height / 2)
      const duration = 1400 + (e.count - 1) * 90
      const items = Array.from({ length: e.count }, (_, index) => ({
        id: nextFloaterId(),
        card,
        to: pile,
        destination,
        delay: index * 90,
        index,
        total: e.count,
      }))
      addedCards.value.push(...items)
      items.forEach((item) =>
        later(
          item.delay,
          () => void playSfx(bad ? 'battle.cardAdded.bad' : 'battle.cardAdded.normal'),
        ),
      )
      await new Promise((resolve) =>
        later(duration, () => {
          const ids = new Set(items.map((item) => item.id))
          addedCards.value = addedCards.value.filter((item) => !ids.has(item.id))
          resolve(undefined)
        }),
      )
    },
    // 只飘字，不占队列时间
    statusApplied: (e) => {
      pixels.status(e)
      const def = statusById[e.status]
      if (def)
        float(
          spriteOf(e.target, e.enemyIndex),
          `${def.icon} ${def.name} ${e.stacks > 0 ? '+' : ''}${e.stacks}`,
          `fx-${statusTone(def.kind)}`,
        )
    },
  }

  async function playEvent(e: GameEvent, prev: GameEvent | undefined, beat: Beat): Promise<void> {
    const play = players[e.type] as
      ((e: GameEvent, ctx: PlayCtx) => Promise<unknown> | void) | undefined
    await play?.(e, { prev, beat })
  }

  setFxHandler(playEvent)
  setFxCards(opts.cards())
  onBeforeUnmount(() => {
    clearFxHandler(playEvent)
    setFxCards(null)
    stopLifeOverloadMusic()
  })

  /** 读档 / 重开：全屏特效与术式演出立刻作废 */
  function resetCinema() {
    stopLifeOverloadMusic()
    pixels.reset()
    spearFx.value = null
    overloadFx.value = null
    mentalFx.value = null
  }

  return { mentalFx, overloadFx, spearFx, playEvent, resetCinema }
}
