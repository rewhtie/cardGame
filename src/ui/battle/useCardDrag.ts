import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { cardPlayBlock } from '@/engine/cardRules'
import { useStageLayout } from '@/composables/useStageLayout'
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
  /**
   * 手牌区上沿（设计像素）；松手位置高于此线，自身牌才会打出。
   * 画布高度会变（手机横屏紧凑模式压到 600–720），写死 470 在矮画布上会正好落进手牌区里，
   * 所以按「手牌行上沿再上移 114px」算：设计高度 720 时仍是原来的 470。
   */
  const { designHeight } = useStageLayout()
  const HAND_TOP = computed(() => designHeight.value - 112 - 24 - 114)

  const drag = ref<{
    index: number
    /** 认准按下它的那根指针：多指操作时别的指头不该改写 / 结束这次拖拽 */
    pointerId: number
    startX: number
    startY: number
    x: number
    y: number
    active: boolean
    /** 这张牌现在打不出（敌方回合 / 演出中 / 费用不够 / 牌序限制）：
     *  仍然允许长按看牌，但不判定拖拽、松手也不打出 */
    blocked: boolean
    /** 这一按期间已经弹出过放大预览：松手只算看牌，不打出 */
    previewShown: boolean
  } | null>(null)
  const hoverEnemy = ref<number | null>(null)

  /** 长按放大预览：手机没有悬浮，按住手牌不动 420ms 摊开一张大牌看；松手也不会打出这张牌 */
  const preview = ref<{ index: number } | null>(null)
  const PREVIEW_DELAY = 420
  let previewTimer = 0
  function clearPreviewTimer() {
    if (!previewTimer) return
    clearTimeout(previewTimer)
    previewTimer = 0
  }
  function closePreview() {
    preview.value = null
  }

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
    () => {
      pickMode.value = null
      // 手牌变了（打出 / 抽牌），放大预览的牌可能已经不在了，直接收起
      closePreview()
    },
  )

  const dragCard = computed(() =>
    drag.value ? opts.state().cards[opts.state().hand[drag.value.index] ?? ''] : undefined,
  )
  const dragAimsEnemy = computed(() => drag.value?.active && dragCard.value?.target === 'enemy')

  /**
   * 舞台被 CSS 整体缩放，屏幕坐标必须换算回设计像素再比较（松手判定线 HAND_TOP 是设计像素）。
   * 换算交给 BattleView 传进来的 toStage —— 这里的组件根本拿不到那个 DOM 节点，
   * 自己按 1 倍坐标算会让判定线和箭头在缩放后全部偏掉。
   */
  const toStage = opts.toStage

  function enemyUnder(clientX: number, clientY: number): number | null {
    const hit = document.elementFromPoint(clientX, clientY)?.closest('[data-enemy-index]')
    if (!hit) return null
    const i = Number(hit.getAttribute('data-enemy-index'))
    const enemy = opts.state().enemies[i]
    // 被保护的敌人不能被单体牌选中
    return enemy && enemy.hp > 0 && !((enemy.statuses.guarded ?? 0) > 0) ? i : null
  }

  function onPress(index: number, e: PointerEvent) {
    if (pickMode.value) {
      const m = pickMode.value
      pickMode.value = null
      if (pickable.value.includes(index))
        opts.emit({ type: 'playCard', handIndex: m.handIndex, pick: index })
      return
    }
    const card = opts.state().cards[opts.state().hand[index] ?? '']
    if (!card) return
    // 一次只认一根指针：拖拽中又来一次按下（多指 / 另一只鼠标键），不要顶掉正在进行的拖拽
    if (drag.value) return
    // 鼠标只响应左键；触摸 / 笔的 button 也是 0
    if (e.pointerType === 'mouse' && e.button !== 0) return
    // 不能出牌时也允许按下去看牌（长按放大），只是松手不会打出
    const blocked =
      opts.readonly() ||
      isOver.value ||
      opts.state().phase !== 'player' ||
      !!opts.state().pending ||
      !!cardPlayBlock(opts.state(), card)
    const p = toStage(e.clientX, e.clientY)
    drag.value = {
      index,
      pointerId: e.pointerId,
      startX: p.x,
      startY: p.y,
      x: p.x,
      y: p.y,
      active: false,
      blocked,
      previewShown: false,
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onRelease)
    window.addEventListener('pointercancel', onCancel)
    // 触摸才做长按：鼠标有悬浮，长按反而会把拖拽卡住
    if (e.pointerType !== 'mouse') {
      clearPreviewTimer()
      previewTimer = window.setTimeout(() => {
        previewTimer = 0
        const cur = drag.value
        if (!cur || cur.active) return
        cur.previewShown = true
        preview.value = { index }
        // 触发一下震动做反馈（iOS 不支持，忽略即可）
        navigator.vibrate?.(12)
      }, PREVIEW_DELAY)
    }
  }

  function onMove(e: PointerEvent) {
    const d = drag.value
    if (!d || e.pointerId !== d.pointerId) return
    const p = toStage(e.clientX, e.clientY)
    const moved = Math.hypot(p.x - d.startX, p.y - d.startY)
    // 大牌已经摊开了：手指只是抖一下就当没发生；真的拖动起来就收起大牌，继续正常出牌
    if (preview.value) {
      if (moved <= DRAG_THRESHOLD) return
      d.previewShown = false
      preview.value = null
    }
    d.x = p.x
    d.y = p.y
    if (!d.active && !d.blocked && moved > DRAG_THRESHOLD) {
      d.active = true
      // 开始拖了就不是长按，别等计时器再弹预览
      clearPreviewTimer()
    }
    // 只有需要指定敌人的牌才判目标：自身牌往上拖时扫过怪物，怪物不该亮起来
    const card = opts.state().cards[opts.state().hand[d.index] ?? '']
    hoverEnemy.value =
      d.active && card?.target === 'enemy' ? enemyUnder(e.clientX, e.clientY) : null
    drag.value = { ...d }
  }

  function onRelease(e: PointerEvent) {
    const d = drag.value
    // 别的指头松手不算结束，继续等按下的那根
    if (!d || e.pointerId !== d.pointerId) return
    stopDrag()
    const card = opts.state().cards[opts.state().hand[d.index] ?? '']
    if (!card) return
    // 长按预览已经弹出来了：这一下只算看牌，松手不打出
    if (d.previewShown) return
    if (d.blocked) return

    if (!d.active) {
      // 单击：不需要选目标时直接打出（自身牌，或只剩一只敌人）
      if (card.target !== 'enemy' || livingCount.value <= 1) playOrPick(d.index)
      return
    }

    if (card.target === 'enemy') {
      const target = enemyUnder(e.clientX, e.clientY)
      if (target !== null) playOrPick(d.index, target)
    } else if (toStage(e.clientX, e.clientY).y < HAND_TOP.value) {
      playOrPick(d.index)
    }
  }

  /** 系统取消（来电、手势抢占等）：只认发起拖拽的那根指针，避免误杀 */
  function onCancel(e: PointerEvent) {
    if (drag.value && e.pointerId !== drag.value.pointerId) return
    stopDrag()
  }

  function stopDrag() {
    clearPreviewTimer()
    drag.value = null
    hoverEnemy.value = null
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onRelease)
    window.removeEventListener('pointercancel', onCancel)
  }

  onBeforeUnmount(() => {
    stopDrag()
    clearPreviewTimer()
  })

  return {
    HAND_TOP,
    drag,
    hoverEnemy,
    preview,
    closePreview,
    pickMode,
    pickable,
    dragCard,
    dragAimsEnemy,
    onPress,
    livingCount,
  }
}
