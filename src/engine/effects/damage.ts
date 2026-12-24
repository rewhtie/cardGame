import { attackerOf, attackMods } from '../blades'
import { fireRelics } from '../relics'
import type { BattleState, GameEvent, Side } from '../types'
import { addCardsToDiscard, addCardsToPile, WOUND } from './cards'
import { changeEnemyPhase, isAlive, onEnemyDeath, shellAbsorb } from './enemy'
import { addStatus, loseStatusStacks, ownerOf, removedEvent, shiftStatus } from './status'
import { calcAttack, capHpLoss, DOT_STATUSES, infectId, STATUSES } from '../statuses'
export interface DamageOpts {
  /** 攻击来源；缺省表示无来源的伤害（作弊、反伤），不吃"造成伤害"修正也不触发反伤 */
  source?: { side: Side; enemyIndex?: number }
  /** 反伤自身产生的伤害要传 false，避免荆棘互相无限反弹 */
  reflect?: boolean
}

const statusesOf = (s: BattleState, side: Side, enemyIndex = 0) =>
  side === 'player' ? s.player.statuses : s.enemies[enemyIndex]?.statuses

/**
 * 扣除玩家最大生命值上限（讹的攻击 / 讹夺）。当前生命超出的部分同步压低；上限扣到 0 时生命也归 0，战斗失败。
 * 只改战斗内的 maxHp，整局的最大生命由 run 自己保存，战斗结束后上限恢复，但被压低的当前生命不会回来。
 */
export function drainPlayerMaxHp(s: BattleState, amount: number): number {
  const lost = Math.min(Math.max(0, Math.floor(amount)), Math.max(0, s.player.maxHp))
  if (lost <= 0) return 0
  s.player.maxHp -= lost
  s.player.hp = Math.min(s.player.hp, s.player.maxHp)
  return lost
}

// 此时已扣血，致死段的实际损失就是受击前的生命。待爆炸的敌人仍在场。
function killInfo(s: BattleState, index: number, lost: number, incoming: number) {
  const enemy = s.enemies[index]
  if (!enemy || lost <= 0 || enemy.hp > 0 || enemy.def.delayedExplosion) return
  return {
    kill: { oneShot: lost === (enemy.maxHpOverride ?? enemy.def.maxHp), overkill: incoming > lost },
  }
}

