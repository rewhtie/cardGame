import { attacksThisTurn } from '../blades'
import { nextRandom } from '../rng'
import type { BattleState, Effect, GameEvent, Side } from '../types'
import { countWounds } from './cards'
import { applyBlock, heal, loseHp } from './damage'
import { isAlive } from './enemy'
import {
  assimilateId,
  decayTiming,
  isDot,
  regrowId,
  STATUSES,
  statusById,
  triggerTiming,
  type Timing,
} from '../statuses'
/** 给某一方加状态；stacks <= 0 忽略，未知状态 id 直接报错（定义阶段的笔误） */
export function addStatus(
  s: BattleState,
  side: Side,
  enemyIndex: number,
  id: string,
  stacks: number,
  events: GameEvent[],
) {
  if (stacks <= 0) return
  if (!statusById[id]) throw new Error(`未知状态：${id}`)
  const owner = side === 'player' ? s.player : s.enemies[enemyIndex]
  if (!owner || (side === 'enemy' && s.enemies[enemyIndex]?.pendingExplosion)) return
  // 抗体：任何来源的减益整次抵消，消耗 1 层抗体
  if (statusById[id]!.kind === 'debuff' && (owner.statuses.antibody ?? 0) > 0) {
    events.push({
      type: 'statusTriggered',
      target: side,
      status: 'antibody',
      ...(side === 'enemy' ? { enemyIndex } : {}),
    })
    shiftStatus(s, side, enemyIndex, 'antibody', -1, events)
    return
  }
  // 营养：敌人获得的寄生种子层数 ×1.5（向下取整）
  if (id === 'parasite' && (owner.statuses.nutrient ?? 0) > 0) stacks = Math.floor(stacks * 1.5)
  const before = owner.statuses[id] ?? 0
  const next =
    id === 'perfectGuard' || statusById[id]?.cardPlayLimit
      ? Math.min(1, before + stacks)
      : before + stacks
  owner.statuses[id] = next
  stacks = next - before
  if (stacks === 0) return
  events.push({
    type: 'statusApplied',
    target: side,
    status: id,
    stacks,
    ...(side === 'enemy' ? { enemyIndex } : {}),
  })
}

/**
 * 传说中的长枪：打出的第 1..N 张攻击牌（N = 长枪层数）随机剥掉目标一个增益，自己本回合获得等量层数的英勇（回合结束失去）。
 * 只认 kind 为 buff 且层数为正的状态，所以玩家施加的减益（含负的力量 / 敏捷）不会被误剥。
 */
export function stripEnemyBuff(s: BattleState, enemyIndex: number, events: GameEvent[]) {
  const spear = s.player.statuses.legendSpear ?? 0
  if (spear <= 0 || (s.turnAttacks ?? 0) > spear) return
  spearStrip(s, 'enemy', enemyIndex, 'player', 0, events)
}

/** 长枪的一次剥除：随机拿走 victim 一个增益，让 holder 本回合获得等量层数的英勇（双方通用） */
export function spearStrip(
  s: BattleState,
  victim: Side,
  vIdx: number,
  holder: Side,
  hIdx: number,
  events: GameEvent[],
) {
  const v = victim === 'player' ? s.player : s.enemies[vIdx]
  if (!v || (victim === 'enemy' && s.enemies[vIdx]?.pendingExplosion)) return
  const buffs = Object.keys(v.statuses).filter(
    (id) => statusById[id]?.kind === 'buff' && v.statuses[id]! > 0,
  )
  if (buffs.length === 0) return
  const r = nextRandom(s.rngState)
  s.rngState = r[1]
  const id = buffs[Math.floor(r[0] * buffs.length)]!
  const stacks = v.statuses[id]!
  delete v.statuses[id]
  delete v.statuses[TEMP_PREFIX + id]
  events.push({
    type: 'statusRemoved',
    target: victim,
    status: id,
    ...(victim === 'enemy' ? { enemyIndex: vIdx } : {}),
  })
  stunOnCleared(s, victim, vIdx, id, events)
  addTempStatus(s, holder, hIdx, 'bladeMaster', stacks, events)
}

