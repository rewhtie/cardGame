import { cardPlayBlock } from '@/engine/cardRules'
import { progressOf } from '@/engine/enchant'
import { previewDamage } from '@/engine/preview'
import { displayCost } from '@/engine/swordSaint'
import type { BattleState, CardDef } from '@/engine/types'

export interface HandCardView {
  card: CardDef
  /** 手牌里的下标 */
  index: number
  /** 显示费用（剑意 / 剑流让牌免费时是 0） */
  cost: number | 'X'
  /** 成长进度：战斗内按实例计数 */
  progress: number
  /** 卡面每段「造成 N 点伤害」的最终值（与打出时同口径） */
  damages: number[]
  playable: boolean
  blockedReason: string | undefined
}

/**
 * 手牌在界面上的显示数据。手牌渲染和长按放大预览共用这一份，
 * 两处显示的伤害 / 费用 / 可打出状态才永远一致。
 */
export function describeHandCard(opts: {
  state: BattleState
  card: CardDef
  index: number
  /** 手牌里的牌 id（带附魔 / 成长后缀），用来取成长进度 */
  handId: string
  energy: number
  /** 拖拽中指向的敌人：只有这一张牌按目标算伤害，其余按无目标算 */
  targetIndex?: number
}): HandCardView {
  const { state, card, index, handId, energy, targetIndex } = opts
  const cost = displayCost(state, card)
  const blockedReason = cardPlayBlock(state, card)
  return {
    card,
    index,
    cost,
    progress: state.evolveCounts?.[handId] ?? progressOf(handId),
    damages: previewDamage(state, card, targetIndex, energy),
    playable:
      !card.unplayable && !blockedReason && (cost === 'X' || cost <= energy),
    blockedReason,
  }
}
