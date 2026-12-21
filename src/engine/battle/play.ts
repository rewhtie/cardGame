import { shuffle } from '../rng'
import { growCard, growthPlays, progressOf, rawId } from '../enchant'
import { DARK_CARVING_ID, fireRelics, isCarved, modifyEffect } from '../relics'
import { cardPlayBlock, cardTypePlayBlock } from '../cardRules'
import { statusById } from '../statuses'
import { hasDamage } from '../blades'
import { afterPlay, baseCost, playCost, SWORD_MANUAL } from '../swordSaint'
import {
  cashPhantomHp,
  consumeAttackBuffs,
  convertCorpseBlock,
  draft,
  exhaustCard,
  firstLivingEnemy,
  firstTargetableEnemy,
  guardOnAttack,
  isAlive,
  isCombatRemaining,
  isTargetable,
  resolveCardEffect,
  shiftStatus,
  snapshotAttack,
  spawnCardInstance,
  stripEnemyBuff,
} from '../effects'
import {
  blazeAfterPlay,
  blazeSettle,
  crackEnemies,
  drainPlayer,
  endBattleIfOver,
  finishOneShot,
  invalid,
  removeOneShot,
  restoreId,
  triggerPossession,
} from './shared'
import type { BattleState, CardDef, DispatchResult, Effect, GameEvent } from '../types'

/**
 * 自损 / 自减益：这类效果如果先结算，会把这张牌自己的重放（重放仍按当前力量算伤害）削成 0。
 * 所以一律延后到重放链走完再补上——包括失血、最大生命压到 1 这类不给伤害用的代价。
 * 注意不含 loseBlock（失去格挡）：它后面还有遗物给的格挡，延后会把那些格挡一起吞掉。
 */
const SELF_HARM: ReadonlySet<Effect['type']> = new Set<Effect['type']>([
  'overdraft',
  'penalty',
  'loseHp',
  'lifeOverload',
  'mentalOverload',
])

const isSelfHarm = (e: Effect) => SELF_HARM.has(e.type)

function deferSelfHarm(
  s: BattleState,
  card: CardDef,
  cardId: string,
  effect: Effect,
  x: number,
  enemyIndex: number,
) {
  s.deferredSelfHarm = [
    ...(s.deferredSelfHarm ?? []),
    { card, cardId, effect, x, enemyIndex },
  ]
}

/** 重放链全部结束后补算延后的自损；一张牌打出的代价只付一次（重放里跳过） */
export function flushSelfHarm(s: BattleState, events: GameEvent[]) {
  const queued = s.deferredSelfHarm
  if (!queued?.length) return
  delete s.deferredSelfHarm
  for (const { card, cardId, effect, x, enemyIndex } of queued)
    resolveCardEffect(s, card, effect, events, x, enemyIndex, cardId)
}
/** 羽毛扫：X 牌的 X 额外 +FEATHER_X_BONUS */
export const FEATHER_X_BONUS = 3
const relicXBonus = (s: BattleState) => (s.relics.includes('featherDuster') ? FEATHER_X_BONUS : 0)

/** 二重长矛：本场第一张攻击牌重放的次数 */
export const SPEAR_REPLAYS = 2

/** 遗物给这张攻击牌的额外重放次数（>0 时该牌消耗）：二重长矛本场第一张 +SPEAR_REPLAYS，杀戮人偶每场第一张 +1 */
/** 暗之刻：带成长 / 附魔的技能牌额外重放 1 次（不像二重长矛那样消耗） */
const darkCarvingReplays = (s: BattleState, card: CardDef) =>
  card.kind === 'skill' && s.relics.includes(DARK_CARVING_ID) && isCarved(card) ? 1 : 0

function takeDoubleSpear(s: BattleState, card: CardDef): number {
  let n = 0
  if (card.kind !== 'attack') return n
  if (s.relics.includes('doubleSpear') && !s.relicState.doubleSpear) {
    s.relicState = { ...s.relicState, doubleSpear: 1 }
    n += SPEAR_REPLAYS
  }
  // 杀戮人偶：每场战斗第一张攻击牌重放 1 次并消耗
  if (s.relics.includes('killingDoll') && !s.relicState.killingDoll) {
    s.relicState = { ...s.relicState, killingDoll: 1 }
    n += 1
  }
  return n
}