/** 时机类被动：敌人身上被它挂钩的状态清空 → 晕眩，最多 1 层 */
function stunOnCleared(
  s: BattleState,
  side: Side,
  enemyIndex: number,
  cleared: string,
  events: GameEvent[],
) {
  const enemy = side === 'enemy' ? s.enemies[enemyIndex] : undefined
  if (!enemy || !isAlive(enemy) || (enemy.statuses.stunned ?? 0) > 0) return
  const hooked = STATUSES.some(
    (def) => def.stunWhenCleared === cleared && (enemy.statuses[def.id] ?? 0) > 0,
  )
  if (hooked) addStatus(s, 'enemy', enemyIndex, 'stunned', 1, events)
}

/** 临时状态在 statuses 里的记账键：值 = 本回合临时加的层数，玩家回合结束时扣回去 */
export const TEMP_PREFIX = 'temp:'

/** 透支：先挂上恢复记账，记账真的挂上了（没被抗体抵消）才扣力量 / 敏捷，免得扣了回不来 */
export function overdraw(
  s: BattleState,
  stat: string,
  record: string,
  n: number,
  events: GameEvent[],
) {
  const before = s.player.statuses[record] ?? 0
  addStatus(s, 'player', 0, record, n, events)
  if ((s.player.statuses[record] ?? 0) <= before) return
  shiftStatus(s, 'player', 0, stat, -n, events)
  // 每笔透支各自记下打出的回合：到下个回合结束时只恢复这一笔，不会和别的透支一起结账
  if (stat === 'strength' || stat === 'dexterity')
    s.overdraftDue = [
      ...(s.overdraftDue ?? []),
      { turn: s.turn, strength: stat === 'strength' ? n : 0, dexterity: stat === 'dexterity' ? n : 0 },
    ]
}

/** 获得「回合结束失去」的临时层数：状态本身照常叠加，另记一笔供回合结束扣除 */
export function addTempStatus(
  s: BattleState,
  side: Side,
  enemyIndex: number,
  id: string,
  stacks: number,
  events: GameEvent[],
) {
  if (stacks <= 0 || (side === 'enemy' && s.enemies[enemyIndex]?.pendingExplosion)) return
  addStatus(s, side, enemyIndex, id, stacks, events)
  const owner = side === 'player' ? s.player : s.enemies[enemyIndex]
  if (owner) owner.statuses[TEMP_PREFIX + id] = (owner.statuses[TEMP_PREFIX + id] ?? 0) + stacks
}

/** 玩家回合结束：扣掉所有临时层数（状态已被别的效果消耗掉的，最多扣到 0） */
function expireTempStatuses(s: BattleState, events: GameEvent[], side: Side = 'player', idx = 0) {
  const owner = side === 'player' ? s.player : s.enemies[idx]
  if (!owner) return
  for (const key of Object.keys(owner.statuses)) {
    if (!key.startsWith(TEMP_PREFIX)) continue
    const id = key.slice(TEMP_PREFIX.length)
    const temp = owner.statuses[key]!
    delete owner.statuses[key]
    const have = owner.statuses[id] ?? 0
    if (have > 0) shiftStatus(s, side, idx, id, -Math.min(temp, have), events)
  }
}

/** 场上所有增益的层数总和：玩家 + 存活敌人，只数 kind 为 buff 且层数为正的状态（临时记账键不算） */
export function fieldBuffTotal(s: BattleState): number {
  const sum = (st: Record<string, number>) =>
    Object.entries(st).reduce(
      (n, [id, v]) => (statusById[id]?.kind === 'buff' && v > 0 ? n + v : n),
      0,
    )
  return (
    sum(s.player.statuses) + s.enemies.reduce((n, e) => (isAlive(e) ? n + sum(e.statuses) : n), 0)
  )
}

