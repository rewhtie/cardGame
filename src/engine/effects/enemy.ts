import { lifeShareTarget } from '../intents'
import type { BattleState, EnemyDef, EnemyState, GameEvent } from '../types'
import { addStatus, loseStatusStacks } from './status'
import { heal } from './damage'
export const isAlive = (e: { hp: number }) => e.hp > 0

/** 敌人是否处于"即将分裂"：带分裂、生命在一半以下、且分裂后不超过敌人上限。此时它的原意图被打断 */
export function willSplit(e: EnemyState, living: number): boolean {
  const targets = e.def.splitInto ?? []
  return (
    isAlive(e) &&
    (e.statuses.split ?? 0) > 0 &&
    targets.length > 0 &&
    e.hp * 2 <= e.def.maxHp &&
    living - 1 + targets.length <= MAX_ENEMIES
  )
}

/** 玩家回合结束时：生命降到一半以下且带"分裂"的敌人分裂（本回合不再行动），各带剩余生命 */
export function splitEnemies(s: BattleState, events: GameEvent[]) {
  const count = s.enemies.length
  for (let enemyIndex = 0; enemyIndex < count; enemyIndex++) {
    const e = s.enemies[enemyIndex]!
    const targets = e.def.splitInto ?? []
    if (!willSplit(e, livingCount(s))) continue
    const rest = e.hp
    e.hp = 0
    e.vanishOnDeath = true
    const spawned = targets.map((def) => spawnEnemy(s, def, events, rest))
    events.push({ type: 'enemySplit', enemyIndex, spawned })
  }
}

/** 带 splitOnDeath 的敌人阵亡后：本体消失，分裂出配置的敌人（战斗结束判定前调用，保证胜负以分裂之后为准） */
export function deathSplits(s: BattleState, events: GameEvent[]) {
  const count = s.enemies.length
  for (let enemyIndex = 0; enemyIndex < count; enemyIndex++) {
    const e = s.enemies[enemyIndex]!
    const regroup = e.def.regroup
    // 合体机制：每分裂一次少一只，分不出来时本体真正死亡
    const targets = (e.def.splitOnDeath ?? []).slice(
      0,
      regroup ? Math.max(0, (e.def.splitOnDeath?.length ?? 0) - (e.splitsDone ?? 0)) : undefined,
    )
    if (isAlive(e) || e.pendingExplosion || e.fled || e.deathSplit || targets.length === 0) continue
    e.deathSplit = true
    e.vanishOnDeath = true
    const spawned = targets
      .map((def) => spawnEnemy(s, def, events, undefined, !!regroup))
      .filter((i) => i >= 0)
    if (regroup) {
      e.splitsDone = (e.splitsDone ?? 0) + 1
      for (const i of spawned) s.enemies[i]!.splitParent = enemyIndex
    }
    events.push({ type: 'enemySplit', enemyIndex, spawned })
  }
}

/** 执行合体意图：本体的分身全部消失，本体按意图给出的比例复活并从第一个意图重来（本回合不再行动） */
export function regroupSplit(
  s: BattleState,
  parentIndex: number,
  ratio: number,
  events: GameEvent[],
) {
  const parent = s.enemies[parentIndex]
  if (!parent || !parent.def.regroup || isAlive(parent)) return
  for (const k of s.enemies) {
    if (k.splitParent !== parentIndex) continue
    k.hp = 0
    k.deathHandled = true
    delete k.splitParent
  }
  parent.hp = Math.max(1, Math.ceil((parent.maxHpOverride ?? parent.def.maxHp) * ratio))
  parent.block = 0
  parent.statuses = { ...parent.def.startStatuses }
  parent.turns = 0
  parent.intentIndex = 0
  parent.deathHandled = false
  parent.deathSplit = false
  parent.revivedTurn = s.turn
  delete parent.vanishOnDeath
  delete parent.deathOrder
  events.push({ type: 'enemyRevived', enemyIndex: parentIndex, amount: parent.hp })
}

