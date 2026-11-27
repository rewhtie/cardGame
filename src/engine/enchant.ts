import { applyEnchant, canEnchant } from './enchants'
import type { CardDef, Effect } from './types'

/**
 * 附魔后缀：strike@grow 表示这张牌带「增量」附魔（名字见 enchants.ts）。
 * id 规范顺序：基础id + 可选 + + 可选 @名 + 可选 ~N；战斗实例 id 再加 #下标。
 * 注意：卡牌名后加 + 是火堆升级的样式，附魔只在卡面显示宝石标识。
 */
export const ENCHANT_MARK = '@'
const ENCHANT_RE = /@[A-Za-z]+/

/** 火堆锻造后的卡牌 id = 原卡 id + 此后缀，例如 strike+；与附魔可叠加（strike+@grow） */
export const UPGRADE_SUFFIX = '+'

/** 进化进度后缀：strike~7 表示这张牌已打出 7 次。 */
export const PROGRESS_SUFFIX = '~'

const stripInstance = (id: string) => id.split('#')[0] as string
const PROGRESS_RE = /~\d+$/
const stripProgress = (id: string) => stripInstance(id).replace(PROGRESS_RE, '')
const stripEnchant = (id: string) => stripProgress(id).replace(ENCHANT_RE, '')
export const isUpgraded = (id: string) => stripEnchant(id).endsWith(UPGRADE_SUFFIX)

/** 这张牌带的附魔名（无则 undefined） */
export const enchantOf = (id: string): string | undefined =>
  stripProgress(id).match(ENCHANT_RE)?.[0].slice(1)