type DamageEffect = Extract<Effect, { type: 'damage' }>

/**
 * 伤害牌单段的基数（尚未套状态修正）：基础值 + 伤口 / 层数 / 目标状态 / 目标格挡 / 本回合攻击数等追加。
 * 结算（resolveEffect）与卡面预览（preview.ts）共用，保证两边口径一致。
 */
export function damageBase(
  s: BattleState,
  effect: DamageEffect,
  enemyIndex: number,
  x: number,
  own: number,
): number {
  const field = effect.buffTotal ? fieldBuffTotal(s) : 0
  const base = effect.buffTotal
    ? field > 0
      ? field
      : own
    : effect.maxHpPct
      ? Math.round((s.player.maxHp * effect.maxHpPct) / 100 + 1e-9)
      : effect.perX
        ? own * x
        : own
  const target = s.enemies[enemyIndex]
  const tExtra = effect.perTargetStatus
    ? Math.max(0, target?.statuses[effect.perTargetStatus.status] ?? 0) * effect.perTargetStatus.per
    : 0
  const bonus = (effect.woundBonus ?? 0) * countWounds(s)
  const extra = effect.perStack
    ? Math.max(0, s.player.statuses[effect.perStack.status] ?? 0) * effect.perStack.per
    : 0
  const blockBonus =
    effect.ifTargetBlock && (target?.block ?? 0) > 0 ? effect.ifTargetBlock.bonus : 0
  const attackBonus = effect.perAttackPlayed ? attacksThisTurn(s) * effect.perAttackPlayed.per : 0
  return base + bonus + extra + tExtra + blockBonus + attackBonus
}

/** 改变状态层数，delta 可为负（力量、敏捷允许为负）；结果为 0 时移除状态 */
export function shiftStatus(
  s: BattleState,
  side: Side,
  enemyIndex: number,
  id: string,
  delta: number,
  events: GameEvent[],
) {
  if (delta === 0) return
  if (!statusById[id]) throw new Error(`未知状态：${id}`)
  const owner = side === 'player' ? s.player : s.enemies[enemyIndex]
  if (!owner || (side === 'enemy' && s.enemies[enemyIndex]?.pendingExplosion)) return
  const before = owner.statuses[id] ?? 0
  const next =
    id === 'perfectGuard' || statusById[id]?.cardPlayLimit
      ? Math.min(1, before + delta)
      : before + delta
  delta = next - before
  if (delta === 0) return
  const at = side === 'enemy' ? { enemyIndex } : {}
  if (next === 0) {
    delete owner.statuses[id]
    events.push({ type: 'statusRemoved', target: side, status: id, ...at })
    stunOnCleared(s, side, enemyIndex, id, events)
    return
  }
  owner.statuses[id] = next
  events.push({ type: 'statusApplied', target: side, status: id, stacks: delta, ...at })
}

/** 失去最多 n 层状态（不会扣成负数；扣光则移除） */
export function loseStatusStacks(
  s: BattleState,
  side: Side,
  enemyIndex: number,
  id: string,
  n: number,
  events: GameEvent[],
) {
  const owner = side === 'player' ? s.player : s.enemies[enemyIndex]
  const have = owner?.statuses[id] ?? 0
  if (have <= 0 || n <= 0) return
  shiftStatus(s, side, enemyIndex, id, -Math.min(have, n), events)
}

type Owner = { statuses: Record<string, number> }

export function ownerOf(s: BattleState, side: Side, enemyIndex: number): Owner | undefined {
  return side === 'player' ? s.player : s.enemies[enemyIndex]
}

export const removedEvent = (side: Side, status: string, enemyIndex: number): GameEvent => ({
  type: 'statusRemoved',
  target: side,
  status,
  ...(side === 'enemy' ? { enemyIndex } : {}),
})

