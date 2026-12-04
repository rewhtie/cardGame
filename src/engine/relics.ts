import { addCardsToDiscard, addStatus, applyBlock, applyDamage, countWounds, drawCards, heal, isAlive, loseHp, spawnCardInstance, WOUND } from './effects'
import { enchantOf, hasGrowthMark, isForgeable, isUpgraded, rawId, resolveCards, upgradedId, withEnchant } from './enchant'
import { canEnchant } from './enchants'
import { nextRandom } from './rng'
import { sample, type Rng } from './seed'
import type { RunState } from './run'
import type { BattleState, CardDef, Effect, GameEvent } from './types'

/** 战斗中的遗物钩子：在对应时机由 battle 统一触发，遗物只声明自己关心的时机 */
export interface BattleHooks {
  onBattleStart(s: BattleState, events: GameEvent[]): void
  /** 玩家回合开始（状态结算之后、抽牌之前） */
  onTurnStart(s: BattleState, events: GameEvent[]): void
  onTurnEnd(s: BattleState, events: GameEvent[]): void
  onBattleWon(s: BattleState, events: GameEvent[]): void
  /** 完美格挡：enemyIndex 为发动攻击的敌人 */
  onPerfectBlock(s: BattleState, events: GameEvent[], enemyIndex: number): void
  /** 玩家实际恢复了生命之后 */
  onHealed(s: BattleState, events: GameEvent[]): void
  /** 一张牌的效果结算完之后 */
  onCardPlayed(s: BattleState, events: GameEvent[], card: CardDef): void
  /** 效果让玩家主动弃牌之后（换手 / 预知等；回合结束的整手弃牌不算） */
  onDiscard(s: BattleState, events: GameEvent[], cards: string[]): void
  onCardExhausted(s: BattleState, events: GameEvent[], cardId: string): void
}

/** 钩子在 (s, events) 之外的额外参数 */
type HookExtra<K extends keyof BattleHooks> =
  Parameters<BattleHooks[K]> extends [unknown, unknown, ...infer R] ? R : never

/** 获得遗物时的结算结果：cards / heal 用于界面演出 */
export interface AcquireResult {
  run: RunState
  cards?: { from: string; to: string }[]
  /** 从牌组里移除的牌（播放删牌动画） */
  removed?: string[]
  heal?: number
}

/** 遗物获得时的选牌规则：选 count 张满足 eligible 的牌，每张牌经 apply 变成新牌 id */
export interface PickSpec {
  /** 选牌界面的提示文案 */
  hint: string
  count: number
  eligible(cardId: string, cards: Readonly<Record<string, CardDef>>): boolean
  apply(cardId: string): string
  /** 选中的牌从牌组移除（apply 不再使用），之后交给 afterRemove 记下 */
  remove?: boolean
  afterRemove?(run: RunState, removed: string[]): RunState
}

export interface RelicRule extends Partial<BattleHooks> {
  /** 在遗物图标右下角显示 relicState 里的计数 */
  showCounter?: boolean
  /** 已用完：遗物栏置灰，效果不再触发 */
  spent?(relicState: Readonly<Record<string, number>>): boolean
  /** 最大能量加成 */
  maxEnergy?: number
  /** 药水栏位加成 */
  potionSlots?: number
  /** 洗牌时弃牌堆里的伤口留在原处，不进抽牌堆 */
  keepWounds?: boolean
  /** 获得时需要玩家先选牌（选完才获得）；无法让玩家选时（作弊发放等）由 onAcquire 随机选 */
  pick?: PickSpec
  /** 改写出牌时即将结算的效果（如伤害翻倍） */
  modifyEffect?(s: BattleState, card: CardDef, effect: Effect): Effect
  /** 获得时的一次性结算 */
  onAcquire?(run: RunState, rng: Rng): AcquireResult
  /** 获得之后，加入牌组的该种类的牌自动升级（不回头改已有的牌） */
  upgradeOnAdd?: CardDef['kind']
}

/** 遗物的计数 / 标记存放处：BattleState.relicState[id] */
const getState = (s: BattleState, id: string) => s.relicState[id] ?? 0

/** 每场战斗一次的标记：relicState 跨战斗保留，所以战斗开始时清掉 */
const resetFlag = (s: BattleState, id: string) => {
  s.relicState = { ...s.relicState, [id]: 0 }
}
const markFlag = (s: BattleState, id: string) => {
  if (!getState(s, id)) s.relicState = { ...s.relicState, [id]: 1 }
}

/** 计数 +1；到达 every 时清零并返回 true */
function tickCounter(s: BattleState, id: string, every: number): boolean {
  const n = getState(s, id) + 1
  const fire = n >= every
  s.relicState = { ...s.relicState, [id]: fire ? 0 : n }
  return fire
}

const PEN_NIB_EVERY = 10
const CLOAK_EVERY = 10
const WHETSTONE_CARDS = 2
const WAR_PAINT_CARDS = 2

