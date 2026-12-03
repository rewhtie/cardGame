import {
  adjacentAlly,
  attackBonusAt,
  currentIntent,
  intentIndexAt,
  lifeShareTarget,
  priorityLifeShare,
  reformDots,
  reformReady,
  revivalTarget,
} from '../intents'
import { enemyAttack } from '../blades'
import { fireRelics } from '../relics'
import { STATUSES, calcBlock } from '../statuses'
import {
  HOLD_PREFIX,
  addCardsToDiscard,
  addCardsToPile,
  addStatus,
  applyBlock,
  applyDamage,
  beginExplosion,
  changeEnemyPhase,
  consumeAttackBuffs,
  draft,
  dropOrphanedLifeShare,
  exhaustCard,
  firstTargetableEnemy,
  guardOnAttack,
  heal,
  isAlive,
  isCombatRemaining,
  livingCount,
  loseHp,
  onEnemyDeath,
  regroupSplit,
  releaseHolds,
  runTiming,
  shiftStatus,
  snapshotAttack,
  spawnCardInstance,
  spawnEnemy,
  spearStrip,
  splitEnemies,
  willSplit,
} from '../effects'
import { endBattleIfOver, invalid, restoreDrained, restoreId, restoreOverdraft } from './shared'
import { startPlayerTurn, turnStartPassives } from './setup'
import type { BattleState, DispatchResult, GameEvent, IntentAction } from '../types'
const COMMAND_AMOUNT = 6

export function command(
  state: BattleState,
  index: number,
  choice: 'block' | 'attack' | 'devote',
): DispatchResult {
  if (state.phase !== 'player') return invalid(state, '当前不是玩家回合')
  const minion = state.minions?.[index]
  if (!minion || minion.hp <= 0) return invalid(state, '随从无效')
  if (state.commanded?.includes(index)) return invalid(state, '这只随从本回合已指挥过')
  const s = draft(state)
  const events: GameEvent[] = [{ type: 'commanded', minion: index, choice }]
  const m = s.minions![index]!
  s.commanded = [...(s.commanded ?? []), index]
  if (choice === 'block')
    applyBlock(s, 'player', calcBlock(COMMAND_AMOUNT, s.player.statuses), events)
  else if (choice === 'attack') {
    const target = firstTargetableEnemy(s)
    if (target >= 0)
      applyDamage(s, 'enemy', COMMAND_AMOUNT, events, target, { source: { side: 'player' } })
  } else {
    m.hp -= COMMAND_AMOUNT
    heal(s, 'player', 0, COMMAND_AMOUNT, events)
    if (m.hp <= 0) events.push({ type: 'minionDied', minion: index })
  }
  endBattleIfOver(s, events)
  return { state: s, events }
}

/** 蓄势：每在手里保留一回合，第一段伤害 +retainGrow；按实例各自累积 */
function growRetained(s: BattleState, id: string): string {
  const def = s.cards[id]
  const grow = def?.retainGrow
  if (!def || !grow) return id
  let done = false
  const effects = def.effects.map((e) => {
    if (done || e.type !== 'damage') return e
    done = true
    return { ...e, amount: e.amount + grow }
  })
  const first = effects.find((e) => e.type === 'damage')
  const text =
    first && first.type === 'damage' ? def.text.replace(/\d+/, String(first.amount)) : def.text
  const newId = id.includes('#') ? id : spawnCardInstance(s, id, 'g')
  s.cards = { ...s.cards, [newId]: { ...def, id: newId, effects, text } }
  return newId
}