/**
 * 持续伤害（灼伤、中毒…）结算：持有对应的环境则改为恢复等量生命；
 * 真正失去生命时，对面阵营里带对应同化的单位各获得层数的力量
 */
function dotTick(
  s: BattleState,
  dot: string,
  side: Side,
  enemyIndex: number,
  amount: number,
  events: GameEvent[],
) {
  const owner = ownerOf(s, side, enemyIndex)
  if (!owner) return
  const regrow = regrowId(dot)
  if ((owner.statuses[regrow] ?? 0) > 0) {
    events.push({
      type: 'statusTriggered',
      target: side,
      status: regrow,
      ...(side === 'enemy' ? { enemyIndex } : {}),
    })
    heal(s, side, enemyIndex, amount, events)
    return
  }
  const before = side === 'player' ? s.player.hp : s.enemies[enemyIndex]!.hp
  loseHp(s, side, enemyIndex, amount, events)
  const after = side === 'player' ? s.player.hp : s.enemies[enemyIndex]!.hp
  if (after >= before) return
  const assim = assimilateId(dot)
  const bloom = (o: Side, i: number, n: number) => {
    if (n <= 0) return
    events.push({
      type: 'statusTriggered',
      target: o,
      status: assim,
      ...(o === 'enemy' ? { enemyIndex: i } : {}),
    })
    addStatus(s, o, i, 'strength', n, events)
  }
  // 任意目标（含自身、队友）因这种持续伤害掉血，全场带同化的都获得力量
  if (s.player.hp > 0) bloom('player', 0, s.player.statuses[assim] ?? 0)
  s.enemies.forEach((e, i) => isAlive(e) && bloom('enemy', i, e.statuses[assim] ?? 0))
}

function fireStatus(
  s: BattleState,
  def: (typeof STATUSES)[number],
  stacks: number,
  hook: 'onTurnStart' | 'onTurnEnd',
  side: Side,
  enemyIndex: number,
  events: GameEvent[],
) {
  const trigger = def[hook]!(stacks)
  events.push({
    type: 'statusTriggered',
    target: side,
    status: def.id,
    ...(side === 'enemy' ? { enemyIndex } : {}),
  })
  if (trigger.type === 'loseHp' && isDot(def.id))
    dotTick(s, def.id, side, enemyIndex, trigger.amount, events)
  else if (trigger.type === 'loseHp') loseHp(s, side, enemyIndex, trigger.amount, events)
  else if (trigger.type === 'heal') heal(s, side, enemyIndex, trigger.amount, events)
  else if (trigger.type === 'gainStatus')
    addStatus(s, side, enemyIndex, trigger.status, trigger.stacks, events)
  else applyBlock(s, side, trigger.amount, events, enemyIndex)
}

/** 触发所有者身上带 hook 的状态（按注册表顺序），不看时点；单元测试和 runTiming 之外的直接调用用 */
export function runTurnTriggers(
  s: BattleState,
  side: Side,
  enemyIndex: number,
  hook: 'onTurnStart' | 'onTurnEnd',
  events: GameEvent[],
) {
  const owner = ownerOf(s, side, enemyIndex)
  if (!owner) return
  for (const def of STATUSES) {
    const stacks = owner.statuses[def.id] ?? 0
    if (stacks <= 0 || !def[hook]) continue
    fireStatus(s, def, stacks, hook, side, enemyIndex, events)
  }
}

/** 所有者回合的衰减：tick 状态 -1，halve 状态减半（向下取整），减到 0 移除；不看时点 */
export function tickStatuses(s: BattleState, side: Side, enemyIndex: number, events: GameEvent[]) {
  const owner = ownerOf(s, side, enemyIndex)
  if (!owner) return
  for (const def of STATUSES) {
    const stacks = owner.statuses[def.id] ?? 0
    if (stacks > 0 && (def.decay === 'tick' || def.decay === 'halve'))
      stepStatus(owner, def, stacks, side, enemyIndex, events)
  }
}

