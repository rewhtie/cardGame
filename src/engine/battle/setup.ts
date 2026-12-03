import { shuffle } from '../rng'
import { rawId, resolveCards, toInstanceIds } from '../enchant'
import { fireRelics, relicMaxEnergy, STIGMA_ID } from '../relics'
import { DOT_STATUSES, environId } from '../statuses'
import {
  addStatus,
  applyBlock,
  changeEnemyPhase,
  drawCards,
  isAlive,
  parasiteTotal,
  resolveCardEffect,
  runTiming,
  shiftStatus,
} from '../effects'
import type { BattleConfig, BattleState, DispatchResult, GameEvent } from '../types'
const DEFAULT_MAX_HP = 80
const DEFAULT_MAX_ENERGY = 3
const DEFAULT_HAND_SIZE = 5

export function startPlayerTurn(s: BattleState, events: GameEvent[]) {
  s.turn += 1
  s.phase = 'player'
  s.commanded = []
  s.turnAttacks = 0
  s.turnSkills = 0
  s.turnDiscarded = false
  delete s.discarded
  if ((s.player.statuses.steady ?? 0) <= 0 && (s.player.statuses.barricade ?? 0) <= 0)
    s.player.block = 0
  const energyDown = s.player.statuses.energyDown ?? 0
  const drawDown = s.player.statuses.drawDown ?? 0
  // 蓄能 / 备牌（松弛）：与能量不足 / 抽牌受限相抵
  const energyUp = s.player.statuses.energyUp ?? 0
  const drawUp = s.player.statuses.drawUp ?? 0
  s.player.energy = Math.max(0, s.player.maxEnergy - energyDown + energyUp)
  if (energyDown) shiftStatus(s, 'player', 0, 'energyDown', -energyDown, events)
  if (drawDown) shiftStatus(s, 'player', 0, 'drawDown', -drawDown, events)
  if (energyUp) shiftStatus(s, 'player', 0, 'energyUp', -energyUp, events)
  if (drawUp) shiftStatus(s, 'player', 0, 'drawUp', -drawUp, events)
  events.push({ type: 'turnStarted', turn: s.turn })
  runTiming(s, 'playerStart', events)
  s.enemies.forEach((enemy, enemyIndex) => {
    if (!isAlive(enemy)) return
    changeEnemyPhase(s, enemyIndex, events)
    for (const [status, stacks] of Object.entries(enemy.def.playerTurnStatuses ?? {})) {
      const delta = stacks - (enemy.statuses[status] ?? 0)
      if (delta) shiftStatus(s, 'enemy', enemyIndex, status, delta, events)
    }
  })
  if (s.player.hp <= 0) return
  // 直觉：上回合存下的格挡（此时直觉标记已清空，不会再被存走）
  const stored = s.player.statuses.intuitionStore ?? 0
  if (stored > 0) {
    delete s.player.statuses.intuitionStore
    events.push({ type: 'statusRemoved', target: 'player', status: 'intuitionStore' })
    applyBlock(s, 'player', stored, events)
  }
  turnStartPassives(s, 'player', 0, events)
  fireRelics(s, 'onTurnStart', events)
  drawCards(s, Math.max(0, s.handSize - drawDown + drawUp), events)
}

/** 回合开始的被动：瘟疫之喙（弃牌堆伤口 → 力量）、古树之躯（全场寄生 → 荆棘）。玩家、敌人带着都生效 */
export function turnStartPassives(
  s: BattleState,
  side: 'player' | 'enemy',
  idx: number,
  events: GameEvent[],
) {
  const st = side === 'player' ? s.player.statuses : s.enemies[idx]!.statuses
  const beak = st.plagueBeak ?? 0
  if (beak > 0) {
    const wounds = s.discardPile.filter((c) => c === 'wound').length
    addStatus(s, side, idx, 'strength', Math.floor(wounds / 3) * beak, events)
  }
  // 环境·X：给全场（玩家与所有存活敌人，含自身）施加 X
  for (const { id } of DOT_STATUSES) {
    const n = st[environId(id)] ?? 0
    if (n <= 0) continue
    addStatus(s, 'player', 0, id, n, events)
    s.enemies.forEach((e, i) => isAlive(e) && addStatus(s, 'enemy', i, id, n, events))
  }
  const body = st.ancientBody ?? 0
  if (body > 0) addStatus(s, side, idx, 'thorns', Math.floor(parasiteTotal(s) / 4) * body, events)
}

export function createBattle(config: BattleConfig): DispatchResult {
  // 武器库：攻击牌按实例编号，打出时只升级这一张
  const armory = config.relics?.includes('armory')
  const deck = toInstanceIds(config.deck, config.cards).map((id, i) =>
    armory && !id.includes('#') && config.cards[rawId(id)]?.kind === 'attack' ? `${id}#${i}` : id,
  )
  const [shuffled, rngState] = shuffle(deck, config.seed >>> 0)
  // 固有：开局先抽到手里（洗牌之后把固有牌挪到抽牌堆顶）
  const cards = resolveCards(config.cards, deck)
  const innate = (id: string) => !!cards[id]?.innate
  const drawPile = [...shuffled.filter(innate), ...shuffled.filter((c) => !innate(c))]
  const maxHp = config.playerMaxHp ?? DEFAULT_MAX_HP
  const relics = config.relics ?? []
  const maxEnergy = (config.maxEnergy ?? DEFAULT_MAX_ENERGY) + relicMaxEnergy(relics)
  const s: BattleState = {
    turn: 0,
    phase: 'player',
    player: {
      hp: config.playerHp ?? maxHp,
      maxHp,
      block: 0,
      energy: maxEnergy,
      maxEnergy,
      statuses: {},
    },
    enemies: (config.enemies ?? (config.enemy ? [config.enemy] : [])).map((def) => ({
      def,
      hp: def.maxHp,
      block: def.startStatuses?.barricade ?? 0,
      intentIndex: 0,
      statuses: { ...def.startStatuses },
    })),
    cards,
    evolveCounts: {},
    originalDeck: [...config.deck],
    deckOrigins: Object.fromEntries(
      deck.flatMap((id, i) => (id === `${config.deck[i]}#${i}` ? [[id, i]] : [])),
    ),
    removedDeckIndices: [],
    playerGeneratedStatuses: 0,
    drawPile,
    hand: [],
    discardPile: [],
    exhaustPile: [],
    handSize: config.handSize ?? DEFAULT_HAND_SIZE,
    relics,
    relicState: { ...config.relicState },
    rngState,
    gold: config.playerGold ?? 0,
    ...(config.discoverPool && { discoverPool: config.discoverPool }),
    ...(config.chipPool && { chipPool: config.chipPool }),
  }
  const events: GameEvent[] = []
  fireRelics(s, 'onBattleStart', events)
  applyStigma(s, config, events)
  startPlayerTurn(s, events)
  return { state: s, events }
}

/** 圣痕：开战时把献祭的能力牌（按它升级 / 附魔后的样子）免费结算一次，不经过出牌流程 */
function applyStigma(s: BattleState, config: BattleConfig, events: GameEvent[]) {
  const id = config.stigmaCard
  if (!id || !s.relics.includes(STIGMA_ID)) return
  const card = resolveCards(config.cards, [id])[id]
  if (!card) return
  for (const effect of card.effects) resolveCardEffect(s, card, effect, events, 0, 0)
}