/** 获得时随机升级牌组里 count 张指定种类、尚未升级的牌 */
function upgradeRandomCards(kind: CardDef['kind'], count: number): NonNullable<RelicRule['onAcquire']> {
  return (run, rng) => {
    const idx = run.content.deck
      .map((_, i) => i)
      .filter((i) => {
        const c = run.content.deck[i] as string
        return !isUpgraded(c) && run.content.cards[rawId(c)]?.kind === kind
      })
    const picked = new Set(sample(idx, count, rng))
    const cards: { from: string; to: string }[] = []
    const deck = run.content.deck.map((c, i) => {
      if (!picked.has(i)) return c
      cards.push({ from: c, to: upgradedId(c) })
      return upgradedId(c)
    })
    return { run: { ...run, content: { ...run.content, deck } }, cards }
  }
}
const STRAWBERRY_HP = 7
export const ANCESTOR_HEART_HP = 25
export const SOUL_FORGE_CARDS = 4
/** 启蒙卷轴：relicState 记已用掉的卡牌奖励组数，满 SCROLL_REWARDS 置灰 */
export const SCROLL_ID = 'enlightenScroll'
export const SCROLL_REWARDS = 2

/** 灵魂熔炉：获得时随机升级牌组里 count 张可锻造的牌（不限种类） */
function upgradeAnyCards(count: number): NonNullable<RelicRule['onAcquire']> {
  return (run, rng) => {
    const idx = run.content.deck
      .map((_, i) => i)
      .filter((i) => isForgeable(run.content.cards, run.content.deck[i] as string))
    const picked = new Set(sample(idx, count, rng))
    const cards: { from: string; to: string }[] = []
    const deck = run.content.deck.map((c, i) => {
      if (!picked.has(i)) return c
      cards.push({ from: c, to: upgradedId(c) })
      return upgradedId(c)
    })
    return { run: { ...run, content: { ...run.content, deck } }, cards }
  }
}


/** 三相圣物事件专属：攻击 / 技能 / 能力各一件，不进普通遗物池 */
export const EVENT_RELIC_IDS = ['killingDoll', 'chaosRing', 'stigma']

/** 路标：relicState.signpost = 1 表示已经揭示过一次 ? 事件 */
export const SIGNPOST_ID = 'signpost'

/** 圣痕：被献祭的能力牌 id 存在 RunState.stigmaCard，开战时传进战斗 */
export const STIGMA_ID = 'stigma'

/** 树枝：relicState.branch 未用 → 第一次休息时发动后用完置灰 */
export const BRANCH_ID = 'branch'
export const BRANCH_SPENT = 2
export const BRANCH_MAX_HP = 5
const woundsIn = (pile: readonly string[]) => pile.filter((c) => c === WOUND).length

const withGold = (amount: number) => (run: RunState) => ({
  run: { ...run, gold: run.gold + amount },
})

/** 牌组中满足 spec 的牌的下标 */
const eligibleIndices = (run: RunState, spec: PickSpec) =>
  run.content.deck.flatMap((c, i) => (spec.eligible(c, run.content.cards) ? [i] : []))

/** 该牌当前的样子（含锻造 / 附魔）；可附魔只看这个 */
const canEnchantId = (cards: Readonly<Record<string, CardDef>>, id: string, enchant: string) => {
  const def = resolveCards(cards, [id])[id]
  return !!def && canEnchant(def, enchant)
}

/** 实际需要选的张数：可选牌不足时选全部 */
const pickCount = (run: RunState, spec: PickSpec) =>
  Math.min(spec.count, eligibleIndices(run, spec).length)

/** 该遗物此刻是否需要玩家选牌：有选牌规则且牌组里有可选的牌 */
export function relicNeedsPick(run: RunState, id: string): boolean {
  const spec = RELIC_RULES[id]?.pick
  return !!spec && pickCount(run, spec) > 0
}

/** 鲁班锁：回合数跨战斗累计（可溢出），≥ LUBAN_TURNS 时战斗胜利可移除 1 张牌，移除后扣 LUBAN_TURNS */
export const LUBAN_ID = 'lubanLock'
export const LUBAN_TURNS = 20
/** 未知芯片：开战从 CHIP_CHOICES 张无色牌里选 1 张，本场免费，战后可加入牌组 */
export const CHIP_ID = 'unknownChip'
const CHIP_CHOICES = 3

/** 圣之刻 / 暗之刻：带成长标识（含熟练）或带附魔的牌 */
export const isCarved = (card: CardDef) => hasGrowthMark(card) || !!enchantOf(card.id)
export const HOLY_CARVING_ID = 'holyCarving'
export const DARK_CARVING_ID = 'darkCarving'
const HOLY_CARVING_DAMAGE = 6