/** target 为 'enemy' 时用 enemyIndex 指定是哪一只 */
export function applyDamage(
  s: BattleState,
  target: Side,
  amount: number,
  events: GameEvent[],
  enemyIndex = 0,
  opts: DamageOpts = {},
) {
  const t = target === 'player' ? s.player : s.enemies[enemyIndex]
  if (!t || (target === 'enemy' && s.enemies[enemyIndex]?.pendingExplosion)) return
  const attacker = opts.source ? statusesOf(s, opts.source.side, opts.source.enemyIndex) : undefined
  // 出手方（玩家或敌人）身上的背水 / 感电 / 活力 / 冰霜穿甲等一律按出手方自己的状态算，增益跟着状态走
  const from =
    opts.source?.side === 'player'
      ? { hp: s.player.hp, maxHp: s.player.maxHp, statuses: s.player.statuses }
      : opts.source?.side === 'enemy' && s.enemies[opts.source.enemyIndex ?? 0]
        ? attackerOf(s.enemies[opts.source.enemyIndex ?? 0]!)
        : undefined
  const blade = from ? attackMods(from, t.block, t.statuses) : { mods: [], pierce: false }
  amount = calcAttack(amount, attacker, t.statuses, blade.mods)
  // 龟缩：不会受到任何伤害（格挡也不消耗），荆棘照常反伤
  if (target === 'enemy' && (t.statuses.shelled ?? 0) > 0) amount = 0
  const hurt = target === 'player' && amount > 0
  const blocked = blade.pierce ? 0 : Math.min(t.block, amount)
  t.block -= blocked
  // 讹诈：攻击者带着它时，穿过格挡的伤害不扣生命，改扣玩家的最大生命值上限
  const swindle = target === 'player' && (attacker?.swindle ?? 0) > 0
  const incoming = swindle ? 0 : capHpLoss(t.statuses, amount - blocked)
  let hpLost = Math.min(t.hp, incoming)
  if (target === 'enemy') hpLost = shellAbsorb(s, enemyIndex, hpLost, events)
  t.hp -= hpLost
  // 以牙还牙：敌方回合受到的每次攻击，按层数 × 100% 把伤害反弹给攻击者，不消耗层数
  let titBack = 0
  const tit = t.statuses.tit4tat ?? 0
  if (opts.source && opts.source.side !== target && amount > 0 && tit > 0) {
    events.push({
      type: 'statusTriggered',
      target,
      status: 'tit4tat',
      ...(target === 'enemy' ? { enemyIndex } : {}),
    })
    titBack = amount * tit
  }
  // 飞行：先按减伤结算这一段，再因受到攻击失去 1 层
  if (opts.source && opts.source.side !== target)
    loseStatusStacks(s, target, enemyIndex, 'flight', 1, events)
  if (target === 'enemy' && opts.source?.side === 'player') s.enemies[enemyIndex]!.struck = true
  if (target === 'enemy' && hpLost + blocked > 0) s.enemies[enemyIndex]!.hurtSinceAction = true
  if (target === 'enemy' && hpLost > 0) changeEnemyPhase(s, enemyIndex, events)
  if (target === 'enemy' && hpLost > 0 && t.hp <= 0) {
    // 斩杀：致命一击来自玩家自己的伤害（有来源），中毒 / 反伤 / 遗物等无来源伤害不算
    if (opts.source?.side === 'player' && !s.enemies[enemyIndex]?.def.delayedExplosion)
      s.cardKill = true
  }
  if (target === 'player' && hpLost > 0) {
    addCardsToDiscard(s, WOUND, t.statuses.oldWounds ?? 0, events, target)
    // 凶狠好斗：虚血只记最后一次受到的伤害（覆盖旧值，不累加）
    if ((t.statuses.ferocious ?? 0) > 0) {
      t.statuses.phantomHp = hpLost
      events.push({ type: 'statusApplied', target, status: 'phantomHp', stacks: hpLost })
    }
  }
  if (hurt && (t.statuses.woundSpawn ?? 0) > 0) {
    // 伤口滋生：每次受伤往抽牌堆随机位置塞 N 张伤口
    addCardsToPile(s, WOUND, t.statuses.woundSpawn!, events, 'draw', target)
  }
  if (swindle) {
    const taken = drainPlayerMaxHp(s, capHpLoss(t.statuses, amount - blocked))
    events.push({ type: 'maxHpDrained', amount: taken, blocked })
  } else {
    events.push({
      type: 'damageDealt',
      target,
      amount: hpLost,
      blocked,
      ...(blocked > 0 && blocked === amount && t.block === 0 && { exactBlock: true }),
      ...(opts.reflect === false && { reflected: true }),
      ...(target === 'enemy' && killInfo(s, enemyIndex, hpLost, incoming)),
      ...(target === 'enemy' ? { enemyIndex } : {}),
    })
  }
  if (target === 'enemy' && hpLost > 0 && t.hp <= 0) onEnemyDeath(s, enemyIndex, events)
  if (target === 'enemy') legendVestAdd(s, hpLost + blocked, events)

  const src = opts.source
  // 汲血：出手方每段伤害各恢复实际损失生命的 10%×层数，至少 1 点（玩家、敌人通用）
  if (src && from && hpLost > 0) {
    const drain = from.statuses.bloodDrain ?? 0
    if (drain > 0)
      heal(
        s,
        src.side,
        src.enemyIndex ?? 0,
        Math.max(1, Math.round(hpLost * 0.1 * drain + 1e-9)),
        events,
      )
  }
  // 感染·X：出手方每段伤害让目标失去生命，给目标施加 N 层 X（玩家、敌人通用）
  if (src && attacker && hpLost > 0 && t.hp > 0) {
    for (const { id } of DOT_STATUSES) {
      const n = attacker[infectId(id)] ?? 0
      if (n <= 0) continue
      events.push({
        type: 'statusTriggered',
        target: src.side,
        status: infectId(id),
        ...(src.side === 'enemy' ? { enemyIndex: src.enemyIndex ?? 0 } : {}),
      })
      addStatus(s, target, enemyIndex, id, n, events)
    }
  }
  if (target === 'enemy' && src?.side === 'player') {
    // 讹夺：受到伤害就把攻击者的最大生命值上限夺走同等数值，持续到战斗结束
    const extort = t.statuses.extort ?? 0
    if (extort > 0 && hpLost > 0) {
      events.push({ type: 'statusTriggered', target, status: 'extort', enemyIndex })
      const taken = drainPlayerMaxHp(s, hpLost * extort)
      if (taken > 0) events.push({ type: 'maxHpDrained', amount: taken, blocked: 0 })
    }
    // 寄生种子：被玩家攻击命中（哪怕全被格挡）→ 回复层数的一半，然后清空
    const seeds = t.statuses.parasite ?? 0
    if (seeds > 0 && hpLost + blocked > 0) {
      heal(s, 'player', 0, Math.max(1, Math.floor(seeds / 2)), events)
      delete t.statuses.parasite
      events.push({ type: 'statusRemoved', target, status: 'parasite', enemyIndex })
    }
    for (const def of STATUSES) {
      const stacks = t.statuses[def.id] ?? 0
      if (stacks <= 0 || !def.onHit) continue
      const { cardId, count } = def.onHit(stacks)
      events.push({ type: 'statusTriggered', target, status: def.id, enemyIndex })
      addCardsToDiscard(s, cardId, count, events, target)
    }
  }
  if (
    src &&
    opts.reflect !== false &&
    !(src.side === target && (src.enemyIndex ?? 0) === enemyIndex)
  ) {
    for (const def of STATUSES) {
      const stacks = t.statuses[def.id] ?? 0
      if (stacks <= 0 || !def.onDamaged) continue
      const back = def.onDamaged(stacks).amount
      events.push({
        type: 'statusTriggered',
        target,
        status: def.id,
        ...(target === 'enemy' ? { enemyIndex } : {}),
      })
      applyDamage(s, src.side, back, events, src.enemyIndex ?? 0, { reflect: false })
    }
    if (titBack > 0)
      applyDamage(s, src.side, titBack, events, src.enemyIndex ?? 0, { reflect: false })
  }
}