function queueReplay(s: BattleState, card: CardDef, cardId: string, x: number, enemyIndex: number) {
  if (!card.replay) return
  s.pendingReplays = [
    ...(s.pendingReplays ?? []),
    { card: { ...card, replay: false }, cardId, x, enemyIndex },
  ]
}

function drainReplays(s: BattleState, events: GameEvent[]) {
  while (!s.pending && s.pendingReplays?.length) {
    if (s.player.hp <= 0 || !s.enemies.some(isCombatRemaining)) {
      delete s.pendingReplays
      return
    }
    const replay = s.pendingReplays[0]!
    const { card, cardId, x } = replay
    const enemyIndex = replay.enemyIndex
    const missedTarget = card.target === 'enemy' && !isAlive(s.enemies[enemyIndex] ?? { hp: 0 })
    const blocked =
      !missedTarget &&
      card.effects.some((e) => {
        if (e.type === 'convertCorpse') return !!convertCorpseBlock(s, enemyIndex)
        if (e.type === 'devourParasite') return (s.enemies[enemyIndex]?.statuses.parasite ?? 0) <= 0
        if (e.type === 'consumeParasite')
          return (s.enemies[enemyIndex]?.statuses.parasite ?? 0) < e.amount
        if (e.type === 'purgeSelfBuff')
          return !Object.entries(s.player.statuses).some(([id, n]) => statusById[id] && n > 0)
        return false
      })
    if (blocked || cardTypePlayBlock(s, card)) {
      s.pendingReplays = s.pendingReplays.slice(1)
      continue
    }
    if (
      !missedTarget &&
      !replay.statusPicked &&
      card.effects.some((e) => e.type === 'exhaustStatusCard')
    ) {
      if (!s.hand.some((id) => s.cards[id]?.rarity === 'status')) {
        s.pendingReplays = s.pendingReplays.slice(1)
        continue
      }
      s.pendingReplays = [{ ...replay, statusPicked: true }, ...s.pendingReplays.slice(1)]
      s.pending = { kind: 'exhaust', count: 1, statusOnly: true }
      return
    }
    s.pendingReplays = s.pendingReplays.slice(1)
    events.push({ type: 'cardTriggered', cardId })
    triggerPossession(s, events)
    if (s.player.hp <= 0) continue
    countGrowth(s, card, cardId, events)
    if (card.kind === 'skill') s.turnSkills = (s.turnSkills ?? 0) + 1
    if (card.kind === 'attack') {
      s.turnAttacks = (s.turnAttacks ?? 0) + 1
      if (card.target === 'enemy' && !missedTarget) stripEnemyBuff(s, enemyIndex, events)
      else if (card.target === 'allEnemies')
        s.enemies.forEach((e, i) => isAlive(e) && stripEnemyBuff(s, i, events))
      guardOnAttack(s, 'player', 0, events)
    }
    const before = snapshotAttack(s, 'player', 0)
    s.cardKill = false
    s.lastDamage = 0
    if (!missedTarget) {
      for (const effect of card.effects) {
        const eff = modifyEffect(s, card, effect)
        // 重放只是再打一遍这张牌的收益，代价（自损）在首次出牌时已延后记下，这里不再重复
        if (isSelfHarm(eff)) continue
        resolveCardEffect(s, card, eff, events, x, enemyIndex, cardId)
      }
    }
    if (
      growthPlays(card) &&
      card.kind === 'attack' &&
      s.cardKill &&
      s.relics.includes('metamorphosis')
    ) {
      const counts = (s.evolveCounts ??= {})
      counts[cardId] = (counts[cardId] ?? progressOf(cardId)) + 2
    }
    if (!missedTarget && card.effects.some((e) => e.type === 'playTop')) playTopCard(s, events)
    consumeAttackBuffs(
      s,
      'player',
      0,
      before,
      { damaging: hasDamage(card), attack: card.kind === 'attack' },
      events,
    )
    afterPlay(s, card, { viaFlow: true }, events)
    fireRelics(s, 'onCardPlayed', events, card)
    flushDiscards(s, events)
    drainPlayer(s, events)
    crackEnemies(s, events)
    if (card.grow) {
      s.cards = { ...s.cards, [cardId]: growCard(s.cards[cardId] ?? card) }
      events.push({ type: 'cardEnchantGrew', cardId })
    }
  }
  if (!s.pendingReplays?.length) delete s.pendingReplays
}

