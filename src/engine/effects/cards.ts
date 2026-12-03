import { nextRandom, shuffle } from '../rng'
import { fireRelics, relicKeepsWounds } from '../relics'
import type { BattleState, CardDef, GameEvent, Side } from '../types'
export function exhaustCard(s: BattleState, cardId: string, events: GameEvent[], animate = true) {
  s.exhaustPile.push(cardId)
  if (animate) events.push({ type: 'cardExhausted', cardId })
  fireRelics(s, 'onCardExhausted', events, cardId)
}

/** 内部使用：浅拷贝出可变草稿，保证 dispatch 不修改入参 */
export function draft(state: BattleState): BattleState {
  return {
    ...state,
    player: { ...state.player, statuses: { ...state.player.statuses } },
    enemies: state.enemies.map((e) => ({ ...e, statuses: { ...e.statuses } })),
    drawPile: [...state.drawPile],
    hand: [...state.hand],
    discardPile: [...state.discardPile],
    exhaustPile: [...state.exhaustPile],
    ...(state.minions && { minions: state.minions.map((m) => ({ ...m })) }),
    ...(state.commanded && { commanded: [...state.commanded] }),
    relicState: { ...state.relicState },
    ...(state.evolveCounts && { evolveCounts: { ...state.evolveCounts } }),
  }
}

export const WOUND = 'wound'
export const isWound = (id: string) => id === WOUND

/** 三个牌堆（手牌 / 抽牌堆 / 弃牌堆）里的伤口数 */
export const countWounds = (s: BattleState) =>
  [...s.hand, ...s.drawPile, ...s.discardPile].filter(isWound).length

function recordGeneratedStatuses(s: BattleState, cardId: string, count: number, source?: Side) {
  if (source === 'player' && s.cards[cardId]?.rarity === 'status') {
    s.playerGeneratedStatuses = (s.playerGeneratedStatuses ?? 0) + count
  }
}

export function addCardsToPile(
  s: BattleState,
  cardId: string,
  count: number,
  events: GameEvent[],
  to: 'discard' | 'draw' | 'hand' = 'discard',
  source?: Side,
) {
  count = Math.max(0, Math.floor(count))
  if (count === 0) return
  for (let i = 0; i < count; i++) {
    if (to === 'draw') {
      const r = nextRandom(s.rngState)
      s.rngState = r[1]
      s.drawPile.splice(Math.floor(r[0] * (s.drawPile.length + 1)), 0, cardId)
    } else if (to === 'hand') s.hand.push(cardId)
    else s.discardPile.push(cardId)
  }
  recordGeneratedStatuses(s, cardId, count, source)
  events.push({ type: 'cardAdded', cardId, count, ...(to !== 'discard' && { to }) })
}

/** 往玩家弃牌堆塞牌 */
export function addCardsToDiscard(
  s: BattleState,
  cardId: string,
  count: number,
  events: GameEvent[],
  source?: Side,
) {
  addCardsToPile(s, cardId, count, events, 'discard', source)
}

export function drawCards(s: BattleState, count: number, events: GameEvent[]) {
  for (let i = 0; i < count; i++) {
    if (s.drawPile.length === 0) {
      // 带"留住伤口"的遗物：伤口不参与洗牌，原样留在弃牌堆
      const kept = relicKeepsWounds(s.relics) ? s.discardPile.filter(isWound) : []
      const reshuffle = kept.length ? s.discardPile.filter((c) => !isWound(c)) : s.discardPile
      if (reshuffle.length === 0) return
      const [pile, rngState] = shuffle(reshuffle, s.rngState)
      s.drawPile = pile
      s.discardPile = kept
      s.rngState = rngState
      events.push({ type: 'reshuffled' })
    }
    const cardId = s.drawPile.shift() as string
    s.hand.push(cardId)
    events.push({ type: 'cardDrawn', cardId })
    const lose = s.cards[cardId]?.drawLoseEnergy
    if (lose) {
      events.push({ type: 'cardTriggered', cardId })
      s.player.energy = Math.max(0, s.player.energy - lose)
    }
  }
}

/** 新生成一张牌实例：给定定义的副本，id 带唯一后缀，登记进 s.cards */
export function spawnCardInstance(
  s: BattleState,
  baseId: string,
  tag: string,
  patch: Partial<CardDef> = {},
): string {
  s.spawned = (s.spawned ?? 0) + 1
  const id = `${baseId.split('#')[0]}#${tag}${s.spawned}`
  const def = s.cards[baseId] ?? s.cards[baseId.split('#')[0] as string]
  if (def) {
    s.cards = { ...s.cards, [id]: { ...def, ...patch, id } }
    recordGeneratedStatuses(s, id, 1, 'player')
  }
  return id
}