/**
 * 虚血：有虚血时第一张打中敌人的牌（手动打出或天命等自动打出）结算完后兑现——
 * 按这张牌让敌人实际失去的生命恢复，至多虚血值；全被格挡也照样失去虚血。重放的第二次此时已没有虚血
 * cardEvents：这张牌结算期间产生的事件
 */
export function cashPhantomHp(s: BattleState, cardEvents: GameEvent[], events: GameEvent[]) {
  const phantom = s.player.statuses.phantomHp ?? 0
  if (phantom <= 0 || s.player.hp <= 0) return
  const hits = cardEvents.filter((ev) => ev.type === 'damageDealt' && ev.target === 'enemy')
  if (hits.length === 0) return
  const dealt = hits.reduce((n, ev) => n + (ev.type === 'damageDealt' ? ev.amount : 0), 0)
  delete s.player.statuses.phantomHp
  events.push({ type: 'statusRemoved', target: 'player', status: 'phantomHp' })
  if (dealt > 0) heal(s, 'player', 0, Math.min(phantom, dealt), events)
}

export function applyBlock(
  s: BattleState,
  target: Side,
  amount: number,
  events: GameEvent[],
  enemyIndex = 0,
  /** 来自卡牌效果的格挡（遗物、状态、随从指挥等不算） */
  fromCard = false,
) {
  const t = target === 'player' ? s.player : s.enemies[enemyIndex]
  if (!t || (target === 'enemy' && s.enemies[enemyIndex]?.pendingExplosion)) return
  // 直觉：本回合卡牌获得的格挡不生效，存起来下回合开始再给（传说臂甲等到真正获得时才计数）
  if (fromCard && target === 'player' && (s.player.statuses.intuition ?? 0) > 0) {
    addStatus(s, 'player', 0, 'intuitionStore', amount, events)
    return
  }
  t.block += amount
  events.push({
    type: 'blockGained',
    target,
    amount,
    ...(target === 'enemy' ? { enemyIndex } : {}),
  })
  if (target === 'player') legendVestAdd(s, amount, events)
}

export const LEGEND_VEST_EVERY = 100

/** 传说臂甲：敌人受到的一切伤害（攻击、反伤、药水、中毒等，含被格挡吸收的部分）与玩家获得的格挡共用一个计数，每满 100 点得 1 层完美防御 */
function legendVestAdd(s: BattleState, amount: number, events: GameEvent[]) {
  if (amount <= 0 || !s.relics.includes('legendVest')) return
  const total = (s.relicState.legendVest ?? 0) + amount
  const layers = Math.floor(total / LEGEND_VEST_EVERY)
  s.relicState = { ...s.relicState, legendVest: total % LEGEND_VEST_EVERY }
  if (layers > 0) addStatus(s, 'player', 0, 'perfectGuard', layers, events)
}

