import { onBeforeUnmount, ref, watch } from 'vue'
import { clearFxHandler, fxBatch, fxTimes, setFxCards, setFxHandler } from '@/composables/useFx'
import { playSfx } from '@/composables/useSfx'
import { playLifeOverloadMusic, stopLifeOverloadMusic } from '@/composables/useMusic'
import { rawId } from '@/engine/enchant'
import { statusById } from '@/engine/statuses'
import type { CardDef, GameEvent } from '@/engine/types'
import type { useBattleFx } from './useBattleFx'

type Ev<T extends GameEvent['type']> = Extract<GameEvent, { type: T }>
type PlayCtx = { prev?: GameEvent }

/**
 * 引擎事件 -> 演出。每种事件登记一个播放函数，动画演完才兑现，
 * 演出队列据此保证"动作 -> 动画 -> 数值"逐个结算。
 */
export function useBattleCinema(opts: {
  cards: () => Record<string, CardDef>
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
    roar,
    slash,
    hitReact,
    glow,
    lunge,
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

  async function playDamage(e: Ev<'damageDealt'>, { prev }: PlayCtx) {
    const cause = damageCause(e, prev)
    const el = spriteOf(e.target, e.enemyIndex)
    if (cause === 'poison') {
      if (e.amount > 0) float(el, `☠ -${e.amount}`, 'fx-poison')
      return void (await glow(el, GLOW.poison))
    }
    if (e.blocked > 0) float(el, `🛡 -${e.blocked}`, 'fx-blocked')
    if (e.amount <= 0) {
      if (e.blocked > 0) {
        await glow(el, GLOW.block)
      }
      return
    }
    if (cause === 'attack') slash(el)
    float(el, `-${e.amount}`, e.target === 'player' ? 'fx-hurt' : 'fx-damage')
    if (e.target === 'player') screenHit(e.amount >= 10)
    await hitReact(el)
  }

  /** 每种事件的演出；没登记的事件不占队列时间。动画演完才兑现，队列据此保证"动作 -> 动画 -> 数值"逐个结算 */
  const players: {
    [T in GameEvent['type']]?: (e: Ev<T>, ctx: PlayCtx) => Promise<unknown> | void
  } = {
    enemyActed: (e) => {
      const el = spriteOf('enemy', e.enemyIndex)
      if (e.intent.type === 'idle') return roar(el)
      return e.intent.type === 'attack' ? lunge(el) : glow(el, GLOW.enemyAct)
    },
    cardPlayed: (e) => {
      const id = rawId(e.cardId)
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
      if (id !== 'bladeMasterPower') return
      swordArray()
      return new Promise((resolve) => later(650, () => resolve(undefined)))
    },
    potionUsed: (e) => throwPotion(e.potionId, e.enemyIndex),
    cardDiscarded: async (e, { prev }) => {
      // 虚无牌先消耗，消耗动画演完再弃剩下的手牌
      if (prev?.type === 'cardExhausted') await new Promise((r) => later(350, () => r(undefined)))
      flyToPile(e.cardId, 'discard')
      await new Promise((r) => later(70, () => r(undefined)))
    },
    cardExhausted: async (e) => {
      flyToPile(e.cardId, 'exhaust')
      await new Promise((r) => later(110, () => r(undefined)))
    },
    damageDealt: playDamage,
    maxHpDrained: async (e) => {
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
      const el = isPlayer ? blockEl.value : spriteOf(e.target, e.enemyIndex)
      shieldUp(el, isPlayer ? 'fx-shield-sm' : undefined)
      float(el, `+${e.amount} 🛡`, 'fx-block')
      return glow(el, GLOW.block)
    },
    energyGained: (e) => {
      float(energyEl.value, `+${e.amount} ⚡`, 'fx-energy')
      return glow(energyEl.value, GLOW.energy)
    },
    enemyExplosionPending: (e) => {
      const el = spriteOf('enemy', e.enemyIndex)
      float(el, `待爆炸 ${e.damage}`, 'fx-debuff')
      return glow(el, GLOW.enemyAct)
    },
    enemyExploded: (e) => glow(spriteOf('enemy', e.enemyIndex), GLOW.enemyAct),
    enemyRevived: (e) => {
      const el = spriteOf('enemy', e.enemyIndex)
      healRing(el)
      float(el, `复活 +${e.amount} ❤`, 'fx-heal')
      return glow(el, GLOW.heal)
    },
    healed: (e) => {
      const el = spriteOf(e.target, e.enemyIndex)
      healRing(el)
      float(el, `+${e.amount} ❤`, 'fx-heal')
      return glow(el, GLOW.heal)
    },
    statusTriggered: (e) => {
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
      const def = statusById[e.status]
      if (def)
        float(
          spriteOf(e.target, e.enemyIndex),
          `${def.icon} ${def.name} ${e.stacks > 0 ? '+' : ''}${e.stacks}`,
          `fx-${statusTone(def.kind)}`,
        )
    },
  }

  async function playEvent(e: GameEvent, prev?: GameEvent): Promise<void> {
    const play = players[e.type] as
      ((e: GameEvent, ctx: PlayCtx) => Promise<unknown> | void) | undefined
    await play?.(e, { prev })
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
    spearFx.value = null
    overloadFx.value = null
    mentalFx.value = null
  }

  return { mentalFx, overloadFx, spearFx, playEvent, resetCinema }
}
