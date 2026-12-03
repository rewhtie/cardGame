import { attackBonusAt } from '../intents'
import { POTION_RULES } from '../potions'
import { nextRandom, shuffle } from '../rng'
import { attacksThisTurn, enemyAttack } from '../blades'
import { relicKeepsWounds } from '../relics'
import type { BattleState, CardDef, Effect, GameEvent, Side } from '../types'
import {
  addCardsToDiscard,
  addCardsToPile,
  countWounds,
  drawCards,
  exhaustCard,
  isWound,
  WOUND,
} from './cards'
import { applyBlock, applyDamage, heal, loseHp } from './damage'
import { isAlive, livingCount, onEnemyDeath } from './enemy'
import {
  addStatus,
  addTempStatus,
  damageBase,
  loseStatusStacks,
  overdraw,
  shiftStatus,
  TEMP_PREFIX,
} from './status'
import { calcBlock, statusById } from '../statuses'
/** 结算玩家打出的卡牌效果 */
/** enemyIndex：玩家选定的目标敌人 */
/** 全场存活敌人的寄生层数合计 */
export const parasiteTotal = (s: BattleState) =>
  s.enemies.reduce((n, e) => n + (isAlive(e) ? (e.statuses.parasite ?? 0) : 0), 0)

export const MAX_MINIONS = 3
export const MINION_HP = 20
export const livingMinions = (s: BattleState) => (s.minions ?? []).filter((m) => m.hp > 0).length

/** 转化尸体能否生效：返回拒绝原因，null 表示可以 */
export function convertCorpseBlock(s: BattleState, enemyIndex: number): string | null {
  const e = s.enemies[enemyIndex]
  if (!e || !isAlive(e)) return '目标无效'
  if (e.vanishOnDeath) return '召唤 / 分裂出的敌人不留尸体'
  if ((e.statuses.parasite ?? 0) * 2 < e.hp) return '寄生层数不足以斩杀'
  if (livingCount(s) > 1 && livingMinions(s) >= MAX_MINIONS) return '随从已满'
  return null
}

/** 打出后让玩家选择：写入 s.pending，之后只能 resolve */
function openChoice(
  s: BattleState,
  mode: 'exhaust' | 'copy' | 'scry' | 'discover' | 'retrieve',
  count: number,
  playedId?: string,
) {
  if (mode === 'retrieve') {
    // 正在打出的牌已先进了弃牌堆，不能把自己捞回来
    const slots = s.discardPile
      .map((_, k) => k)
      .filter(
        (k) =>
          !isWound(s.discardPile[k] as string) &&
          !(s.discardPile[k] === playedId && k === s.discardPile.length - 1),
      )
    if (slots.length > 0)
      s.pending = {
        kind: 'retrieve',
        count: Math.min(count, slots.length),
        cards: slots.map((k) => s.discardPile[k] as string),
        slots,
      }
    return
  }
  if (mode === 'exhaust' || mode === 'copy') {
    if (s.hand.length === 0) return
    s.pending =
      mode === 'exhaust'
        ? { kind: 'exhaust', count: Math.min(count, s.hand.length) }
        : { kind: 'copy' }
  } else if (mode === 'scry') {
    if (s.drawPile.length === 0 && s.discardPile.length > 0) {
      const [pile, rngState] = shuffle(s.discardPile, s.rngState)
      s.drawPile = pile
      s.discardPile = []
      s.rngState = rngState
    }
    const cards = s.drawPile.slice(0, count)
    if (cards.length > 0) s.pending = { kind: 'scry', cards }
  } else {
    const pool = (s.discoverPool ?? []).filter((id) => s.cards[id])
    const options: string[] = []
    while (options.length < 3 && pool.length > 0) {
      const r = nextRandom(s.rngState)
      s.rngState = r[1]
      options.push(pool.splice(Math.floor(r[0] * pool.length), 1)[0] as string)
    }
    if (options.length > 0) s.pending = { kind: 'discover', options }
  }
}