export function playCard(
  state: BattleState,
  handIndex: number,
  target?: number,
  pick?: number,
): DispatchResult {
  if (state.phase !== 'player') return invalid(state, '当前不是玩家回合')
  const cardId = state.hand[handIndex]
  if (!Number.isInteger(handIndex) || cardId === undefined) return invalid(state, '手牌索引无效')
  const card = state.cards[cardId]
  if (!card) return invalid(state, `未知卡牌 ${cardId}`)
  if (card.unplayable) return invalid(state, '这张牌无法打出')
  const priorityBlock = cardPlayBlock(state, card)
  if (priorityBlock) return invalid(state, priorityBlock)
  if (state.pending) return invalid(state, '请先完成当前的选择')
  const paid = playCost(state, card)
  const cost = baseCost(state, card)
  if (!paid.free && cost !== 'X' && cost > state.player.energy) return invalid(state, '能量不足')

  // 单体攻击牌：未指定目标时打第一只存活的敌人；群体牌不选目标，非目标类的检查 / 效果按第一只存活敌人算
  let enemyIndex = 0
  if (card.target === 'allEnemies') {
    enemyIndex = firstLivingEnemy(state)
    if (enemyIndex < 0) return invalid(state, '没有可攻击的敌人')
  } else if (card.target === 'enemy') {
    enemyIndex = target ?? firstTargetableEnemy(state)
    const t = state.enemies[enemyIndex]
    if (!Number.isInteger(enemyIndex) || !t || !isAlive(t)) return invalid(state, '目标无效')
    if (!isTargetable(t)) return invalid(state, '它正被保护，无法选中')
  }

  for (const effect of card.effects) {
    if (effect.type === 'convertCorpse') {
      const why = convertCorpseBlock(state, enemyIndex)
      if (why) return invalid(state, why)
    } else if (
      effect.type === 'devourParasite' ||
      (effect.type === 'parasiteBurst' && card.target === 'allEnemies')
    ) {
      // 群体牌：任一存活敌人有寄生即可；单体牌看目标（单体催熟没有层数时照旧可以空打）
      const has =
        card.target === 'allEnemies'
          ? state.enemies.some((e) => isAlive(e) && (e.statuses.parasite ?? 0) > 0)
          : (state.enemies[enemyIndex]?.statuses.parasite ?? 0) > 0
      if (!has)
        return invalid(
          state,
          card.target === 'allEnemies' ? '敌人都没有寄生层数' : '目标没有寄生层数',
        )
    } else if (effect.type === 'purgeSelfBuff') {
      const has = Object.entries(state.player.statuses).some(([id, n]) => statusById[id] && n > 0)
      if (!has) return invalid(state, '自身没有可移除的状态')
    } else if (effect.type === 'consumeParasite') {
      if ((state.enemies[enemyIndex]?.statuses.parasite ?? 0) < effect.amount)
        return invalid(state, '寄生层数不足')
    }
  }

  // 需要选一张手牌里的状态牌消耗：pick 必须指向另一张状态牌
  const needsPick = card.effects.some((e) => e.type === 'exhaustStatusCard')
  if (needsPick) {
    const picked = pick === undefined ? undefined : state.cards[state.hand[pick] ?? '']
    if (pick === undefined || pick === handIndex || picked?.rarity !== 'status')
      return invalid(state, '需要选择手牌中的一张状态牌')
  }

  const s = draft(state)
  const events: GameEvent[] = [{ type: 'cardPlayed', cardId, handIndex }]
  // 俱焚以出牌开始时是否已有为准（卡牌自己移除 / 获得俱焚不改变这张牌的归宿）
  const blaze = (s.player.statuses.blaze ?? 0) > 0
  // X 牌：花掉全部剩余能量，X = 花掉的能量 + 附魔加成
  // 被剑意 / 剑流免费时不花能量；免费的 X 牌 X = 0，只剩附魔加成
  const x =
    card.cost === 'X' ? (paid.free ? 0 : s.player.energy) + (card.xBonus ?? 0) + relicXBonus(s) : 0
  if (!paid.free) s.player.energy = cost === 'X' ? 0 : s.player.energy - cost
  // 先消耗 1 层再结算效果：效果里再给层数，就能一张接一张连下去
  for (const id of paid.viaStatuses) shiftStatus(s, 'player', 0, id, -1, events)
  if (paid.viaIntent) shiftStatus(s, 'player', 0, 'swordIntent', -1, events)
  // 剑流免费：平时一次清空（只有 1 层）；有剑谱时每张只消耗 1 层，叠高的层数能连续用
  if (paid.viaFlow) {
    const flow = s.player.statuses.swordFlow ?? 0
    shiftStatus(s, 'player', 0, 'swordFlow', -(s.relics.includes(SWORD_MANUAL) ? 1 : flow), events)
  }
  // 杂货店塞的牌：首次打出免费，打出后恢复原费用
  if (s.freeOnce?.includes(cardId)) {
    s.freeOnce = s.freeOnce.filter((id) => id !== cardId)
    const base = s.cards[rawId(cardId)]
    if (base) s.cards = { ...s.cards, [cardId]: { ...s.cards[cardId]!, cost: base.cost } }
  }
  countGrowth(s, card, cardId, events)
  triggerPossession(s, events)
  if (s.player.hp <= 0) {
    s.hand.splice(handIndex, 1)
    s.discardPile.push(restoreId(cardId))
    endBattleIfOver(s, events)
    return { state: s, events }
  }
  const pickedId = needsPick && pick !== undefined ? s.hand[pick] : undefined
  s.hand.splice(handIndex, 1)
  if (pickedId !== undefined && pick !== undefined) {
    s.hand.splice(pick > handIndex ? pick - 1 : pick, 1)
    exhaustCard(s, pickedId, events)
  }
  const spear = takeDoubleSpear(s, card)
  if (!blaze && !card.oneShot && card.kind !== 'power') {
    if (card.exhaust || spear) {
      exhaustCard(s, restoreId(cardId), events, false)
    } else s.discardPile.push(restoreId(cardId)) // 打出的牌入弃牌堆不播飞牌动画
  }
  if (card.kind === 'skill') s.turnSkills = (s.turnSkills ?? 0) + 1
  if (card.kind === 'attack') {
    s.turnAttacks = (s.turnAttacks ?? 0) + 1
    if (card.target === 'enemy') stripEnemyBuff(s, enemyIndex, events)
    else if (card.target === 'allEnemies')
      s.enemies.forEach((e, i) => e.hp > 0 && stripEnemyBuff(s, i, events))
    guardOnAttack(s, 'player', 0, events)
  }
  // 感电 / 活力：打出前就有的层数才加成这张牌；用后消耗按持有者结算（见 consumeAttackBuffs）
  const before = snapshotAttack(s, 'player', 0)
  s.cardKill = false
  const fromEvent = events.length
  for (const effect of card.effects) {
    const eff = modifyEffect(s, card, effect)
    if (isSelfHarm(eff)) deferSelfHarm(s, card, cardId, eff, x, enemyIndex)
    else resolveCardEffect(s, card, eff, events, x, enemyIndex, cardId)
  }
  cashPhantomHp(s, events.slice(fromEvent), events)
  // 蜕变：带成长的攻击牌斩杀（这张牌的伤害打死了敌人），该牌成长层数额外 +2
  if (
    growthPlays(card) &&
    card.kind === 'attack' &&
    s.cardKill &&
    s.relics.includes('metamorphosis')
  ) {
    const counts = (s.evolveCounts ??= {})
    counts[cardId] = (counts[cardId] ?? progressOf(cardId)) + 2
  }
  if (card.effects.some((e) => e.type === 'playTop')) playTopCard(s, events)
  if (card.kind === 'skill' && s.relics.includes('chaosRing') && !s.relicState.chaosRing) {
    s.relicState = { ...s.relicState, chaosRing: 1 }
    playSameName(s, cardId, events)
  }
  consumeAttackBuffs(
    s,
    'player',
    0,
    before,
    { damaging: hasDamage(card), attack: card.kind === 'attack' },
    events,
  )
  afterPlay(s, card, paid, events)
  fireRelics(s, 'onCardPlayed', events, card)
  flushDiscards(s, events)
  drainPlayer(s, events)
  crackEnemies(s, events)
  if (card.grow) {
    s.cards = { ...s.cards, [cardId]: growCard(s.cards[cardId] ?? card) }
    events.push({ type: 'cardEnchantGrew', cardId })
  }
  queueReplay(s, s.cards[cardId] ?? card, cardId, x, enemyIndex)
  for (let k = 0; k < spear + darkCarvingReplays(s, card); k++)
    queueReplay(s, { ...(s.cards[cardId] ?? card), replay: true }, cardId, x, enemyIndex)
  drainReplays(s, events)
  // 重放链彻底走完才补算自损（中途停下来选牌时留到 resolvePending 里再算）
  if (!s.pending && !s.pendingReplays?.length) flushSelfHarm(s, events)
  if (card.oneShot) finishOneShot(s, cardId)
  // 俱焚结算：开始时就有 → 这张牌消耗（一次性已被永久移除，不进消耗堆）并抽 1；精神过载自己给了俱焚也抽 1
  if (blaze) blazeAfterPlay(s, cardId, !card.oneShot, events)
  else if (
    card.effects.some((e) => e.type === 'mentalOverload') &&
    (s.player.statuses.blaze ?? 0) > 0
  )
    blazeAfterPlay(s, cardId, false, events)
  endBattleIfOver(s, events)
  return { state: s, events }
}