function stepStatus(
  owner: Owner,
  def: (typeof STATUSES)[number],
  stacks: number,
  side: Side,
  enemyIndex: number,
  events: GameEvent[],
) {
  const next = def.decay === 'halve' ? Math.floor(stacks / 2) : stacks - 1
  if (next > 0) owner.statuses[def.id] = next
  else {
    delete owner.statuses[def.id]
    events.push(removedEvent(side, def.id, enemyIndex))
  }
}

/**
 * 某个时点的状态结算。开始类时点：清空 → 触发 → 衰减；结束类时点：触发 → 衰减 → 清空。
 * 不给 enemyIndex：玩家身上落在该时点的状态结算一次，玩家时点还会结算所有存活敌人身上的；
 * 给了 enemyIndex：只结算这个敌人身上落在敌方时点的状态（每个敌人行动前 / 后各一次）。
 */
export function runTiming(
  s: BattleState,
  timing: Timing,
  events: GameEvent[],
  enemyIndex?: number,
) {
  const owners: [Side, number][] = []
  if (enemyIndex === undefined) {
    owners.push(['player', 0])
    if (timing === 'playerStart' || timing === 'playerEnd') {
      s.enemies.forEach((e, i) => isAlive(e) && owners.push(['enemy', i]))
    }
  } else if (timing === 'enemyStart' || timing === 'enemyEnd') {
    const e = s.enemies[enemyIndex]
    if (e && isAlive(e)) owners.push(['enemy', enemyIndex])
  }
  if (timing === 'enemyEnd' && enemyIndex !== undefined) {
    expireTempStatuses(s, events, 'enemy', enemyIndex)
    // 震慑：敌人行动结束，恢复被临时削掉的力量
    const e = s.enemies[enemyIndex]
    const back = e?.statuses['restore:strength'] ?? 0
    if (e && back > 0) {
      delete e.statuses['restore:strength']
      shiftStatus(s, 'enemy', enemyIndex, 'strength', back, events)
    }
  }
  const start = timing === 'playerStart' || timing === 'enemyStart'
  if (timing === 'playerEnd') expireTempStatuses(s, events)
  const clear = (side: Side, idx: number) => {
    const owner = ownerOf(s, side, idx)!
    for (const def of STATUSES) {
      if (def.decay !== 'turnEnd' && def.decay !== 'playerTurnStart') continue
      if ((owner.statuses[def.id] ?? 0) <= 0 || decayTiming(def, side) !== timing) continue
      // 默认的回合结束清空只清玩家的增益：敌人加在玩家身上的减益要撑过敌方回合
      if (side === 'player' && def.decay === 'turnEnd' && !def.decayAt && def.kind !== 'buff')
        continue
      delete owner.statuses[def.id]
      events.push(removedEvent(side, def.id, idx))
    }
  }
  const trigger = (side: Side, idx: number) => {
    const owner = ownerOf(s, side, idx)!
    for (const def of STATUSES) {
      const stacks = owner.statuses[def.id] ?? 0
      const hook = def.onTurnStart ? 'onTurnStart' : 'onTurnEnd'
      if (stacks <= 0 || !def[hook] || triggerTiming(def, side) !== timing) continue
      fireStatus(s, def, stacks, hook, side, idx, events)
    }
  }
  const step = (side: Side, idx: number) => {
    const owner = ownerOf(s, side, idx)!
    for (const def of STATUSES) {
      const stacks = owner.statuses[def.id] ?? 0
      if (stacks <= 0 || (def.decay !== 'tick' && def.decay !== 'halve')) continue
      if (decayTiming(def, side) === timing) stepStatus(owner, def, stacks, side, idx, events)
    }
  }
  const order = start ? [clear, trigger, step] : [trigger, step, clear]
  for (const phase of order) {
    for (const [side, idx] of owners) if (ownerOf(s, side, idx)) phase(side, idx)
  }
}