/** 同时存活的敌人上限 */
export const MAX_ENEMIES = 4

export const livingCount = (s: BattleState) => s.enemies.filter(isAlive).length

/** 战斗中追加一只敌人；已达上限返回 -1（ignoreCap 时不受上限限制），否则返回新敌人的下标 */
export function spawnEnemy(
  s: BattleState,
  def: EnemyDef,
  events: GameEvent[],
  hp?: number,
  ignoreCap = false,
): number {
  if (!ignoreCap && livingCount(s) >= MAX_ENEMIES) return -1
  s.enemies.push({
    def,
    hp: hp ?? def.maxHp,
    block: def.startStatuses?.barricade ?? 0,
    intentIndex: 0,
    statuses: { ...def.startStatuses },
    vanishOnDeath: true,
  })
  const enemyIndex = s.enemies.length - 1
  events.push({ type: 'enemySpawned', enemyIndex })
  return enemyIndex
}

export function changeEnemyPhase(s: BattleState, enemyIndex: number, events: GameEvent[]) {
  const e = s.enemies[enemyIndex]
  const phase = e?.def.hpPhase
  if (!e || !phase || e.phaseChanged || !isAlive(e) || e.hp > e.def.maxHp * phase.threshold) return
  e.phaseChanged = true
  for (const status of phase.removeStatuses) {
    if (e.statuses[status] === undefined) continue
    delete e.statuses[status]
    events.push({ type: 'statusRemoved', target: 'enemy', status, enemyIndex })
  }
  e.def = {
    ...e.def,
    ...(phase.name && { name: phase.name }),
    ...(phase.icon && { icon: phase.icon }),
    intents: phase.intents,
    loopFrom: phase.loopFrom,
    playerTurnStatuses: undefined,
    evenTurnActions: phase.evenTurnActions,
  }
  e.turns = 0
  e.intentIndex = 0
  for (const [status, stacks] of Object.entries(phase.startStatuses ?? {}))
    addStatus(s, 'enemy', enemyIndex, status, stacks, events)
}

/** 敌人生命归零时：归还偷走的金币 */
export function beginExplosion(
  s: BattleState,
  enemyIndex: number,
  damage: number,
  events: GameEvent[],
) {
  const e = s.enemies[enemyIndex]
  if (!e || e.pendingExplosion || e.deathHandled) return
  e.hp = 0
  e.block = 0
  e.statuses = {}
  e.turns = 0
  e.intentIndex = 0
  e.pendingExplosion = { damage, dueTurn: s.turn + 1 }
  events.push({ type: 'enemyExplosionPending', enemyIndex, damage })
}

export const isCombatRemaining = (e: EnemyState) => isAlive(e) || !!e.pendingExplosion

/**
 * 龟缩本能：敌人这次将要失去 lost 点生命，返回实际失去的量。
 * 龟缩中一律为 0；累计到阈值时只扣到阈值为止，随即进入龟缩、下次行动改为龟缩意图
 */
export function shellAbsorb(
  s: BattleState,
  enemyIndex: number,
  lost: number,
  events: GameEvent[],
): number {
  const e = s.enemies[enemyIndex]
  if (!e || lost <= 0) return lost
  if ((e.statuses.shelled ?? 0) > 0) return 0
  const every = e.statuses.shellInstinct ?? 0
  if (every <= 0) return lost
  const taken = Math.min(lost, Math.max(0, every - (e.shellLost ?? 0)))
  e.shellLost = (e.shellLost ?? 0) + taken
  // 恰好打死时不再龟缩
  if (e.shellLost >= every && e.hp - taken > 0) {
    e.shellLost = 0
    e.shellPending = true
    events.push({ type: 'statusTriggered', target: 'enemy', status: 'shellInstinct', enemyIndex })
    addStatus(s, 'enemy', enemyIndex, 'shelled', 1, events)
  }
  return taken
}