/** 把效果结算中主动弃掉的牌交给遗物（遗弃徽章）；回合结束的整手弃牌不算 */
function flushDiscards(s: BattleState, events: GameEvent[]) {
  const cards = s.discarded
  if (!cards?.length) return
  delete s.discarded
  fireRelics(s, 'onDiscard', events, cards)
}

/** 天命：无视费用打出抽牌堆顶的一张牌并将其消耗；不可打出的牌直接弃掉 */
/** 成长计数：每打出一次 +1；登峰造极每层再 +1，打出 MAX（已熟练）牌时每层获得 1 点能量 */
function countGrowth(s: BattleState, card: CardDef, cardId: string, events: GameEvent[]) {
  const peak = s.player.statuses.pinnacle ?? 0
  if (growthPlays(card)) {
    const counts = (s.evolveCounts ??= {})
    counts[cardId] = (counts[cardId] ?? progressOf(cardId)) + 1 + peak
  } else if (card.mastered && peak > 0) {
    s.player.energy += peak
    events.push({ type: 'energyGained', amount: peak })
  }
}

function playTopCard(s: BattleState, events: GameEvent[]) {
  if (s.drawPile.length === 0 && s.discardPile.length > 0) {
    const [pile, rngState] = shuffle(s.discardPile, s.rngState)
    s.drawPile = pile
    s.discardPile = []
    s.rngState = rngState
    events.push({ type: 'reshuffled' })
  }
  const id = s.drawPile.shift()
  if (id === undefined) return
  autoPlay(s, id, true, events)
}