/** 选牌界面用的规则 */
/** 武器库：战斗胜利后的奖励选牌（升级 1 张攻击牌）；不是获得遗物时的选牌，单独登记 */
export const REWARD_PICKS: Readonly<Record<string, PickSpec>> = {
  armory: {
    hint: '选择 1 张攻击牌升级',
    count: 1,
    eligible: (c, cards) => isForgeable(cards, c) && cards[rawId(c)]?.kind === 'attack',
    apply: upgradedId,
  },
  [LUBAN_ID]: {
    hint: '选择 1 张牌从牌组移除',
    count: 1,
    eligible: () => true,
    apply: (c) => c,
    remove: true,
    afterRemove: (run) => ({
      ...run,
      relicState: { ...run.relicState, [LUBAN_ID]: Math.max(0, (run.relicState?.[LUBAN_ID] ?? 0) - LUBAN_TURNS) },
    }),
  },
}

/** reward 为 true 时取战斗奖励的选牌规则（REWARD_PICKS），否则取遗物获得时的 */
export const relicPickSpec = (id: string, reward = false) =>
  reward ? REWARD_PICKS[id] : RELIC_RULES[id]?.pick

/** 牌组里是否有可供该奖励选牌的牌 */
export const rewardPickAvailable = (run: RunState, id: string) => {
  const spec = REWARD_PICKS[id]
  return !!spec && eligibleIndices(run, spec).length > 0
}

/** 玩家选完牌后结算该遗物（含 onAcquire 以外的变换）；选择不合法返回 undefined */
export function resolveRelicPick(
  run: RunState,
  id: string,
  indices: number[],
  reward = false,
): AcquireResult | undefined {
  const spec = relicPickSpec(id, reward)
  if (!spec) return undefined
  const eligible = eligibleIndices(run, spec)
  if (
    new Set(indices).size !== indices.length ||
    indices.length !== pickCount(run, spec) ||
    !indices.every((i) => eligible.includes(i))
  ) {
    return undefined
  }
  return applyPick(run, spec, indices)
}

/** 把选中的牌（牌组下标）按 spec 变换 */
function applyPick(run: RunState, spec: PickSpec, indices: number[]): AcquireResult {
  const picked = new Set(indices)
  if (spec.remove) {
    const removed = indices.map((i) => run.content.deck[i]!)
    const next = { ...run, content: { ...run.content, deck: run.content.deck.filter((_, i) => !picked.has(i)) } }
    return { run: spec.afterRemove?.(next, removed) ?? next, removed }
  }
  const cards: { from: string; to: string }[] = []
  const deck = run.content.deck.map((c, i) => {
    if (!picked.has(i)) return c
    const to = spec.apply(c)
    cards.push({ from: c, to })
    return to
  })
  return { run: { ...run, content: { ...run.content, deck } }, cards }
}

/** 需要选牌的遗物：界面选牌；不能选时随机选 */
function pickRelic(spec: PickSpec): RelicRule {
  return {
    pick: spec,
    onAcquire: (run, rng) =>
      applyPick(run, spec, sample(eligibleIndices(run, spec), spec.count, rng)),
  }
}

/**
 * 遗物的规则。名称、图标、文案等展示信息在 data/items.ts。
 * 同一遗物持有多个时，战斗钩子只触发一次。
 */