/** 把 id 拆成"标记部分"和"~N / #下标 尾巴"，插入新标记时放在尾巴之前 */
const splitTail = (id: string): [string, string] => {
  const i = id.search(/[~#]/)
  return i < 0 ? [id, ''] : [id.slice(0, i), id.slice(i)]
}

/** 进化进度（无后缀返回 0） */
export const progressOf = (id: string) => {
  const m = stripInstance(id).match(/~(\d+)$/)
  return m ? Number(m[1]) : 0
}
/** 写入进化进度：n ≤ 0 去掉后缀；后缀始终在 # 实例号之前 */
export const withProgress = (id: string, n: number) => {
  const inst = id.slice(stripInstance(id).length)
  const base = stripProgress(id)
  return (n > 0 ? `${base}${PROGRESS_SUFFIX}${n}` : base) + inst
}

export function canEnchantCard(cards: Readonly<Record<string, CardDef>>, id: string, enchant: string): boolean {
  if (enchantOf(id)) return false
  const def = resolveCards(cards, [id])[id]
  return !!def && canEnchant(def, enchant)
}

/** 附魔：加 @名；已有附魔则原样返回（一牌一附魔） */
export const withEnchant = (id: string, name: string) => {
  if (enchantOf(id)) return id
  const [head, tail] = splitTail(id)
  return `${head}${ENCHANT_MARK}${name}${tail}`
}
/** 锻造：保留附魔标记，在原卡 id 后加 +（+ 总在 @名 之前） */
export const upgradedId = (id: string) => {
  if (isUpgraded(id)) return id
  const [head, tail] = splitTail(id)
  const at = head.indexOf(ENCHANT_MARK)
  return (at < 0 ? head + UPGRADE_SUFFIX : head.slice(0, at) + UPGRADE_SUFFIX + head.slice(at)) + tail
}
/** 去掉附魔、锻造、进度与实例标记后的原卡 id */
export const rawId = (id: string) => {
  const b = stripEnchant(id)
  return b.endsWith(UPGRADE_SUFFIX) ? b.slice(0, -1) : b
}
/** 进化：换成目标牌，保留升级 / 附魔标记，丢掉进度 */
export const evolvedId = (id: string, into: string) => {
  const e = enchantOf(id)
  return into + (isUpgraded(id) ? UPGRADE_SUFFIX : '') + (e ? ENCHANT_MARK + e : '')
}

/** 旧存档的 * / ^ 后缀转成 @grow / @innate；两者并存只留增量 */
export function migrateLegacyId(id: string): string {
  const [head, tail] = splitTail(id)
  if (!/[*^]/.test(head)) return id
  const name = head.includes('*') ? 'grow' : 'innate'
  return `${head.replace(/[*^]/g, '')}${ENCHANT_MARK}${name}${tail}`
}

/**
 * 这张牌能否被锻造 / 升级：已升级的牌、诅咒牌和状态牌都不行。
 * 这两类牌没有升级版，强行锻造只会得到一张"伤口+"之类的怪牌。
 */
export function isForgeable(cards: Readonly<Record<string, CardDef>>, id: string): boolean {
  if (isUpgraded(id)) return false
  const def = cards[rawId(id)]
  return !!def && def.rarity !== 'curse' && def.rarity !== 'status'
}

/** 成长满：没有 evolve 的牌累计打出这么多次后，攻击牌伤害 / 其余格挡 +MASTER_BONUS */
export const MASTER_PLAYS = 10
export const MASTER_BONUS = 2

/** 这张牌（已解析的定义）能否熟练：有伤害或格挡、不是诅咒 / 状态、不是进化牌、还没熟练 */
export const canMaster = (def: CardDef | undefined): boolean =>
  !!def &&
  !!def.growth &&
  !def.evolve &&
  !def.mastered &&
  def.rarity !== 'curse' &&
  def.rarity !== 'status' &&
  def.effects.some((e) => e.type === 'damage' || e.type === 'block')

/** 成长所需打出次数：进化牌取 evolve.plays，可熟练的牌取 MASTER_PLAYS，否则 0（不计数） */
export const growthPlays = (def: CardDef | undefined): number =>
  (def?.growth ? def.evolve?.plays : undefined) ?? (canMaster(def) ? MASTER_PLAYS : 0)

/** 带「成长」标识：还在成长（n/总次数）或成长已满（熟练 MAX）都算，卡面同一个角标 */
export const hasGrowthMark = (def: CardDef | undefined): boolean => growthPlays(def) > 0 || !!def?.mastered

/** 牌组里的这张牌是否还在成长（进化牌，或尚未熟练的牌） */
export function canGrow(cards: Readonly<Record<string, CardDef>>, id: string): boolean {
  const base = cards[rawId(id)]
  return (!!base?.evolve && !!base.growth) || (canMaster(base) && progressOf(id) < MASTER_PLAYS)
}

/**
 * 成长满后加哪一项：攻击牌加伤害，其余加格挡；牌上没有这一项时改加另一项。
 * 只加一项，与附魔「锋利」「稳固」各自的 +2 对应。
 */
export function masterStat(def: CardDef): 'damage' | 'block' {
  const has = (t: 'damage' | 'block') => def.effects.some((e) => e.type === t)
  if (def.kind === 'attack') return has('damage') ? 'damage' : 'block'
  return has('block') ? 'block' : 'damage'
}

/** 成长满后的卡：伤害或格挡 +MASTER_BONUS（见 masterStat），卡面数字同步，打上标记 */
export function masterCard(def: CardDef): CardDef {
  const add = (n: number) => Math.min(999, n + MASTER_BONUS)
  const stat = masterStat(def)
  const re = stat === 'damage' ? /(造成\s*)(\d+)(\s*点伤害)/g : /(获得\s*)(\d+)(\s*点格挡)/g
  return {
    ...def,
    mastered: true,
    effects: def.effects.map((e) => (e.type === stat ? { ...e, amount: add(e.amount) } : e)),
    text: def.text.replace(re, (_, a, n, b) => `${a}${add(Number(n))}${b}`),
  }
}

/** 牌组 -> 战斗用的牌实例 id：附魔牌和可进化的牌按牌组位置编号（各自计数） */
export const toInstanceIds = (
  deck: readonly string[],
  cards?: Readonly<Record<string, CardDef>>,
) =>
  deck.map((id, i) =>
    enchantOf(id) || (cards && canGrow(cards, id)) || cards?.[rawId(id)]?.oneShot ||
    (isUpgraded(id) && cards?.[rawId(id)]?.upgraded?.oneShot) ? `${id}#${i}` : id,
  )

/**
 * 战斗胜利后结算进化 / 熟练。counts 以战斗实例 id（`${牌组里的id}#${下标}`）为键，
 * 值是累计后的总次数；达标换成目标牌，未达标把进度写回 id 后缀。
 */
export function evolveDeck(
  cards: Readonly<Record<string, CardDef>>,
  deck: readonly string[],
  counts: Readonly<Record<string, number>>,
  removedIndices: readonly number[] = [],
): { deck: string[]; evolved: { from: string; to: string }[]; trained: { from: string; to: string }[] } {
  const removed = new Set(removedIndices)
  const evolved: { from: string; to: string }[] = []
  const trained: { from: string; to: string }[] = []
  const next = deck.map((id, i) => {
    if (removed.has(i)) return id
    if (!canGrow(cards, id)) return id
    const evolve = cards[rawId(id)]?.evolve
    const plays = evolve?.plays ?? MASTER_PLAYS
    const total = counts[`${id}#${i}`] ?? progressOf(id)
    if (total >= plays) {
      // 进化牌换成目标牌；其余牌进度停在 MASTER_PLAYS，即熟练
      const to = evolve ? evolvedId(id, evolve.into) : withProgress(id, MASTER_PLAYS)
      evolved.push({ from: id, to })
      return to
    }
    const kept = withProgress(id, total)
    if (kept !== id) trained.push({ from: id, to: kept })
    return kept
  })
  return { deck: next.filter((_, i) => !removed.has(i)), evolved, trained }
}

const hasX = (card: CardDef) => card.effects.some((e) => 'perX' in e && e.perX)

function bumpEffect(e: Effect, growth: number): Effect {
  const add = (n: number) => Math.min(999, n + growth)
  switch (e.type) {
    case 'damage':
      return {
        ...e,
        amount: add(e.amount),
        ...(e.perStack && { perStack: { ...e.perStack, per: add(e.perStack.per) } }),
        ...(e.lowHp && { lowHp: { amount: add(e.lowHp.amount) } }),
        ...(e.maxHpPct && { maxHpPct: add(e.maxHpPct) }),
        ...(e.ifTargetBlock && { ifTargetBlock: { bonus: add(e.ifTargetBlock.bonus) } }),
        ...(e.perAttackPlayed && { perAttackPlayed: { per: add(e.perAttackPlayed.per) } }),
        ...(e.perTargetStatus && {
          perTargetStatus: { ...e.perTargetStatus, per: add(e.perTargetStatus.per) },
        }),
      }
    case 'block':
    case 'gainEnergy':
    case 'heal':
    case 'stealMaxHp':
    case 'sapStrength':
      return { ...e, amount: add(e.amount) }
    case 'draw':
    case 'fetch':
    case 'drawIfAttacks':
    case 'drawIfParasite':
      return { ...e, count: add(e.count) }
    case 'applyStatus':
      return { ...e, stacks: add(e.stacks) }
    case 'woundStatus':
    case 'sensoryOverload':
      return { ...e, per: add(e.per) }
    case 'loseHp':
    case 'addWound':
    case 'addCard':
    case 'penalty':
    case 'exhaustWounds':
    case 'multiplyStatus':
    case 'convertCorpse':
    case 'exhaustStatusCard':
    case 'choose':
    case 'redraw':
    case 'reshuffle':
    case 'dumpDraw':
    case 'swapPiles':
    case 'recycleAll':
    case 'exhaustCards':
    case 'blockByIntent':
    case 'lifeOverload':
    case 'mentalOverload':
    case 'goldIfKill':
    case 'gainPotion':
    case 'playTop':
    case 'consumeParasite':
    case 'parasiteBurst':
    case 'devourParasite':
    case 'parasiteStatus':
    case 'spreadParasite':
    case 'purgeSelfBuff':
    case 'meltBlock':
    case 'loseBlock':
    case 'blockFromDamage':
    case 'overdraft':
      return e
  }
}

export function growCard(card: CardDef): CardDef {
  const growth = card.grow ?? 1
  if (hasX(card)) return { ...card, xBonus: Math.min(999, (card.xBonus ?? 0) + growth) }
  return {
    ...card,
    effects: card.effects.map((e) => bumpEffect(e, growth)),
    text: card.text.replace(/\d+/g, (n) => String(Math.min(999, Number(n) + growth))),
  }
}

/** 锻造时各效果增加的数值 */
function upgradeAmount(e: Effect): number {
  switch (e.type) {
    case 'damage':
    case 'block':
      return e.perX ? 2 : 3
    case 'heal':
      return 2
    default:
      return 1
  }
}

function upgradeEffect(e: Effect): Effect {
  const n = upgradeAmount(e)
  switch (e.type) {
    case 'damage':
    case 'block':
    case 'gainEnergy':
    case 'heal':
    case 'stealMaxHp':
    case 'sapStrength':
      return { ...e, amount: e.amount + n }
    case 'draw':
    case 'fetch':
    case 'drawIfAttacks':
    case 'drawIfParasite':
      return { ...e, count: e.count + n }
    case 'applyStatus':
      return { ...e, stacks: e.stacks + n }
    case 'woundStatus':
    case 'sensoryOverload':
      return { ...e, per: e.per + n }
    case 'loseHp':
    case 'addWound':
    case 'addCard':
    case 'penalty':
    case 'exhaustWounds':
    case 'multiplyStatus':
    case 'convertCorpse':
    case 'exhaustStatusCard':
    case 'choose':
    case 'redraw':
    case 'reshuffle':
    case 'dumpDraw':
    case 'swapPiles':
    case 'recycleAll':
    case 'exhaustCards':
    case 'blockByIntent':
    case 'lifeOverload':
    case 'mentalOverload':
    case 'goldIfKill':
    case 'gainPotion':
    case 'playTop':
    case 'consumeParasite':
    case 'parasiteBurst':
    case 'devourParasite':
    case 'parasiteStatus':
    case 'spreadParasite':
    case 'purgeSelfBuff':
    case 'meltBlock':
    case 'loseBlock':
    case 'blockFromDamage':
    case 'overdraft':
      return e
  }
}

const effectNumber = (e: Effect) =>
  e.type === 'draw' || e.type === 'fetch' || e.type === 'drawIfAttacks' || e.type === 'drawIfParasite'
    ? e.count
    : e.type === 'applyStatus'
      ? e.stacks
      : e.type === 'woundStatus' || e.type === 'sensoryOverload'
        ? e.per
        : e.type === 'addWound'
        ? e.count
        : e.type === 'exhaustWounds'
          ? e.per
          : e.type === 'multiplyStatus'
            ? e.factor
            : e.type === 'convertCorpse' || e.type === 'exhaustStatusCard' || e.type === 'choose' || e.type === 'redraw' || e.type === 'reshuffle' || e.type === 'dumpDraw' || e.type === 'swapPiles' || e.type === 'recycleAll' || e.type === 'exhaustCards' || e.type === 'blockByIntent' || e.type === 'lifeOverload' || e.type === 'mentalOverload' || e.type === 'goldIfKill' || e.type === 'gainPotion' || e.type === 'playTop' || e.type === 'parasiteBurst' || e.type === 'spreadParasite' || e.type === 'meltBlock' || e.type === 'loseBlock' || e.type === 'blockFromDamage' || e.type === 'overdraft' || e.type === 'addCard' || e.type === 'penalty' || e.type === 'parasiteStatus' || e.type === 'purgeSelfBuff'
              ? 0
              : e.type === 'devourParasite'
                ? e.per
                : e.type === 'consumeParasite'
                  ? e.amount
              : e.amount

/**
 * 火堆锻造：卡面数值提升，名字后加 +。
 * 卡面文字里的数字与 effects 一一对应（按出现顺序），逐个替换；对不上时整体 +1 兜底。
 */
export function upgradeCard(card: CardDef): CardDef {
  return forge(card)
}

/** 通用升级规则：有手写升级版的牌不走这里 */
function autoUpgrade(card: CardDef): CardDef {
  const effects = card.effects.map(upgradeEffect)
  const nums = card.text.match(/\d+/g) ?? []
  let i = 0
  const text =
    nums.length === effects.length
      ? card.text.replace(/\d+/g, () => String(effectNumber(effects[i++] as Effect)))
      : card.text.replace(/\d+/g, (n) => String(Number(n) + 1))
  return { ...card, name: card.name + UPGRADE_SUFFIX, effects, text }
}

/** 锻造：有手写升级版就覆盖到原卡上，否则按通用规则自动加数值 */
function forge(card: CardDef): CardDef {
  if (!card.upgraded) return autoUpgrade(card)
  const { upgraded, ...rest } = card
  const def: CardDef = { ...rest, ...upgraded, name: card.name + UPGRADE_SUFFIX }
  // 升级版去掉消耗时，要显式清掉标记
  if (upgraded.exhaust === false) delete def.exhaust
  if (upgraded.ethereal === false) delete def.ethereal
  return def
}

/**
 * 展开卡面文字里的 {x} 占位。「N×{x}」显示为「NX」（如 6X），有附魔加成时为「N(X+1)」；
 * 单独的 {x} 显示 X / (X+n)。
 */
export function cardText(card: CardDef): string {
  const x = card.xBonus ? `(X+${card.xBonus})` : 'X'
  return card.text.replaceAll('×{x}', x).replaceAll('{x}', x)
}

/** 为 ids 中出现的附魔 / 锻造 / 带进度或实例号的卡补出卡牌定义（基于原卡） */
export function resolveCards(
  cards: Readonly<Record<string, CardDef>>,
  ids: readonly string[],
): Record<string, CardDef> {
  const result: Record<string, CardDef> = { ...cards }
  for (const id of ids) {
    const enchant = enchantOf(id)
    const marked = enchant || isUpgraded(id) || /[~#]/.test(id)
    if (!marked || result[id]) continue
    const base = cards[rawId(id)]
    if (!base) continue
    const def = isUpgraded(id) ? forge(base) : base
    const enchanted = enchant ? applyEnchant(def, enchant) : def
    const mastered = !base.evolve && progressOf(id) >= MASTER_PLAYS && canMaster(enchanted)
    result[id] = { ...(mastered ? masterCard(enchanted) : enchanted), id }
  }
  return result
}