/** 混沌之戒：把抽牌堆里与 cardId 同名（不论升级 / 附魔）的牌依次自动打出，打完进弃牌堆 */
function playSameName(s: BattleState, cardId: string, events: GameEvent[]) {
  const name = rawId(cardId)
  const ids = s.drawPile.filter((id) => rawId(id) === name)
  if (!ids.length) return
  s.drawPile = s.drawPile.filter((id) => rawId(id) !== name)
  for (const id of ids) {
    if (s.phase !== 'player') {
      s.discardPile.push(id)
      continue
    }
    events.push({ type: 'cardTriggered', cardId: id })
    autoPlay(s, id, false, events)
  }
}

/** 自动打出一张已离开牌堆的牌（不花费用）；exhaust 为 true 时打完消耗（天命），否则进弃牌堆 */
function autoPlay(s: BattleState, id: string, exhaust: boolean, events: GameEvent[]) {
  const def = s.cards[id]
  const target = firstTargetableEnemy(s)
  if (
    !def ||
    def.unplayable ||
    cardTypePlayBlock(s, def) ||
    target < 0 ||
    (def.target === 'enemy' && !s.enemies[target])
  ) {
    s.discardPile.push(id)
    events.push({ type: 'cardDiscarded', cardId: id })
    return
  }
  triggerPossession(s, events)
  if (s.player.hp <= 0) {
    s.discardPile.push(id)
    return
  }
  const blaze = (s.player.statuses.blaze ?? 0) > 0
  const spear = takeDoubleSpear(s, def)
  if (!blaze && !def.oneShot && def.kind !== 'power') {
    if (exhaust || spear)
      exhaustCard(s, id, events, false) // 天命打出的牌一律消耗
    else s.discardPile.push(id)
  }
  if (def.kind === 'skill') s.turnSkills = (s.turnSkills ?? 0) + 1
  if (def.kind === 'attack') {
    s.turnAttacks = (s.turnAttacks ?? 0) + 1
    if (def.target === 'enemy') stripEnemyBuff(s, target, events)
    else if (def.target === 'allEnemies')
      s.enemies.forEach((e, i) => e.hp > 0 && stripEnemyBuff(s, i, events))
  }
  const x = def.cost === 'X' ? (def.xBonus ?? 0) + relicXBonus(s) : 0
  // 自动打出的牌单独判断时机：先收起外层牌的命中记录，结算完再还回去
  const outerStruck = s.enemies.map((e) => e.struck)
  s.enemies.forEach((e) => delete e.struck)
  const fromEvent = events.length
  for (const effect of def.effects) {
    if (effect.type === 'exhaustStatusCard') continue
    const eff = modifyEffect(s, def, effect)
    if (isSelfHarm(eff)) deferSelfHarm(s, def, id, eff, x, target)
    else resolveCardEffect(s, def, eff, events, x, target, id)
  }
  cashPhantomHp(s, events.slice(fromEvent), events)
  crackEnemies(s, events, true)
  s.enemies.forEach((e, i) => {
    if (outerStruck[i]) e.struck = true
  })
  queueReplay(s, def, id, x, target)
  for (let k = 0; k < spear + darkCarvingReplays(s, def); k++)
    queueReplay(s, { ...def, replay: true }, id, x, target)
  if (def.oneShot) finishOneShot(s, id)
  if (blaze) blazeAfterPlay(s, id, !def.oneShot, events)
  else if (
    def.effects.some((e) => e.type === 'mentalOverload') &&
    (s.player.statuses.blaze ?? 0) > 0
  )
    blazeAfterPlay(s, id, def.kind === 'power' && !def.oneShot, events)
}