export function heal(
  s: BattleState,
  side: Side,
  enemyIndex: number,
  amount: number,
  events: GameEvent[],
) {
  const t = side === 'player' ? s.player : s.enemies[enemyIndex]
  if (!t || (side === 'enemy' && !isAlive(s.enemies[enemyIndex]!))) return
  const max =
    side === 'player'
      ? s.player.maxHp
      : (s.enemies[enemyIndex]!.maxHpOverride ?? s.enemies[enemyIndex]!.def.maxHp)
  const gained = Math.max(0, Math.min(max - t.hp, amount))
  t.hp += gained
  // 实际没回复（已满血）就不发事件，否则界面会飘 "+0 ❤"、音效也会误响
  if (gained <= 0) return
  events.push({
    type: 'healed',
    target: side,
    amount: gained,
    ...(side === 'enemy' ? { enemyIndex } : {}),
  })
  if (side === 'player') fireRelics(s, 'onHealed', events)
}

/** 直接失去生命（中毒等）：无视格挡，不吃任何修正，不触发反伤 */
export function loseHp(
  s: BattleState,
  side: Side,
  enemyIndex: number,
  amount: number,
  events: GameEvent[],
) {
  const t = side === 'player' ? s.player : s.enemies[enemyIndex]
  if (!t || (side === 'enemy' && s.enemies[enemyIndex]?.pendingExplosion)) return
  let lost = Math.min(t.hp, amount)
  if (side === 'enemy') lost = shellAbsorb(s, enemyIndex, lost, events)
  t.hp -= lost
  if (side === 'enemy' && lost > 0) changeEnemyPhase(s, enemyIndex, events)
  if (side === 'enemy' && lost > 0) s.enemies[enemyIndex]!.hurtSinceAction = true
  events.push({
    type: 'damageDealt',
    target: side,
    amount: lost,
    blocked: 0,
    ...(side === 'enemy' && killInfo(s, enemyIndex, lost, amount)),
    ...(side === 'enemy' ? { enemyIndex } : {}),
  })
  if (side === 'enemy' && lost > 0 && t.hp <= 0) onEnemyDeath(s, enemyIndex, events)
  if (side === 'enemy') legendVestAdd(s, lost, events)
}

/**
 * 「跟着持有者走」的出手状态结算：玩家与敌人共用同一套，新增类似状态只改这里。
 * 约定：状态的数值修正在 statuses.ts / blades.ts 里按持有者的 statuses 算（calcAttack / attackMods），
 * 状态的"用后消耗"在这里按持有者结算，两处都不区分玩家还是敌人。
 */
export interface AttackSnapshot {
  shock: number
  vigor: number
}

/** 出手前记下一次性增益的层数：只有这一击之前就有的层数才会被这一击用掉（这一击自己给的不算） */
export function snapshotAttack(s: BattleState, side: Side, enemyIndex: number): AttackSnapshot {
  const st = ownerOf(s, side, enemyIndex)?.statuses ?? {}
  return { shock: st.shock ?? 0, vigor: st.vigor ?? 0 }
}

/** 英勇：持有者每打出一次攻击，获得 N 点格挡 */
export function guardOnAttack(s: BattleState, side: Side, enemyIndex: number, events: GameEvent[]) {
  const n = ownerOf(s, side, enemyIndex)?.statuses.bladeMaster ?? 0
  if (n > 0) applyBlock(s, side, n, events, enemyIndex)
}

/**
 * 出手结算完后，持有者用掉一次性增益。
 * damaging：这次出手含伤害（感电只被伤害消耗，-1 层）；attack：算攻击（活力只被攻击消耗，整体用掉）。
 */
export function consumeAttackBuffs(
  s: BattleState,
  side: Side,
  enemyIndex: number,
  before: AttackSnapshot,
  opts: { damaging: boolean; attack: boolean },
  events: GameEvent[],
) {
  const owner = ownerOf(s, side, enemyIndex)
  if (!owner) return
  if (before.shock > 0 && opts.damaging) shiftStatus(s, side, enemyIndex, 'shock', -1, events)
  if (before.vigor > 0 && opts.attack && opts.damaging) {
    delete owner.statuses.vigor
    events.push(removedEvent(side, 'vigor', enemyIndex))
  }
}