export function endTurn(state: BattleState): DispatchResult {
  if (state.phase !== 'player') return invalid(state, '当前不是玩家回合')
  if (state.pending) return invalid(state, '请先完成当前的选择')

  const s = draft(state)
  const events: GameEvent[] = []

  // 发现的牌只在本回合免费
  for (const id of s.discovered ?? []) {
    const base = s.cards[id.split('#')[0] as string]
    if (s.cards[id] && base) s.cards = { ...s.cards, [id]: { ...s.cards[id]!, cost: base.cost } }
  }
  delete s.discovered

  for (const id of s.hand) {
    const card = s.cards[id]
    const lose = card?.endTurnLoseHp
    if (lose) {
      events.push({ type: 'cardTriggered', cardId: id })
      loseHp(s, 'player', 0, lose, events)
    }
    const gold = card?.endTurnLoseGold
    if (gold) {
      const amount = Math.min(s.gold, gold)
      if (amount > 0) {
        events.push({ type: 'cardTriggered', cardId: id })
        s.gold -= amount
        events.push({ type: 'goldLost', amount })
      }
    }
  }
  for (const id of [...s.hand]) {
    if (s.cards[id]?.endTurnReplicate) {
      events.push({ type: 'cardTriggered', cardId: id })
      addCardsToPile(s, restoreId(id), 1, events, 'discard', 'player')
    }
  }
  // 虚无：回合结束还在手里就消耗（优先于保留）
  const faded = s.hand.filter((id) => s.cards[id]?.ethereal)
  for (const id of faded) {
    exhaustCard(s, restoreId(id), events, false)
    events.push({ type: 'cardExhausted', cardId: id })
  }
  const rest = s.hand.filter((id) => !s.cards[id]?.ethereal)
  const kept = rest.filter((id) => s.cards[id]?.retain)
  const dropped = rest.filter((id) => !s.cards[id]?.retain)
  events.push({ type: 'handDiscarded', count: dropped.length })
  for (const id of dropped) events.push({ type: 'cardDiscarded', cardId: id })
  s.discardPile.push(...dropped.map(restoreId))
  s.hand = kept.map((id) => growRetained(s, id))

  fireRelics(s, 'onTurnEnd', events)
  restoreDrained(s, events)
  restoreOverdraft(s, events)
  runTiming(s, 'playerEnd', events)

  s.phase = 'enemy'
  const actionEligible = new Set(s.enemies.filter(isAlive))
  s.enemies.forEach((enemy, enemyIndex) => {
    const pending = enemy.pendingExplosion
    if (!pending || pending.dueTurn > s.turn || s.player.hp <= 0) return
    events.push({
      type: 'enemyActed',
      enemyIndex,
      intent: { type: 'explode', damage: pending.damage },
    })
    applyDamage(s, 'player', pending.damage, events)
    delete enemy.pendingExplosion
    onEnemyDeath(s, enemyIndex, events, true)
    events.push({ type: 'enemyExploded', enemyIndex, damage: pending.damage })
  })
  // 即将分裂的敌人意图被打断：本回合不行动，直接分裂（在行动前判定，避免召唤等改变数量）
  const splitting = new Set(
    s.enemies.flatMap((enemy, i) => (willSplit(enemy, livingCount(s)) ? [i] : [])),
  )
  runTiming(s, 'enemyStart', events)
  // 敌方回合开始：寄生等状态长层（在任何敌人行动之前）
  s.enemies.forEach((enemy, enemyIndex) => {
    if (!isAlive(enemy)) return
    // 营养：这次自增改为当前层数的 10%（至少比平时多 1 层），随后清零
    const fed = (enemy.statuses.nutrient ?? 0) > 0
    if (fed) {
      delete enemy.statuses.nutrient
      events.push({ type: 'statusRemoved', target: 'enemy', status: 'nutrient', enemyIndex })
    }
    for (const def of STATUSES) {
      const cur = enemy.statuses[def.id] ?? 0
      if (!def.turnStartGrow || cur <= 0) continue
      const grow =
        fed && def.id === 'parasite'
          ? Math.max(def.turnStartGrow + 1, Math.floor(cur * 0.1))
          : def.turnStartGrow
      // 生根：谁带着都算（玩家或任一敌人身上的层数累加）
      const root =
        def.id === 'parasite'
          ? (s.player.statuses.rootGrow ?? 0) +
            s.enemies.reduce((n, e) => n + (isAlive(e) ? (e.statuses.rootGrow ?? 0) : 0), 0)
          : 0
      addStatus(s, 'enemy', enemyIndex, def.id, grow + root, events)
    }
    turnStartPassives(s, 'enemy', enemyIndex, events)
  })
  s.enemies.forEach((enemy) => {
    if ((enemy.statuses.steady ?? 0) <= 0 && (enemy.statuses.barricade ?? 0) <= 0) enemy.block = 0
  })
  const actionOrder = s.enemies
    .map((enemy, enemyIndex) => ({ enemy, enemyIndex }))
    .sort((a, b) => (b.enemy.def.actionPriority ?? 0) - (a.enemy.def.actionPriority ?? 0))
  actionOrder.forEach(({ enemy, enemyIndex }) => {
    if (
      !actionEligible.has(enemy) ||
      !isAlive(enemy) ||
      enemy.revivedTurn === s.turn ||
      s.player.hp <= 0 ||
      splitting.has(enemyIndex)
    )
      return
    // 临时荆棘、保护等「到下次行动前」的效果在这里结束（晕眩跳过行动也算）
    releaseHolds(s, enemyIndex, events)
    // 敌人在意图之前结算并衰减：圆盾在意图里加的易伤才能撑过下一个玩家回合
    runTiming(s, 'enemyStart', events, enemyIndex)
    if (!isAlive(enemy)) return
    // 晕眩可叠加：每层跳过一次行动，用完一层 -1，减到 0 移除
    const stunStacks = enemy.statuses.stunned ?? 0
    if (stunStacks > 0) {
      shiftStatus(s, 'enemy', enemyIndex, 'stunned', -1, events)
      if (enemy.def.stunPhase && !enemy.stunPhaseChanged) {
        const phase = enemy.def.stunPhase
        enemy.stunPhaseChanged = true
        for (const id of phase.removeStatuses ?? []) {
          if (enemy.statuses[id] === undefined) continue
          delete enemy.statuses[id]
          events.push({ type: 'statusRemoved', target: 'enemy', status: id, enemyIndex })
        }
        enemy.def = {
          ...enemy.def,
          intents: phase.intents,
          loopFrom: phase.loopFrom,
          evenTurnActions: phase.evenTurnActions,
          startStatuses: { ...phase.startStatuses },
        }
        for (const [id, stacks] of Object.entries(phase.startStatuses ?? {})) {
          addStatus(s, 'enemy', enemyIndex, id, stacks, events)
        }
        enemy.turns = 0
        enemy.intentIndex = 0
      }
      return
    }
    const actingDef = enemy.def
    const sharingPriority =
      priorityLifeShare(enemy, s.enemies) ||
      !!revivalTarget(enemy, s.enemies) ||
      !!enemy.shellPending
    const shelling =
      !!enemy.shellPending &&
      !priorityLifeShare(enemy, s.enemies) &&
      !revivalTarget(enemy, s.enemies)
    const intent = currentIntent(enemy, s.enemies)
    const reformed = reformReady(enemy)
    if (!intent) return
    if (shelling) delete enemy.shellPending
    events.push({ type: 'enemyActed', intent, enemyIndex })
    // 主动作之后依次执行 also（同一回合的多个动作）；中途逃跑或玩家倒下则停止
    for (const act of [intent, ...(intent.also ?? [])] as IntentAction[]) {
      if (s.player.hp <= 0 || !isAlive(enemy) || enemy.def !== actingDef) break
      runIntentAction(act)
    }
    function runIntentAction(intent: IntentAction) {
      switch (intent.type) {
        case 'attack': {
          const hits = Math.max(1, intent.hits ?? 1)
          // 讹诈扣上限也算"造成损伤"，完美防御 / 舍身按生命 + 上限的变化一起判断
          const hpBefore = s.player.hp + s.player.maxHp
          for (
            let h = 0;
            h < hits && s.player.hp > 0 && isAlive(enemy) && enemy.def === actingDef;
            h++
          ) {
            const base = intent.damage + attackBonusAt(enemy.def, enemy.turns ?? 0)
            // 传说中的长枪：敌人带着也一样，出手前剥掉玩家一个增益，自己本回合获得等量英勇
            if ((enemy.statuses.legendSpear ?? 0) > 0)
              spearStrip(s, 'player', 0, 'enemy', enemyIndex, events)
            // 感电 / 活力 / 英勇：敌人带着也一样，与玩家出牌共用同一套结算（见 effects.ts）
            const before = snapshotAttack(s, 'enemy', enemyIndex)
            const dmg = enemyAttack(base, enemy, s.player).damage
            const perfect = dmg > 0 && s.player.block >= dmg
            applyDamage(s, 'player', base, events, 0, { source: { side: 'enemy', enemyIndex } })
            if (perfect) {
              events.push({ type: 'perfectBlock' })
              fireRelics(s, 'onPerfectBlock', events, enemyIndex)
            }
            consumeAttackBuffs(
              s,
              'enemy',
              enemyIndex,
              before,
              { damaging: true, attack: true },
              events,
            )
            guardOnAttack(s, 'enemy', enemyIndex, events)
          }
          // 完美防御：这次攻击（所有段）没有造成生命损伤（含伤害为 0），攻击者晕眩一回合
          // 舍身（敌人自带）与完美防御（玩家身上）都以此为条件
          const noHpLoss = s.player.hp + s.player.maxHp >= hpBefore
          const guardStun = enemy.statuses.carapace ? 1 : 0
          const stun = Math.max(
            noHpLoss ? Math.max(guardStun, Math.min(1, s.player.statuses.perfectGuard ?? 0)) : 0,
            intent.selfStun ?? 0,
          )
          if (stun > 0) {
            addStatus(
              s,
              'enemy',
              enemyIndex,
              'stunned',
              intent.selfStun ? Math.max(0, stun - (enemy.statuses.stunned ?? 0)) : stun,
              events,
            )
          }
          if (intent.addCards) {
            if (intent.addCards.to === 'draw')
              addCardsToPile(s, intent.addCards.cardId, intent.addCards.count, events, 'draw')
            else addCardsToDiscard(s, intent.addCards.cardId, intent.addCards.count, events)
          }
          break
        }
        case 'defend':
        case 'heal': {
          const pair = intent.target === 'selfAndAlly' ? adjacentAlly(s.enemies, enemyIndex) : -1
          s.enemies.forEach((ally, index) => {
            if (
              !isAlive(ally) ||
              (intent.target !== 'allAllies' && index !== enemyIndex && index !== pair)
            )
              return
            if (intent.type === 'defend') applyBlock(s, 'enemy', intent.block, events, index)
            else heal(s, 'enemy', index, intent.amount, events)
          })
          break
        }
        case 'protect': {
          const ally = adjacentAlly(s.enemies, enemyIndex)
          if (ally < 0) break
          enemy.guarding = ally
          addStatus(s, 'enemy', ally, 'guarded', 1, events)
          break
        }
        case 'deathStrike':
          runIntentAction({ type: 'attack', damage: intent.damage })
          if (!isAlive(enemy)) break
          events.push({
            type: 'damageDealt',
            target: 'enemy',
            enemyIndex,
            amount: enemy.hp,
            blocked: 0,
          })
          enemy.hp = 0
          enemy.block = 0
          onEnemyDeath(s, enemyIndex, events)
          break
        case 'shareLife': {
          const ally = lifeShareTarget(enemy, s.enemies)
          if (!ally) break
          const high = enemy.hp >= ally.hp ? enemy : ally
          const low = high === enemy ? ally : enemy
          const transfer = Math.min(
            Math.floor((high.hp - low.hp) / 2),
            Math.max(0, (low.maxHpOverride ?? low.def.maxHp) - low.hp),
          )
          high.hp -= transfer
          low.hp += transfer
          for (const target of [enemy, ally]) {
            const index = s.enemies.indexOf(target)
            applyBlock(s, 'enemy', transfer, events, index)
            changeEnemyPhase(s, index, events)
          }
          break
        }
        case 'sacrificeExplosion': {
          const payment = enemy.hp
          events.push({
            type: 'damageDealt',
            target: 'enemy',
            enemyIndex,
            amount: payment,
            blocked: enemy.block,
          })
          beginExplosion(s, enemyIndex, payment, events)
          break
        }
        case 'explode':
          applyDamage(s, 'player', intent.damage, events)
          enemy.hp = 0
          onEnemyDeath(s, enemyIndex, events, true)
          events.push({ type: 'enemyExploded', enemyIndex, damage: intent.damage })
          break
        case 'regroup':
          if (enemy.splitParent !== undefined)
            regroupSplit(s, enemy.splitParent, intent.ratio, events)
          break
        case 'revive': {
          const target = revivalTarget(enemy, s.enemies)
          const rule = enemy.def.revival
          if (!target || !rule) break
          target.hp = Math.max(
            1,
            Math.floor((target.maxHpOverride ?? target.def.maxHp) * rule.hpRatio),
          )
          target.block = 0
          target.statuses = { ...target.def.startStatuses }
          target.turns = 0
          target.intentIndex = 0
          target.deathHandled = false
          delete target.deathOrder
          target.revivedTurn = s.turn
          enemy.revivesUsed = (enemy.revivesUsed ?? 0) + 1
          events.push({
            type: 'enemyRevived',
            enemyIndex: s.enemies.indexOf(target),
            amount: target.hp,
          })
          break
        }
        case 'debuff':
          addStatus(s, 'player', 0, intent.status, intent.stacks, events)
          if (intent.target === 'all')
            s.enemies.forEach(
              (e, i) =>
                isAlive(e) && addStatus(s, 'enemy', i, intent.status, intent.stacks, events),
            )
          break
        case 'buff':
          for (const index of [
            enemyIndex,
            intent.target === 'selfAndAlly' ? adjacentAlly(s.enemies, enemyIndex) : -1,
          ]) {
            const owner = s.enemies[index]
            if (!owner || !isAlive(owner)) continue
            addStatus(s, 'enemy', index, intent.status, intent.stacks, events)
            if (intent.untilNextAction)
              owner.statuses[HOLD_PREFIX + intent.status] =
                (owner.statuses[HOLD_PREFIX + intent.status] ?? 0) + intent.stacks
          }
          break
        case 'addCards':
          addCardsToPile(s, intent.cardId, intent.count, events, intent.to)
          break
        case 'idle':
          break
        case 'summon':
          spawnEnemy(s, intent.enemy, events)
          break
        case 'steal': {
          const amount = Math.min(s.gold, intent.amount)
          s.gold -= amount
          enemy.stolenGold = (enemy.stolenGold ?? 0) + amount
          events.push({ type: 'goldStolen', amount, enemyIndex })
          break
        }
        case 'flee':
          enemy.hp = 0
          enemy.fled = true
          events.push({ type: 'enemyFled', enemyIndex })
          if (!s.enemies.some(isCombatRemaining)) s.escaped = true
          else dropOrphanedLifeShare(s, events)
          break
      }
    }
    if (isAlive(enemy)) runTiming(s, 'enemyEnd', events, enemyIndex)
    // 环境改造：这次行动前没受伤就累计一次（受伤不清零）；爆发后清零，下次爆发层数递增
    if (reformDots(enemy).length > 0) {
      if (reformed) {
        enemy.quietTurns = 0
        enemy.reformBursts = (enemy.reformBursts ?? 0) + 1
      } else if (!enemy.hurtSinceAction) enemy.quietTurns = (enemy.quietTurns ?? 0) + 1
    }
    enemy.hurtSinceAction = false
    if (isAlive(enemy) && enemy.def === actingDef && !sharingPriority) {
      enemy.turns = (enemy.turns ?? 0) + 1
      enemy.intentIndex = intentIndexAt(enemy.def, enemy.turns)
    }
  })

  if (s.player.hp > 0) runTiming(s, 'enemyEnd', events)
  if (s.player.hp > 0) splitEnemies(s, events)
  if (!endBattleIfOver(s, events)) {
    const pre = draft(s)
    startPlayerTurn(s, events)
    endBattleIfOver(s, events)
    return { state: s, events, pre }
  }
  return { state: s, events }
}