/** 完成待选（净化 / 复制 / 预知 / 发现） */
export function resolvePending(state: BattleState, picks: number[]): DispatchResult {
  const p = state.pending
  if (!p) return invalid(state, '当前没有待选择的内容')
  if (new Set(picks).size !== picks.length || picks.some((i) => !Number.isInteger(i) || i < 0))
    return invalid(state, '选择无效')
  const s = draft(state)
  const events: GameEvent[] = []
  if (p.kind === 'exhaust') {
    if (picks.length !== p.count || picks.some((i) => i >= s.hand.length))
      return invalid(state, `需要选择 ${p.count} 张手牌`)
    if (p.statusOnly && picks.some((i) => s.cards[s.hand[i] ?? '']?.rarity !== 'status'))
      return invalid(state, '需要选择一张状态牌')
    const gone = new Set(picks)
    const burned = s.hand.filter((_, i) => gone.has(i))
    for (const id of burned) exhaustCard(s, id, events)
    s.hand = s.hand.filter((_, i) => !gone.has(i))
  } else if (p.kind === 'copy') {
    if (picks.length !== 1 || picks[0]! >= s.hand.length) return invalid(state, '需要选择一张手牌')
    const src = s.hand[picks[0]!]!
    const id = spawnCardInstance(s, src, 'c')
    // 复制「发现」得来的牌：副本同样只在本回合免费
    if (s.discovered?.includes(src)) s.discovered = [...s.discovered, id]
    s.hand.push(id)
    events.push({ type: 'cardDrawn', cardId: id })
  } else if (p.kind === 'retrieve') {
    if (picks.length !== p.count || picks.some((i) => i >= p.cards.length))
      return invalid(state, `需要选择 ${p.count} 张牌`)
    const gone = new Set(picks.map((i) => p.slots[i]!))
    for (const k of gone) {
      const id = s.discardPile[k] as string
      s.hand.push(id)
      events.push({ type: 'cardDrawn', cardId: id })
    }
    s.discardPile = s.discardPile.filter((_, k) => !gone.has(k))
  } else if (p.kind === 'recover') {
    if (picks.length > 1 || picks.some((i) => i >= p.cards.length))
      return invalid(state, '最多选择一张牌')
    if (picks.length === 1) {
      const id = p.cards[picks[0]!]
      const at = id === undefined ? -1 : s.discardPile.lastIndexOf(id)
      if (id !== undefined && at >= 0) {
        s.discardPile.splice(at, 1)
        s.hand.push(id)
        events.push({ type: 'cardDrawn', cardId: id })
      }
    }
  } else if (p.kind === 'topdeck') {
    if (picks.length > 1 || picks.some((i) => i >= p.cards.length))
      return invalid(state, '最多选择一张牌')
    const k = picks.length ? p.slots[picks[0]!]! : -1
    if (k >= 0 && s.drawPile[k] === p.cards[picks[0]!])
      s.drawPile.unshift(...s.drawPile.splice(k, 1))
  } else if (p.kind === 'scry') {
    if (picks.some((i) => i >= p.cards.length)) return invalid(state, '选择无效')
    const gone = new Set(picks)
    const top = s.drawPile.slice(0, p.cards.length)
    const tossed = top.filter((_, i) => gone.has(i))
    s.discardPile.push(...tossed)
    for (const id of tossed) events.push({ type: 'cardDiscarded', cardId: id })
    if (tossed.length) (s.discarded ??= []).push(...tossed)
    s.drawPile = [...top.filter((_, i) => !gone.has(i)), ...s.drawPile.slice(p.cards.length)]
  } else if (p.kind === 'chip') {
    if (picks.length !== 1 || picks[0]! >= p.options.length) return invalid(state, '需要选择一张牌')
    const base = p.options[picks[0]!]!
    const free = s.cards[base]?.cost !== 'X'
    const id = spawnCardInstance(s, base, 'u', free ? { cost: 0 } : {})
    s.chipCard = { base, instance: id }
    s.hand.push(id)
    events.push({ type: 'cardAdded', cardId: id, count: 1, to: 'hand' })
  } else {
    if (picks.length !== 1 || picks[0]! >= p.options.length) return invalid(state, '需要选择一张牌')
    const id = spawnCardInstance(s, p.options[0 + picks[0]!]!, 'd', { cost: 0 })
    s.discovered = [...(s.discovered ?? []), id]
    s.hand.push(id)
    events.push({ type: 'cardDrawn', cardId: id })
  }
  delete s.pending
  flushDiscards(s, events)
  drainReplays(s, events)
  if (s.pending) {
    endBattleIfOver(s, events)
    return { state: s, events }
  }
  if (!s.pendingReplays?.length) flushSelfHarm(s, events)
  if (s.pendingBlazeCards?.length) {
    const queued = s.pendingBlazeCards
    delete s.pendingBlazeCards
    for (const { cardId, exhaust } of queued) blazeSettle(s, cardId, exhaust, events)
  }
  if (s.pendingOneShotCards?.length) {
    for (const id of s.pendingOneShotCards) removeOneShot(s, id)
    delete s.pendingOneShotCards
  }
  endBattleIfOver(s, events)
  return { state: s, events }
}

/** 战斗外的自动选择（模拟 / 测试用）：净化优先伤害状态牌，预知不弃，复制 / 发现取第一个 */
export function autoResolve(state: BattleState): DispatchResult | null {
  const p = state.pending
  if (!p) return null
  let picks: number[] = []
  if (p.kind === 'exhaust') {
    const order = state.hand
      .map((id, i) => ({
        i,
        bad: state.cards[id]?.rarity === 'status' || state.cards[id]?.rarity === 'curse',
      }))
      .filter((x) => !p.statusOnly || state.cards[state.hand[x.i] ?? '']?.rarity === 'status')
      .sort((a, b) => Number(b.bad) - Number(a.bad))
    picks = order.slice(0, p.count).map((x) => x.i)
  } else if (p.kind === 'copy' || p.kind === 'discover' || p.kind === 'chip') picks = [0]
  else if (p.kind === 'retrieve') picks = Array.from({ length: p.count }, (_, i) => i)
  return resolvePending(state, picks)
}
