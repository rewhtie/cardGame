import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { cardPlayBlock } from '@/engine/cardRules'
import type { Action, BattleState } from '@/engine/types'

/**
 * 拖拽出牌：把卡牌拖到敌人身上打出；自身牌拖到手牌区以上松手即可。
 * 同时负责"消耗手牌中状态牌"的选牌模式。
 */
export function useCardDrag(opts: {
  state: () => BattleState
  readonly: () => boolean
  toStage: (x: number, y: number) => { x: number; y: number }
  emit: (action: Action) => void
}) {
  const isOver = computed(() => opts.state().phase === 'won' || opts.state().phase === 'lost')
  const livingCount = computed(() => opts.state().enemies.filter((e) => e.hp > 0).length)

  // ---- 拖拽出牌：把卡牌拖到敌人身上打出；自身牌拖到手牌区以上松手即可 ----
  /** 超过这个位移才算拖拽；取 10 而不是 6：点一下手抖几像素不该被当成拖拽，否则松手时既不打出也没反馈 */
  const DRAG_THRESHOLD = 10
  /** 手牌区上沿（设计像素）；松手位置高于此线，自身牌才会打出 */
  const HAND_TOP = 470

  const root = ref<HTMLElement | null>(null)
  const drag = ref<{
    index: number
    startX: number
    startY: number
    x: number
    y: number
    active: boolean
  } | null>(null)
  const hoverEnemy = ref<number | null>(null)

  /** 选牌模式：打出「消耗手牌中状态牌」的牌后，等玩家点一张状态牌；点别处取消 */
  const pickMode = ref<{ handIndex: number } | null>(null)
  const needsPick = (cardId: string | undefined) =>
    !!cardId && !!opts.state().cards[cardId]?.effects.some((e) => e.type === 'exhaustStatusCard')
  const pickable = computed(() => {
    const m = pickMode.value
    if (!m) return []
    return opts
      .state()
      .hand.flatMap((id, i) =>
        i !== m.handIndex && opts.state().cards[id]?.rarity === 'status' ? [i] : [],
      )
  })
  /** 出牌；需要选状态牌的牌先进入选牌模式，手里没有状态牌就打不出 */
  function playOrPick(handIndex: number, target?: number) {
    if (needsPick(opts.state().hand[handIndex])) {
      const has = opts
        .state()
        .hand.some((id, i) => i !== handIndex && opts.state().cards[id]?.rarity === 'status')
      if (has) pickMode.value = { handIndex }
      return
    }
    opts.emit({ type: 'playCard', handIndex, ...(target !== undefined && { target }) })
  }
  watch(
    () => opts.state().hand,
    () => (pickMode.value = null),
  )

  const dragCard = computed(() =>
    drag.value ? opts.state().cards[opts.state().hand[drag.value.index] ?? ''] : undefined,
  )
  const dragAimsEnemy = computed(() => drag.value?.active && dragCard.value?.target === 'enemy')

  /** 舞台被 CSS 整体缩放，屏幕坐标需换算回设计像素 */
  function toStage(clientX: number, clientY: number) {
    const el = root.value
    if (!el) return { x: clientX, y: clientY }
    const rect = el.getBoundingClientRect()
    const k = el.offsetWidth ? rect.width / el.offsetWidth : 1
    return { x: (clientX - rect.left) / k, y: (clientY - rect.top) / k }
  }

  function enemyUnder(clientX: number, clientY: number): number | null {
    const hit = document.elementFromPoint(clientX, clientY)?.closest('[data-enemy-index]')
    if (!hit) return null
    const i = Number(hit.getAttribute('data-enemy-index'))
    const enemy = opts.state().enemies[i]
    // 被保护的敌人不能被单体牌选中
    return enemy && enemy.hp > 0 && !((enemy.statuses.guarded ?? 0) > 0) ? i : null
  }

  function onPress(index: number, e: PointerEvent) {
    if (opts.readonly() || isOver.value || opts.state().phase !== 'player' || opts.state().pending)
      return
    if (pickMode.value) {
      const m = pickMode.value
      pickMode.value = null
      if (pickable.value.includes(index))
        opts.emit({ type: 'playCard', handIndex: m.handIndex, pick: index })
      return
    }
    const card = opts.state().cards[opts.state().hand[index] ?? '']
    if (!card || cardPlayBlock(opts.state(), card)) return
    const p = toStage(e.clientX, e.clientY)
    drag.value = { index, startX: p.x, startY: p.y, x: p.x, y: p.y, active: false }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onRelease)
    window.addEventListener('pointercancel', stopDrag)
  }

  function onMove(e: PointerEvent) {
    const d = drag.value
    if (!d) return
    const p = toStage(e.clientX, e.clientY)
    d.x = p.x
    d.y = p.y
    if (!d.active && Math.hypot(p.x - d.startX, p.y - d.startY) > DRAG_THRESHOLD) d.active = true
    // 只有需要指定敌人的牌才判目标：自身牌往上拖时扫过怪物，怪物不该亮起来
    const card = opts.state().cards[opts.state().hand[d.index] ?? '']
    hoverEnemy.value =
      d.active && card?.target === 'enemy' ? enemyUnder(e.clientX, e.clientY) : null
    drag.value = { ...d }
  }

  function onRelease(e: PointerEvent) {
    const d = drag.value
    stopDrag()
    if (!d) return
    const card = opts.state().cards[opts.state().hand[d.index] ?? '']
    if (!card) return

    if (!d.active) {
      // 单击：不需要选目标时直接打出（自身牌，或只剩一只敌人）
      if (card.target !== 'enemy' || livingCount.value <= 1) playOrPick(d.index)
      return
    }

    if (card.target === 'enemy') {
      const target = enemyUnder(e.clientX, e.clientY)
      if (target !== null) playOrPick(d.index, target)
    } else if (toStage(e.clientX, e.clientY).y < HAND_TOP) {
      playOrPick(d.index)
    }
  }

  function stopDrag() {
    drag.value = null
    hoverEnemy.value = null
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onRelease)
    window.removeEventListener('pointercancel', stopDrag)
  }

  onBeforeUnmount(stopDrag)

  return {
    HAND_TOP,
    drag,
    hoverEnemy,
    pickMode,
    pickable,
    dragCard,
    dragAimsEnemy,
    onPress,
    livingCount,
  }
}