/** 以「目标敌人」为作用对象的效果：群体牌对每只存活敌人各结算一次 */
const hitsTarget = (e: Effect) =>
  e.type === 'damage' ||
  e.type === 'meltBlock' ||
  e.type === 'sapStrength' ||
  e.type === 'multiplyStatus' ||
  e.type === 'parasiteBurst' ||
  e.type === 'devourParasite' ||
  (e.type === 'applyStatus' && e.to === 'target') ||
  (e.type === 'woundStatus' && e.to === 'target')

/**
 * 结算一张牌的一个效果。群体牌（target 为 allEnemies）把以目标为对象的效果逐个施加给存活敌人，
 * 其余效果只结算一次；lastDamage 累加所有目标，「按造成的伤害获得格挡」才算得对。
 */
export function resolveCardEffect(
  s: BattleState,
  card: CardDef,
  effect: Effect,
  events: GameEvent[],
  x: number,
  enemyIndex: number,
  playedId?: string,
) {
  if (card.target !== 'allEnemies' || !hitsTarget(effect)) {
    resolveEffect(s, effect, events, x, enemyIndex, playedId)
    return
  }
  let total = 0
  s.enemies.forEach((e, i) => {
    if (!isAlive(e)) return
    resolveEffect(s, effect, events, x, i, playedId)
    if (effect.type === 'damage') total += s.lastDamage ?? 0
  })
  if (effect.type === 'damage') s.lastDamage = total
}