export function onEnemyDeath(
  s: BattleState,
  enemyIndex: number,
  events: GameEvent[],
  exploded = false,
) {
  const e = s.enemies[enemyIndex]
  if (!e || e.deathHandled || e.pendingExplosion) return
  if (e.def.delayedExplosion && !exploded) {
    beginExplosion(s, enemyIndex, 0, events)
    return
  }
  e.deathHandled = true
  e.deathOrder = Math.max(0, ...s.enemies.map((enemy) => enemy.deathOrder ?? 0)) + 1
  releaseHolds(s, enemyIndex, events)
  delete e.strikePending
  if (e.def.family) {
    // 遗志重击：存活同族在本次意图后追加重击，然后碎裂
    s.enemies.forEach((ally) => {
      if (
        ally !== e &&
        isAlive(ally) &&
        ally.def.family === e.def.family &&
        ally.def.deathStrike !== undefined
      )
        ally.strikePending = true
    })
    e.statuses = {}
    e.block = 0
    e.turns = 0
    e.intentIndex = 0
  }
  if (e.stolenGold) {
    s.gold += e.stolenGold
    events.push({ type: 'goldReturned', amount: e.stolenGold })
    e.stolenGold = 0
  }
  if (e.def.deathHealFamily && e.def.family) {
    s.enemies.forEach((ally, index) => {
      if (ally !== e && isAlive(ally) && !ally.fled && ally.def.family === e.def.family)
        heal(s, 'enemy', index, ally.maxHpOverride ?? ally.def.maxHp, events)
    })
  }
  dropOrphanedLifeShare(s, events)
}

/**
 * 生命共享是「与存活队友」的联动能力：最后一个队友倒下（或逃跑）后，
 * 剩下的人再挂着这个状态既没用又误导玩家，直接移除。
 */
export function dropOrphanedLifeShare(s: BattleState, events: GameEvent[]) {
  s.enemies.forEach((enemy, index) => {
    if (!isAlive(enemy) || (enemy.statuses.lifeShare ?? 0) <= 0) return
    if (lifeShareTarget(enemy, s.enemies)) return
    loseStatusStacks(s, 'enemy', index, 'lifeShare', enemy.statuses.lifeShare!, events)
  })
}

/** 「到下次行动前」的记账键：值 = 下次行动前要扣掉的层数 */
export const HOLD_PREFIX = 'hold:'

/** 敌人下次行动前（或死亡时）：扣掉持续到此刻的层数，并解除它对队友的保护 */
export function releaseHolds(s: BattleState, enemyIndex: number, events: GameEvent[]) {
  const e = s.enemies[enemyIndex]
  if (!e) return
  for (const key of Object.keys(e.statuses)) {
    if (!key.startsWith(HOLD_PREFIX)) continue
    const n = e.statuses[key]!
    delete e.statuses[key]
    loseStatusStacks(s, 'enemy', enemyIndex, key.slice(HOLD_PREFIX.length), n, events)
  }
  if (e.guarding !== undefined) {
    loseStatusStacks(s, 'enemy', e.guarding, 'guarded', 1, events)
    delete e.guarding
  }
}

/** 第一只存活敌人的下标；全部死亡返回 -1 */
export function firstLivingEnemy(s: BattleState): number {
  return s.enemies.findIndex(isAlive)
}

/** 能被单体效果选中：存活且没有被保护 */
export const isTargetable = (e: EnemyState) => isAlive(e) && (e.statuses.guarded ?? 0) <= 0

/** 未指定目标的单体效果（自动打出、随从攻击、缺省目标）打哪只：跳过被保护的；都被保护时退回第一只存活的 */
export function firstTargetableEnemy(s: BattleState): number {
  const i = s.enemies.findIndex(isTargetable)
  return i >= 0 ? i : firstLivingEnemy(s)
}