export const RELIC_RULES: Readonly<Record<string, RelicRule>> = {
  // 圣痕：献祭一张能力牌，每场战斗开始时结算它的效果（具体结算在 createBattle）
  [STIGMA_ID]: pickRelic({
    hint: '选择 1 张能力牌移出牌组，圣痕将获得它的效果',
    count: 1,
    eligible: (c, cards) => cards[rawId(c)]?.kind === 'power',
    apply: (c) => c,
    remove: true,
    afterRemove: (run, [card]) => (card ? { ...run, stigmaCard: card } : run),
  }),
  spiritJade: {
    onCardExhausted: (s, events) => {
      s.enemies.forEach((e, i) => {
        if (isAlive(e)) applyDamage(s, 'enemy', 1, events, i)
      })
    },
  },
  burningBlood: { onBattleWon: (s, ev) => heal(s, 'player', 0, 6, ev) },
  meatOnBone: {
    onBattleWon: (s, ev) => {
      if (s.player.hp <= s.player.maxHp / 2) heal(s, 'player', 0, 12, ev)
    },
  },
  bloodVial: { onBattleStart: (s, ev) => heal(s, 'player', 0, 2, ev) },
  bronzeScale: { onBattleStart: (s, ev) => addStatus(s, 'player', 0, 'thorns', 3, ev) },
  vajra: { onBattleStart: (s, ev) => addStatus(s, 'player', 0, 'strength', 1, ev) },
  smoothStone: { onBattleStart: (s, ev) => addStatus(s, 'player', 0, 'dexterity', 1, ev) },
  energyCrystal: { maxEnergy: 1 },
  anchor: {
    onTurnStart: (s, ev) => {
      if (s.turn === 1) applyBlock(s, 'player', 10, ev)
    },
  },
  lantern: {
    onTurnStart: (s, ev) => {
      if (s.turn === 1) gainEnergy(s, 1, ev)
    },
  },
  // 开心花：每 3 个回合获得 1 点能量，回合数跨战斗累计
  happyFlower: {
    showCounter: true,
    onTurnStart: (s, ev) => {
      if (tickCounter(s, 'happyFlower', 3)) gainEnergy(s, 1, ev)
    },
  },
  preparedBag: {
    onTurnStart: (s, ev) => {
      if (s.turn === 1) drawCards(s, 2, ev)
    },
  },
  orichalcum: {
    onTurnEnd: (s, ev) => {
      if (s.player.block === 0) applyBlock(s, 'player', 6, ev)
    },
  },
  roundShield: {
    onPerfectBlock: (s, ev, enemyIndex) => addStatus(s, 'enemy', enemyIndex, 'vulnerable', 1, ev),
  },
  // 每打出 10 张攻击牌，下一张攻击牌伤害翻倍；翻倍的那张不计数
  penNib: {
    showCounter: true,
    modifyEffect: (s, card, effect) =>
      card.kind === 'attack' && effect.type === 'damage' && getState(s, 'penNib') >= PEN_NIB_EVERY
        ? { ...effect, amount: effect.amount * 2 }
        : effect,
    onCardPlayed: (s, _ev, card) => {
      if (card.kind !== 'attack') return
      const n = getState(s, 'penNib')
      s.relicState = { ...s.relicState, penNib: n >= PEN_NIB_EVERY ? 0 : n + 1 }
    },
  },
  // 寄生之种：开战给所有敌人 3 层寄生种子
  parasiteSeed: {
    onBattleStart: (s, ev) =>
      s.enemies.forEach((e, i) => {
        if (isAlive(e)) addStatus(s, 'enemy', i, 'parasite', 3, ev)
      }),
  },
  // 剑心：每回合打出第三张攻击牌时获得 1 层剑意（回合计数在 BattleState，不跨战斗）
  swordHeart: {
    onCardPlayed: (s, ev, card) => {
      if (card.kind !== 'attack') return
      // 万剑冢：触发阈值改为第 2 张
      if (s.turnAttacks === (s.relics.includes('bladeTomb') ? 2 : 3)) addStatus(s, 'player', 0, 'swordIntent', 1, ev)
    },
  },
  // 饮血剑：每回合开始获得 1 层汲血（汲血回合结束清空）
  bloodBlade: {
    onTurnStart: (s, ev) => addStatus(s, 'player', 0, 'bloodDrain', 1, ev),
  },
  // 霜剑：战斗开始时，所有敌人获得 5 层冰霜（冰霜回合结束清空，所以只管第一回合）
  frostBlade: {
    onBattleStart: (s, ev) =>
      s.enemies.forEach((e, i) => {
        if (isAlive(e)) addStatus(s, 'enemy', i, 'frost', 5, ev)
      }),
  },
  // 雷剑：每场战斗第一回合开始，获得 2 层感电
  thunderBlade: {
    onTurnStart: (s, ev) => {
      if (s.turn === 1) addStatus(s, 'player', 0, 'shock', 2, ev)
    },
  },
  // 炎剑：战斗开始时，所有敌人获得 3 层灼伤
  flameBlade: {
    onBattleStart: (s, ev) =>
      s.enemies.forEach((e, i) => {
        if (isAlive(e)) addStatus(s, 'enemy', i, 'burn', 3, ev)
      }),
  },
  // 毒剑：每回合开始，已经中毒的敌人额外获得 1 层中毒
  venomBlade2: {
    onTurnStart: (s, ev) =>
      s.enemies.forEach((e, i) => {
        if (isAlive(e) && (e.statuses.poison ?? 0) > 0) addStatus(s, 'enemy', i, 'poison', 1, ev)
      }),
  },
  // 剑鞘：每回合第一次打出技能牌，获得 3 点活力（回合内技能牌数由 turnSkills 计）
  scabbard: {
    onCardPlayed: (s, ev, card) => {
      if (card.kind !== 'skill' || s.turnSkills !== 1) return
      addStatus(s, 'player', 0, 'vigor', 3, ev)
    },
  },
  // 王国公章：获得时选一张牌附上「固有」：第一回合必定抽上手
  kingdomSeal: pickRelic({
    hint: '选择一张牌附魔「固有」：每场战斗第一回合必定抽上手',
    count: 1,
    eligible: (c, cards) => canEnchantId(cards, c, 'innate'),
    apply: (c) => withEnchant(c, 'innate'),
  }),
  // 万剑冢（Boss）：最大能量 -1；剑心改为第 2 张攻击牌触发（见 swordHeart）
  bladeTomb: { maxEnergy: -1 },
  // 蜕变：带成长的攻击牌斩杀敌人时，该牌成长层数额外 +2（结算在 battle.ts 的 playCard，需要拿到牌实例 id）
  metamorphosis: {},
  // 无间（Boss）：每回合开始获得 1 层剑意，回合结束失去全部剑意
  nothingBetween: {
    onTurnStart: (s, ev) => addStatus(s, 'player', 0, 'swordIntent', 1, ev),
    onTurnEnd: (s, ev) => {
      if ((s.player.statuses.swordIntent ?? 0) <= 0) return
      delete s.player.statuses.swordIntent
      ev.push({ type: 'statusRemoved', target: 'player', status: 'swordIntent' })
    },
  },
  // 剑谱：战斗开始获得 1 点力量；剑击永远给剑流且不受 1 层上限（见 swordSaint.afterPlay）
  swordManual: {
    onBattleStart: (s, ev) => addStatus(s, 'player', 0, 'strength', 1, ev),
  },
  // 包扎：每次恢复生命，把一张伤口置入弃牌堆
  bandaging: {
    onHealed: (s, ev) => addCardsToDiscard(s, WOUND, 1, ev, 'player'),
  },
  // 勇士头巾（战士）：战斗开始获得 8 点活力
  valiantHood: { onBattleStart: (s, ev) => addStatus(s, 'player', 0, 'vigor', 8, ev) },
  // 勇者徽章（剑圣）：一回合内打出第 3 张攻击牌时，获得 8 点活力
  braveBadge: {
    onCardPlayed: (s, ev, card) => {
      if (card.kind === 'attack' && s.turnAttacks === 3) addStatus(s, 'player', 0, 'vigor', 3, ev)
    },
  },
  // 遗弃徽章（鸦嘴）：每回合第一次弃牌时，可以把弃掉的牌（多张时选一张）放回手牌
  abandonBadge: {
    onDiscard: (s, _ev, cards) => {
      if (s.turnDiscarded || s.pending) return
      const back = cards.filter((id) => s.discardPile.includes(id))
      if (back.length === 0) return
      s.turnDiscarded = true
      s.pending = { kind: 'recover', cards: back }
    },
  },
  // 鸦嘴医生专属
  // 毒囊：战斗开始时给予所有敌人 6 层中毒
  toxinSac: {
    onBattleStart: (s, ev) =>
      s.enemies.forEach((e, i) => {
        if (isAlive(e)) addStatus(s, 'enemy', i, 'poison', 6, ev)
      }),
  },
  // 解剖刀：第一回合额外抽 2 张牌，并将 1 张伤口置入弃牌堆
  scalpel: {
    onTurnStart: (s, ev) => {
      if (s.turn !== 1) return
      addCardsToDiscard(s, WOUND, 1, ev, 'player')
      drawCards(s, 2, ev)
    },
  },
  // 病历簿：战斗胜利时，三个牌堆里每有 5 张伤口，恢复 2 点生命
  caseFile: {
    onBattleWon: (s, ev) => {
      const n = Math.floor(countWounds(s) / 5)
      if (n > 0) heal(s, 'player', 0, n * 2, ev)
    },
  },
  // 骨灰罐：回合结束时，弃牌堆每有 3 张伤口，获得 2 点格挡
  boneUrn: {
    onTurnEnd: (s, ev) => {
      const n = Math.floor(woundsIn(s.discardPile) / 3)
      if (n > 0) applyBlock(s, 'player', n * 2, ev)
    },
  },
  // 渡鸦面具：每回合额外获得 1 点能量；每个回合开始时将 2 张伤口置入弃牌堆
  ravenMask: {
    maxEnergy: 1,
    onTurnStart: (s, ev) => addCardsToDiscard(s, WOUND, 2, ev, 'player'),
  },
  // 裹尸布：伤口留在弃牌堆（洗牌时不进抽牌堆）
  shroud: { keepWounds: true },
  // 香囊：每当恢复生命，获得 2 点格挡
  herbalSachet: { onHealed: (s, ev) => applyBlock(s, 'player', 2, ev) },
  // 疫苗：战斗开始时获得 2 层再生，并将 1 张伤口置入弃牌堆
  vaccine: {
    onBattleStart: (s, ev) => {
      addStatus(s, 'player', 0, 'regen', 2, ev)
      addCardsToDiscard(s, WOUND, 1, ev, 'player')
    },
  },
  // 培养皿：每打出一张能力牌，给予所有敌人 8 层中毒
  petriDish: {
    onCardPlayed: (s, ev, card) => {
      if (card.kind !== 'power') return
      s.enemies.forEach((e, i) => {
        if (isAlive(e)) addStatus(s, 'enemy', i, 'poison', 8, ev)
      })
    },
  },
  // 瘟疫之钟：每 3 个回合，给予所有敌人 3 层中毒，回合数跨战斗累计
  plagueBell: {
    showCounter: true,
    onTurnStart: (s, ev) => {
      if (!tickCounter(s, 'plagueBell', 3)) return
      s.enemies.forEach((e, i) => {
        if (isAlive(e)) addStatus(s, 'enemy', i, 'poison', 3, ev)
      })
    },
  },
  // 手术包：每打出 5 张牌，恢复 1 点生命，计数跨战斗累计
  surgicalKit: {
    showCounter: true,
    onCardPlayed: (s, ev) => {
      if (tickCounter(s, 'surgicalKit', 5)) heal(s, 'player', 0, 1, ev)
    },
  },
  // 药箱：药水栏位 +2
  medicineChest: { potionSlots: 2 },
  // 病榻护符：回合结束时若生命不高于一半，恢复 3 点生命
  sickbedAmulet: {
    onTurnEnd: (s, ev) => {
      if (s.player.hp <= s.player.maxHp / 2) heal(s, 'player', 0, 3, ev)
    },
  },
  ancientCoin: { onAcquire: withGold(300) },
  goldPouch: { onAcquire: withGold(150) },
  strawberry: {
    onAcquire: (run) => ({
      run: {
        ...run,
        player: { hp: run.player.hp + STRAWBERRY_HP, maxHp: run.player.maxHp + STRAWBERRY_HP },
      },
      heal: STRAWBERRY_HP,
    }),
  },
  potionBelt: { potionSlots: 2 },
  // 先古三：启蒙卷轴 / 先祖之心 / 灵魂熔炉
  // 启蒙卷轴：接下来 2 组卡牌奖励全部升级（结算在 run.ts 的战斗奖励），用完置灰
  enlightenScroll: {
    showCounter: true,
    spent: (st) => (st[SCROLL_ID] ?? 0) >= SCROLL_REWARDS,
  },
  // 二阶段先古三：炼金箱（结算在 run.ts 的 startBattle）
  alchemyChest: {},
  // 武器库：打出的攻击牌本场升级，只升级打出的那一张（攻击牌按实例编号，见 createBattle）；战斗奖励多一项升级攻击牌（见 run.ts 的 generateRewards）
  armory: {
    onCardPlayed: (s, _ev, card) => {
      if (card.kind !== 'attack' || isUpgraded(card.id)) return
      const cur = s.cards[card.id]
      if (!cur || cur.name.endsWith('+')) return
      const raw = rawId(card.id)
      if (!isForgeable(s.cards, raw)) return
      const up = resolveCards(s.cards, [upgradedId(card.id)])[upgradedId(card.id)]
      // 未知芯片的免费牌升级后仍然免费
      const keepFree = s.chipCard?.instance === card.id && cur.cost === 0
      if (up) s.cards = { ...s.cards, [card.id]: { ...up, id: card.id, ...(keepFree && { cost: 0 }) } }
    },
  },
  // 杂货店：回合开始时从奖励卡池随机 1 张加入手牌，第一次打出费用为 0（恢复见 battle.ts 的 freeOnce）
  groceryStore: {
    onTurnStart: (s, ev) => {
      const pool = (s.discoverPool ?? []).filter((id) => s.cards[id])
      if (!pool.length) return
      const r = nextRandom(s.rngState)
      s.rngState = r[1]
      const base = pool[Math.floor(r[0] * pool.length)]!
      const free = s.cards[base]!.cost !== 'X'
      const id = spawnCardInstance(s, base, 'm', free ? { cost: 0 } : {})
      if (free) s.freeOnce = [...(s.freeOnce ?? []), id]
      s.hand.push(id)
      ev.push({ type: 'cardAdded', cardId: id, count: 1, to: 'hand' })
    },
  },
  // 贤者水晶：药水效果翻 3 倍（见 battle.ts 的 usePotion、run.ts 的战斗外回血）
  sageCrystal: {},
  ancestorHeart: {
    onAcquire: (run) => ({
      run: {
        ...run,
        player: { hp: run.player.hp + ANCESTOR_HEART_HP, maxHp: run.player.maxHp + ANCESTOR_HEART_HP },
      },
      heal: ANCESTOR_HEART_HP,
    }),
  },
  soulForge: { onAcquire: upgradeAnyCards(SOUL_FORGE_CARDS) },
  whetstone: { onAcquire: upgradeRandomCards('attack', WHETSTONE_CARDS) },
  // 战争涂料：获得时升级牌组中的 2 张技能牌
  warPaint: { onAcquire: upgradeRandomCards('skill', WAR_PAINT_CARDS) },
  // 三个蛋：获得之后加入牌组的对应种类的牌自动升级（见 cardOnAdd）
  toxicEgg: { upgradeOnAdd: 'skill' },
  moltenEgg: { upgradeOnAdd: 'attack' },
  frozenEgg: { upgradeOnAdd: 'power' },
  // 弹珠袋：战斗开始时，所有敌人获得 1 层易伤
  marbleBag: {
    onBattleStart: (s, ev) =>
      s.enemies.forEach((e, i) => {
        if (isAlive(e)) addStatus(s, 'enemy', i, 'vulnerable', 1, ev)
      }),
  },
  // 手里剑：每回合打出第 3 张攻击牌时，获得 1 点力量
  shuriken: {
    onCardPlayed: (s, ev, card) => {
      if (card.kind === 'attack' && s.turnAttacks === 3) addStatus(s, 'player', 0, 'strength', 1, ev)
    },
  },
  // 华丽折扇：每回合打出第 3 张攻击牌时，获得 4 点格挡
  ornateFan: {
    onCardPlayed: (s, ev, card) => {
      if (card.kind === 'attack' && s.turnAttacks === 3) applyBlock(s, 'player', 4, ev)
    },
  },
  // 号角扣：每场战斗第 2 回合开始时，获得 14 点格挡
  hornCleat: {
    onTurnStart: (s, ev) => {
      if (s.turn === 2) applyBlock(s, 'player', 14, ev)
    },
  },
  // 水银沙漏：每个回合开始时，对所有敌人造成 3 点伤害（无来源，不吃力量加成）
  mercuryHourglass: {
    onTurnStart: (s, ev) =>
      s.enemies.forEach((e, i) => {
        if (isAlive(e)) applyDamage(s, 'enemy', 3, ev, i)
      }),
  },
  // 火把：每个回合开始时，给予所有敌人 8 层灼伤
  torch: {
    onTurnStart: (s, ev) =>
      s.enemies.forEach((e, i) => {
        if (isAlive(e)) addStatus(s, 'enemy', i, 'burn', 8, ev)
      }),
  },
  // 幸运护符：问号节点不会抽到含战斗的事件（见 event.ts 的 pickEvent）
  luckyCharm: {},
  multiTool: {},
  // 路标：揭示一次 ? 节点的事件后置灰（见 run.ts 的 revealEvents）
  [SIGNPOST_ID]: { spent: (st) => !!st[SIGNPOST_ID] },
  // 杀戮人偶：每场战斗第一张攻击牌重放 1 次并消耗（结算在 battle/play.ts 的 takeDoubleSpear；标记战斗开始时清掉）
  killingDoll: { onBattleStart: (s) => resetFlag(s, 'killingDoll') },
  // 混沌之戒：每场战斗打出的第一张技能牌，抽牌堆里同名的牌全部自动打出（结算在 battle/play.ts 的 playSameName）
  chaosRing: { onBattleStart: (s) => resetFlag(s, 'chaosRing') },
  // 二重长矛：每场战斗打出的第一张攻击牌重放 2 次并消耗（结算在 battle.ts 的 playCard；relicState 标记本场已用）
  doubleSpear: {
    onBattleStart: (s) => {
      s.relicState = { ...s.relicState, doubleSpear: 0 }
    },
  },
  // 羽毛扫：X 费用的牌 X 额外 +3（见 battle.ts 的 relicXBonus）
  featherDuster: {},
  // 战士专属
  // 重甲：每场战斗第一张带格挡的牌，格挡数值翻倍（翻倍基数，敏捷照常加在后面，与钢笔尖同规则）
  heavyArmor: {
    onBattleStart: (s) => resetFlag(s, 'heavyArmor'),
    modifyEffect: (s, _card, effect) =>
      effect.type === 'block' && !getState(s, 'heavyArmor') ? { ...effect, amount: effect.amount * 2 } : effect,
    onCardPlayed: (s, _ev, card) => {
      if (card.effects.some((e) => e.type === 'block')) markFlag(s, 'heavyArmor')
    },
  },
  // 轻甲：每场战斗第一张攻击牌伤害翻倍（同钢笔尖：翻倍基数，力量加在后面；卡面预览同步显示）
  lightArmor: {
    onBattleStart: (s) => resetFlag(s, 'lightArmor'),
    modifyEffect: (s, card, effect) =>
      card.kind === 'attack' && effect.type === 'damage' && !getState(s, 'lightArmor')
        ? { ...effect, amount: effect.amount * 2 }
        : effect,
    onCardPlayed: (s, _ev, card) => {
      if (card.kind === 'attack') markFlag(s, 'lightArmor')
    },
  },
  // 披风：每打出 10 张技能牌，下一张技能牌格挡翻倍；翻倍的那张不计数（同钢笔尖，计数跨战斗累计）
  cloak: {
    showCounter: true,
    modifyEffect: (s, card, effect) =>
      card.kind === 'skill' && effect.type === 'block' && getState(s, 'cloak') >= CLOAK_EVERY
        ? { ...effect, amount: effect.amount * 2 }
        : effect,
    onCardPlayed: (s, _ev, card) => {
      if (card.kind !== 'skill') return
      const n = getState(s, 'cloak')
      s.relicState = { ...s.relicState, cloak: n >= CLOAK_EVERY ? 0 : n + 1 }
    },
  },
  // 长枪：战斗开始时，所有敌人获得 2 层脆弱
  longSpear: {
    onBattleStart: (s, ev) =>
      s.enemies.forEach((e, i) => {
        if (isAlive(e)) addStatus(s, 'enemy', i, 'frail', 2, ev)
      }),
  },
  // 器皿：战斗开始时失去 2 点生命，获得 3 层再生
  vessel: {
    onBattleStart: (s, ev) => {
      loseHp(s, 'player', 0, 2, ev)
      addStatus(s, 'player', 0, 'regen', 3, ev)
    },
  },
  // 计数与结算在 effects.ts 的 applyDamage / applyBlock 里（需要拿到实际伤害与格挡数值）
  legendVest: { showCounter: true },
  // 鲁班锁：每回合开始计数 +1，不设上限可溢出积攒；计数 ≥ 20 时战斗胜利奖励多一项移除牌（见 run.ts 的 continueRun），移除后扣 20
  [LUBAN_ID]: {
    showCounter: true,
    onTurnStart: (s) => {
      s.relicState = { ...s.relicState, [LUBAN_ID]: getState(s, LUBAN_ID) + 1 }
    },
  },
  // 未知芯片：开战从无色牌中 3 选 1，选中的牌本场费用为 0 并加入手牌（结算在 battle.ts 的 resolvePending）；
  // 战斗胜利时奖励多一项把这张牌加入牌组（见 run.ts 的 continueRun）
  [CHIP_ID]: {
    onBattleStart: (s) => {
      const pool = (s.chipPool ?? []).filter((id) => s.cards[id])
      const options: string[] = []
      while (options.length < CHIP_CHOICES && pool.length > 0) {
        const r = nextRandom(s.rngState)
        s.rngState = r[1]
        options.push(pool.splice(Math.floor(r[0] * pool.length), 1)[0]!)
      }
      if (options.length > 0) s.pending = { kind: 'chip', options }
    },
  },
  // 圣之刻：带成长 / 附魔的攻击牌，每段伤害基数 +6（力量等加成算在后面；卡面预览同步显示）
  [HOLY_CARVING_ID]: {
    modifyEffect: (_s, card, effect) =>
      card.kind === 'attack' && effect.type === 'damage' && isCarved(card)
        ? { ...effect, amount: effect.amount + HOLY_CARVING_DAMAGE }
        : effect,
  },
  // 暗之刻：带成长 / 附魔的技能牌额外重放 1 次（结算在 battle.ts 的 takeDoubleSpear）
  [DARK_CARVING_ID]: {},
  // 树枝：第一次休息时最大生命提升后用完（见 run.ts 的 rest）；不进奖池
  branch: { spent: (st) => st[BRANCH_ID] === BRANCH_SPENT },
  trainingGuide: pickRelic({
    hint: '选择一张牌附魔「增量」：每打出一次，卡面数值 +5，仅本场战斗生效',
    count: 1,
    eligible: (c, cards) => canEnchantId(cards, c, 'grow'),
    apply: (c) => withEnchant(c, 'grow'),
  }),
}