export function resolveEffect(
  s: BattleState,
  effect: Effect,
  events: GameEvent[],
  x = 0,
  enemyIndex = 0,
  /** 正在打出的牌：它已先进了弃牌堆，捞牌时不能把自己捞回来 */
  playedId?: string,
) {
  if (s.enemies[enemyIndex]?.pendingExplosion && hitsTarget(effect)) return
  switch (effect.type) {
    case 'convertCorpse': {
      const e = s.enemies[enemyIndex]!
      const last = livingCount(s) === 1
      e.hp = 0
      e.statuses = {}
      onEnemyDeath(s, enemyIndex, events)
      if (!last && !e.pendingExplosion) {
        s.minions = [...(s.minions ?? []), { hp: MINION_HP, enemyIndex }]
        events.push({ type: 'minionRaised', enemyIndex })
      }
      break
    }
    case 'parasiteBurst': {
      const e = s.enemies[enemyIndex]
      const layers = e?.statuses.parasite ?? 0
      if (!e || layers <= 0) break
      delete e.statuses.parasite
      events.push({ type: 'statusRemoved', target: 'enemy', status: 'parasite', enemyIndex })
      applyDamage(s, 'enemy', layers, events, enemyIndex, { source: { side: 'player' } })
      break
    }
    case 'devourParasite': {
      const e = s.enemies[enemyIndex]
      const have = e?.statuses.parasite ?? 0
      if (!e || have <= 0) break
      const eaten = Math.min(have, effect.max)
      // 剩余层数先收起来：吞食是"消耗"，不能触发被攻击时的寄生回血并清空
      if (have > eaten) e.statuses.parasite = have - eaten
      else {
        delete e.statuses.parasite
        events.push({ type: 'statusRemoved', target: 'enemy', status: 'parasite', enemyIndex })
      }
      const rest = e.statuses.parasite
      delete e.statuses.parasite
      applyDamage(s, 'enemy', eaten * effect.per, events, enemyIndex, {
        source: { side: 'player' },
      })
      if (rest !== undefined) e.statuses.parasite = rest
      break
    }
    case 'drawIfParasite':
      if (parasiteTotal(s) >= effect.min) drawCards(s, effect.count, events)
      break
    case 'parasiteStatus': {
      const layers = s.enemies[enemyIndex]?.statuses.parasite ?? 0
      if (layers <= 0) break
      addStatus(
        s,
        'enemy',
        enemyIndex,
        effect.status,
        Math.max(1, Math.floor(layers / effect.divisor)),
        events,
      )
      break
    }
    case 'blockFromDamage':
      if ((s.lastDamage ?? 0) > 0) applyBlock(s, 'player', s.lastDamage!, events, 0, true)
      break
    case 'overdraft':
      overdraw(s, 'strength', 'overdraft', effect.amount, events)
      break
    case 'meltBlock': {
      const e = s.enemies[enemyIndex]
      if (e) e.block = 0
      break
    }
    case 'loseBlock':
      s.player.block = 0
      break
    case 'sapStrength': {
      const e = s.enemies[enemyIndex]
      if (!e || effect.amount <= 0) break
      shiftStatus(s, 'enemy', enemyIndex, 'strength', -effect.amount, events)
      e.statuses['restore:strength'] = (e.statuses['restore:strength'] ?? 0) + effect.amount
      break
    }
    case 'purgeSelfBuff': {
      // 增益减益都算；临时记账键不是真状态，跳过
      const ids = Object.keys(s.player.statuses).filter(
        (id) => statusById[id] && s.player.statuses[id]! > 0,
      )
      if (ids.length === 0) break
      const r = nextRandom(s.rngState)
      s.rngState = r[1]
      const id = ids[Math.floor(r[0] * ids.length)]!
      const stacks = s.player.statuses[id]!
      delete s.player.statuses[id]
      delete s.player.statuses[TEMP_PREFIX + id] // 临时层数的记账一并清掉
      events.push({ type: 'statusRemoved', target: 'player', status: id })
      // 堂堂正正优先级最高：不受直觉拦截，格挡立即生效
      applyBlock(s, 'player', stacks, events)
      break
    }
    case 'spreadParasite': {
      const layers = s.enemies[enemyIndex]?.statuses.parasite ?? 0
      if (layers <= 0) break
      s.enemies.forEach((e, i) => {
        if (i === enemyIndex || !isAlive(e)) return
        const have = e.statuses.parasite ?? 0
        if (have < layers) addStatus(s, 'enemy', i, 'parasite', layers - have, events)
      })
      break
    }
    case 'consumeParasite': {
      const e = s.enemies[enemyIndex]
      if (!e) break
      const left = (e.statuses.parasite ?? 0) - effect.amount
      if (left > 0) e.statuses.parasite = left
      else {
        delete e.statuses.parasite
        events.push({ type: 'statusRemoved', target: 'enemy', status: 'parasite', enemyIndex })
      }
      break
    }
    case 'stealMaxHp': {
      const e = s.enemies[enemyIndex]
      if (!e || !isAlive(e)) break
      const cur = e.maxHpOverride ?? e.def.maxHp
      const got = Math.max(0, Math.min(effect.amount, cur - 1))
      if (got === 0) break
      e.maxHpOverride = cur - got
      e.hp = Math.min(e.hp, e.maxHpOverride)
      s.player.maxHp += got
      s.player.hp += got
      events.push({ type: 'maxHpStolen', amount: got, enemyIndex })
      break
    }
    case 'damage': {
      const lowHp = effect.lowHp && s.player.hp * 2 <= s.player.maxHp
      const base = damageBase(
        s,
        effect,
        enemyIndex,
        x,
        lowHp ? effect.lowHp!.amount : effect.amount,
      )
      const tStacks = effect.perTargetStatus
        ? Math.max(0, s.enemies[enemyIndex]?.statuses[effect.perTargetStatus.status] ?? 0)
        : 0
      // 按层数追加：基数 += 层数 × per，结算完后清零该状态
      const stacks = effect.perStack ? (s.player.statuses[effect.perStack.status] ?? 0) : 0
      const hits = Math.max(1, Math.floor(Number(effect.hits) || 1))
      const evFrom = events.length
      for (let h = 0; h < hits; h++) {
        if (h > 0 && (s.enemies[enemyIndex]?.hp ?? 0) <= 0) break // 前一段已击杀，不再补刀
        applyDamage(s, 'enemy', base, events, enemyIndex, {
          source: { side: 'player' },
        })
      }
      s.lastDamage = events
        .slice(evFrom)
        .reduce(
          (n, ev) =>
            ev.type === 'damageDealt' && ev.target === 'enemy' ? n + ev.amount + ev.blocked : n,
          0,
        )
      if (effect.perTargetStatus && tStacks > 0) {
        const after = effect.perTargetStatus.after ?? 'double'
        if (after === 'double')
          shiftStatus(s, 'enemy', enemyIndex, effect.perTargetStatus.status, tStacks, events)
        else if (after === 'clear')
          shiftStatus(s, 'enemy', enemyIndex, effect.perTargetStatus.status, -tStacks, events)
      }
      if (effect.perStack && stacks > 0) {
        delete s.player.statuses[effect.perStack.status]
        events.push({ type: 'statusRemoved', target: 'player', status: effect.perStack.status })
      }
      break
    }
    case 'multiplyStatus': {
      const cur = s.enemies[enemyIndex]?.statuses[effect.status] ?? 0
      if (cur > 0)
        shiftStatus(s, 'enemy', enemyIndex, effect.status, cur * (effect.factor - 1), events)
      break
    }
    case 'addCard':
      addCardsToPile(s, effect.cardId, effect.count, events, effect.to, 'player')
      break
    case 'penalty': {
      const n = Math.floor(effect.amount)
      if (n <= 0) break
      if (effect.stat === 'energy') addStatus(s, 'player', 0, 'energyDown', n, events)
      else if (effect.stat === 'draw') addStatus(s, 'player', 0, 'drawDown', n, events)
      else
        overdraw(
          s,
          effect.stat,
          effect.stat === 'strength' ? 'overdraft' : 'overdraftDex',
          n,
          events,
        )
      break
    }
    case 'addWound':
      addCardsToDiscard(s, WOUND, effect.count, events, 'player')
      break
    case 'exhaustWounds': {
      const pile = effect.from === 'hand' ? s.hand : s.discardPile
      const n = pile.filter(isWound).length
      if (n === 0) break
      const rest = pile.filter((c) => !isWound(c))
      pile.length = 0
      pile.push(...rest)
      for (let i = 0; i < n; i++) {
        exhaustCard(s, WOUND, events)
      }
      const total = effect.per * n
      if (effect.gain === 'block')
        applyBlock(s, 'player', calcBlock(total, s.player.statuses), events, 0, true)
      else if (effect.gain === 'gash') addStatus(s, 'enemy', enemyIndex, 'gash', total, events)
      else if (effect.gain === 'gashAll')
        s.enemies.forEach((e, i) => {
          if (isAlive(e)) addStatus(s, 'enemy', i, 'gash', total, events)
        })
      else if (effect.gain === 'damage')
        applyDamage(s, 'enemy', total, events, enemyIndex, { source: { side: 'player' } })
      else if (effect.gain === 'damageAll')
        s.enemies.forEach((e, i) => {
          if (isAlive(e)) applyDamage(s, 'enemy', total, events, i, { source: { side: 'player' } })
        })
      else drawCards(s, total, events)
      const pus = s.player.statuses.pus ?? 0
      if (pus > 0) heal(s, 'player', 0, pus * n, events)
      break
    }
    case 'exhaustStatusCard':
    case 'playTop':
      break // 由 playCard 在出牌时处理
    case 'choose':
      openChoice(s, effect.mode, effect.count, playedId)
      break
    case 'redraw': {
      const n = s.hand.length
      if (n > 0) {
        events.push({ type: 'handDiscarded', count: n })
        for (const id of s.hand) events.push({ type: 'cardDiscarded', cardId: id })
        ;(s.discarded ??= []).push(...s.hand)
        s.discardPile.push(...s.hand)
        s.hand = []
      }
      drawCards(s, n + effect.extra, events)
      break
    }
    case 'exhaustCards': {
      const match = (id: string) => {
        const rarity = s.cards[id]?.rarity
        switch (effect.kind) {
          case 'wound':
            return isWound(id)
          case 'status':
            return isWound(id) || rarity === 'status'
          case 'curse':
            return rarity === 'curse'
          case 'other':
            return !isWound(id) && rarity !== 'status' && rarity !== 'curse'
          default:
            return true
        }
      }
      const piles =
        effect.from === 'all'
          ? [s.hand, s.drawPile, s.discardPile]
          : [effect.from === 'hand' ? s.hand : effect.from === 'draw' ? s.drawPile : s.discardPile]
      let left = effect.count === undefined ? Infinity : Math.max(0, Math.floor(effect.count))
      let exhausted = 0
      for (const pile of piles) {
        if (left <= 0) break
        // 正在打出的牌已先进弃牌堆，不能把自己消耗掉
        const self = pile === s.discardPile && pile.at(-1) === playedId ? pile.length - 1 : -1
        const order = pile.map((_, k) => k).filter((k) => k !== self && match(pile[k] as string))
        const picked = (pile === s.discardPile ? order.reverse() : order).slice(0, left)
        if (picked.length === 0) continue
        left -= picked.length
        exhausted += picked.length
        const chosen = new Set(picked)
        for (const k of picked) {
          exhaustCard(s, pile[k] as string, events)
        }
        const rest = pile.filter((_, k) => !chosen.has(k))
        pile.length = 0
        pile.push(...rest)
      }
      // 衍生效果：每消耗一张结算一遍（单体目标取当前目标）
      for (let i = 0; i < exhausted; i++)
        for (const sub of effect.perCard ?? [])
          resolveEffect(s, sub, events, x, enemyIndex, playedId)
      break
    }
    case 'recycleAll': {
      // 正在打出的这张（已进消耗堆 / 弃牌堆）留在原处；裹尸布：伤口一律不动
      const self = playedId?.replace(/#g\d+$/, '')
      const keep = relicKeepsWounds(s.relics)
      const exSelf = self ? s.exhaustPile.lastIndexOf(self) : -1
      const dcSelf = self && exSelf < 0 ? s.discardPile.lastIndexOf(self) : -1
      const back: string[] = []
      const pull = (pile: string[], skip: number) =>
        pile.filter((c, i) => {
          const stay = i === skip || (keep && isWound(c))
          if (!stay) back.push(c)
          return stay
        })
      s.hand = pull(s.hand, -1)
      s.discardPile = pull(s.discardPile, dcSelf)
      s.exhaustPile = pull(s.exhaustPile, exSelf)
      const [pile, rngState] = shuffle([...s.drawPile, ...back], s.rngState)
      s.drawPile = pile
      s.rngState = rngState
      events.push({ type: 'reshuffled' })
      if (effect.topdeck && pile.length > 0) {
        const name = (id: string) => s.cards[id]?.name ?? id
        const slots = pile
          .map((_, k) => k)
          .sort((a, b) => name(pile[a]!).localeCompare(name(pile[b]!), 'zh') || a - b)
        s.pending = { kind: 'topdeck', cards: slots.map((k) => pile[k]!), slots }
      }
      break
    }
    case 'swapPiles': {
      // 弃牌堆按进入顺序翻成抽牌堆（最近弃的在最下面），不打乱顺序；
      // 对调也算洗牌：带"留住伤口"的遗物（裹尸布）时伤口留在弃牌堆
      const kept = relicKeepsWounds(s.relics) ? s.discardPile.filter(isWound) : []
      const draw = s.drawPile
      s.drawPile = kept.length ? s.discardPile.filter((c) => !isWound(c)) : s.discardPile
      s.discardPile = [...draw, ...kept]
      events.push({ type: 'reshuffled' })
      break
    }
    case 'dumpDraw':
      s.discardPile.push(...s.drawPile)
      s.drawPile = []
      break
    case 'reshuffle': {
      const all = [...s.drawPile, ...s.discardPile]
      if (all.length === 0) break
      const [pile, rngState] = shuffle(all, s.rngState)
      s.drawPile = pile
      s.discardPile = []
      s.rngState = rngState
      events.push({ type: 'reshuffled' })
      break
    }
    case 'sensoryOverload': {
      const stacks = (s.playerGeneratedStatuses ?? 0) * effect.per
      const target = s.enemies[enemyIndex]
      if (target && stacks > 0) {
        for (const status of ['gash', 'vulnerable']) {
          const room = Math.max(0, 999 - (target.statuses[status] ?? 0))
          addStatus(s, 'enemy', enemyIndex, status, Math.min(stacks, room), events)
        }
      }
      break
    }
    case 'blockByIntent': {
      const e = s.enemies[enemyIndex]
      const intent = e?.def.intents[e.intentIndex]
      if (!e || intent?.type !== 'attack') break
      const base = intent.damage + attackBonusAt(e.def, e.turns ?? 0)
      applyBlock(s, 'player', enemyAttack(base, e, s.player).damage, events, 0, true)
      break
    }
    case 'goldIfKill':
      if ((s.enemies[enemyIndex]?.hp ?? 1) <= 0) s.gold += effect.gold
      break
    case 'gainPotion': {
      const ids = Object.keys(POTION_RULES)
      const r = nextRandom(s.rngState)
      s.rngState = r[1]
      const potionId = ids[Math.floor(r[0] * ids.length)] as string
      s.newPotions = [...(s.newPotions ?? []), potionId]
      events.push({ type: 'potionGained', potionId })
      break
    }
    case 'fetch': {
      const pile = effect.from === 'draw' ? s.drawPile : s.discardPile
      // 弃牌堆从尾部（最近进入）取，抽牌堆从顶部取
      const self = effect.from === 'discard' && pile.at(-1) === playedId ? pile.length - 1 : -1
      const order = pile.map((_, k) => k).filter((k) => k !== self && !isWound(pile[k] as string))
      const picked = (effect.from === 'draw' ? order : order.reverse()).slice(0, effect.count)
      const chosen = new Set(picked)
      for (const k of picked) {
        const cardId = pile[k] as string
        s.hand.push(cardId)
        events.push({ type: 'cardDrawn', cardId })
      }
      const rest = pile.filter((_, k) => !chosen.has(k))
      pile.length = 0
      pile.push(...rest)
      break
    }
    case 'block':
      applyBlock(
        s,
        'player',
        calcBlock(effect.perX ? effect.amount * x : effect.amount, s.player.statuses),
        events,
        0,
        true,
      )
      break
    case 'applyStatus': {
      // 层数为负 = 失去这么多层（最多扣到 0，没有则什么也不发生）
      const change = (side: Side, i: number) =>
        effect.stacks < 0
          ? loseStatusStacks(s, side, i, effect.status, -effect.stacks, events)
          : addStatus(s, side, i, effect.status, effect.stacks, events)
      if (effect.to === 'self' && effect.temp && effect.stacks > 0)
        addTempStatus(s, 'player', 0, effect.status, effect.stacks, events)
      else if (effect.to === 'self') change('player', 0)
      else if (effect.to === 'target') change('enemy', enemyIndex)
      else
        s.enemies.forEach((e, i) => {
          if (isAlive(e)) change('enemy', i)
        })
      break
    }
    case 'woundStatus': {
      const stacks = countWounds(s) * effect.per
      if (effect.to === 'self') addStatus(s, 'player', 0, effect.status, stacks, events)
      else if (effect.to === 'target')
        addStatus(s, 'enemy', enemyIndex, effect.status, stacks, events)
      else
        s.enemies.forEach((e, i) => {
          if (isAlive(e)) addStatus(s, 'enemy', i, effect.status, stacks, events)
        })
      break
    }
    case 'heal':
      heal(s, 'player', 0, effect.amount, events)
      break
    case 'loseHp':
      loseHp(s, 'player', 0, effect.amount, events)
      break
    case 'lifeOverload':
      loseHp(s, 'player', 0, Math.max(0, s.player.hp - 1), events)
      applyBlock(s, 'player', Math.max(0, 999 - s.player.block), events, 0, true)
      break
    case 'mentalOverload':
      loseHp(s, 'player', 0, Math.max(0, s.player.hp - 1), events)
      s.player.maxHp = 1
      s.player.hp = Math.min(s.player.hp, 1)
      s.permanentMaxHp = 1
      break
    case 'draw':
      drawCards(s, effect.count, events)
      break
    case 'drawIfAttacks':
      if (attacksThisTurn(s) >= effect.min) drawCards(s, effect.count, events)
      break
    case 'gainEnergy':
      s.player.energy += effect.amount
      events.push({ type: 'energyGained', amount: effect.amount })
      break
  }
}