function gainEnergy(s: BattleState, amount: number, events: GameEvent[]) {
  s.player.energy += amount
  events.push({ type: 'energyGained', amount })
}

/** 去重后的持有遗物规则，保持获得顺序 */
function activeRules(relics: readonly string[]): RelicRule[] {
  return [...new Set(relics)].flatMap((id) => RELIC_RULES[id] ?? [])
}

/** 触发所有持有遗物的某个战斗钩子 */
export function fireRelics<K extends keyof BattleHooks>(
  s: BattleState,
  hook: K,
  events: GameEvent[],
  ...extra: HookExtra<K>
) {
  for (const rule of activeRules(s.relics)) {
    ;(rule[hook] as ((...a: unknown[]) => void) | undefined)?.(s, events, ...extra)
  }
}

/** 牌加入牌组前的改写：持有对应种类的"蛋"时自动升级；已升级、诅咒、状态牌保持原样 */
export function cardOnAdd(run: RunState, id: string): string {
  const def = run.content.cards[rawId(id)]
  if (!def || !isForgeable(run.content.cards, id)) return id
  return activeRules(run.relics).some((r) => r.upgradeOnAdd === def.kind) ? upgradedId(id) : id
}

/** 依次让持有遗物改写即将结算的效果 */
export function modifyEffect(s: BattleState, card: CardDef, effect: Effect): Effect {
  return activeRules(s.relics).reduce((e, r) => r.modifyEffect?.(s, card, e) ?? e, effect)
}

const sum = (relics: readonly string[], key: 'maxEnergy' | 'potionSlots') =>
  activeRules(relics).reduce((n, r) => n + (r[key] ?? 0), 0)

export const relicMaxEnergy = (relics: readonly string[]) => sum(relics, 'maxEnergy')
export const relicKeepsWounds = (relics: readonly string[]) =>
  activeRules(relics).some((r) => r.keepWounds)
export const relicPotionSlots = (relics: readonly string[]) => sum(relics, 'potionSlots')

export const relicSpent = (id: string, relicState: Readonly<Record<string, number>>) =>
  !!RELIC_RULES[id]?.spent?.(relicState)

/** 遗物图标右下角的计数；不显示计数的遗物返回 undefined */
export function relicCounter(id: string, relicState: Readonly<Record<string, number>>) {
  return RELIC_RULES[id]?.showCounter ? (relicState[id] ?? 0) : undefined
}
