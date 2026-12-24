import { options, reduced } from '@/vfx/game'
import { motionDuration, type Motion } from '@/vfx/rules'
import { ref } from 'vue'
import type { Ref } from 'vue'
import { playSwordArraySfx } from '@/composables/useSfx'
import { potions as potionDefs } from '@/data/items'
import type { CardDef, Side } from '@/engine/types'

/** 剑阵里一把剑的随机参数：角度单位度，时间单位秒，长度单位像素 */
export interface SwordSpec {
  left: number
  dx: number
  angle: number
  fromAngle: number
  delay: number
  dur: number
  sink: number
  turns: number
}

export interface Floater {
  id: number
  kind:
    'text' | 'slash' | 'healRing' | 'shield' | 'roar' | 'swords' | 'flask' | 'splash' | 'pileFly'
  /** pileFly：飞向牌堆的那张牌 */
  cardId?: string
  swords?: SwordSpec[]
  /** flask：飞行的位移（设计像素）与飞行时长（秒）；icon 为瓶身图标 */
  dx?: number
  dy?: number
  /** flask：抛物线顶点比直线中点高出的像素 */
  arc?: number
  dur?: number
  icon?: string
  x: number
  y: number
  text?: string
  cls?: string
}

/**
 * 战斗表现层的底层原语：飘字、斩击、护盾、剑阵、药水飞行、受击位移。
 * 只依赖 DOM 引用和卡牌表，不关心"哪个事件该演什么"——那层在 useBattleCinema。
 */
export function useBattleFx(opts: {
  cards: () => Record<string, CardDef>
  /** 舞台与角色节点：模板 ref 由视图持有，这里只用来换算坐标 / 查询子元素 */
  root: Ref<HTMLElement | null>
  playerEl: Ref<HTMLElement | null>
  blockEl: Ref<HTMLElement | null>
  energyEl: Ref<HTMLElement | null>
  vignette: Ref<HTMLElement | null>
}) {
  const { root, playerEl, energyEl, vignette } = opts
  /** 舞台被 CSS 整体缩放，屏幕坐标需换算回设计像素 */
  function toStage(clientX: number, clientY: number) {
    const el = root.value
    if (!el) return { x: clientX, y: clientY }
    const rect = el.getBoundingClientRect()
    const k = el.offsetWidth ? rect.width / el.offsetWidth : 1
    return { x: (clientX - rect.left) / k, y: (clientY - rect.top) / k }
  }
  const floaters = ref<Floater[]>([])
  const addedCards = ref<
    {
      id: number
      card: CardDef
      to: 'draw' | 'discard'
      destination: { x: number; y: number }
      delay: number
      index: number
      total: number
    }[]
  >([])
  let floaterId = 0
  const timers = new Set<number>()

  function later(ms: number, fn: () => void) {
    if (ms <= 0) return fn()
    const t = window.setTimeout(() => {
      timers.delete(t)
      fn()
    }, ms)
    timers.add(t)
  }

  function spriteOf(side: Side, enemyIndex = 0): HTMLElement | null {
    if (side === 'player') return playerEl.value
    return (
      root.value?.querySelector(`[data-enemy-index="${enemyIndex}"] [data-fx="sprite"]`) ?? null
    )
  }

  function addFloater(item: Floater, ttl: number) {
    floaters.value.push(item)
    later(ttl, () => (floaters.value = floaters.value.filter((f) => f !== item)))
  }

  function float(el: HTMLElement | null, text: string, cls: string) {
    if (!el) return
    const r = el.getBoundingClientRect()
    const p = toStage(r.left + r.width / 2, r.top + r.height / 3)
    const x = p.x + (Math.random() - 0.5) * 36
    addFloater({ id: ++floaterId, kind: 'text', x, y: p.y, text, cls }, 1100)
  }

  /** 获得防御：蓝色护盾在目标身上凝聚，伴随扩散的冲击环 */
  function shieldUp(el: HTMLElement | null, cls?: string) {
    if (!el) return
    const r = el.getBoundingClientRect()
    const p = toStage(r.left + r.width / 2, r.top + r.height / 2)
    addFloater({ id: ++floaterId, kind: 'shield', x: p.x, y: p.y, cls }, 900)
  }

  /** 治疗粒子：以目标为中心向上飘散的绿色光柱 */
  function healRing(el: HTMLElement | null) {
    if (!el) return
    const r = el.getBoundingClientRect()
    const p = toStage(r.left + r.width / 2, r.top + r.height / 2)
    addFloater({ id: ++floaterId, kind: 'healRing', x: p.x, y: p.y }, 1000)
  }

  /** 怒吼：白色气息从怪物周围向外扩散 */
  function roarAura(el: HTMLElement | null) {
    if (!el) return
    const r = el.getBoundingClientRect()
    const p = toStage(r.left + r.width / 2, r.top + r.height / 2)
    addFloater({ id: ++floaterId, kind: 'roar', x: p.x, y: p.y }, 1000)
  }

  /** 牌飞向弃牌堆 / 消耗牌堆：从手牌区出发，缩小并飞进对应按钮 */
  function flyToPile(cardId: string, pile: 'discard' | 'exhaust') {
    const from = root.value?.querySelector<HTMLElement>('[data-hand-root]')
    const to = root.value?.querySelector<HTMLElement>(`[data-pile="${pile}"]`)
    if (!from || !to || !opts.cards()[cardId]) return
    const a = from.getBoundingClientRect()
    const b = to.getBoundingClientRect()
    const p = toStage(a.left + a.width / 2 + (Math.random() - 0.5) * 240, a.top + a.height / 2)
    const q = toStage(b.left + b.width / 2, b.top + b.height / 2)
    addFloater(
      {
        id: ++floaterId,
        kind: 'pileFly',
        x: p.x,
        y: p.y,
        dx: q.x - p.x,
        dy: q.y - p.y,
        cardId,
        cls: pile,
      },
      700,
    )
  }

  const SWORD_COUNT = 8

  /**
   * 剑阵：六把剑从屏幕上方呈扇形落下、剑尖插进敌人脚下的那条线，
   * 横向把整个舞台平分，与敌人数量无关；插定后停一会儿再淡出
   */
  function swordArray() {
    const stage = root.value
    if (!stage) return
    const feet = [
      ...stage.querySelectorAll<HTMLElement>('[data-enemy-index] [data-fx="sprite"]'),
    ].map((el) => toStage(0, el.getBoundingClientRect().bottom).y)
    const y = feet.length ? Math.max(...feet) : stage.offsetHeight * 0.55
    const width = stage.offsetWidth
    const rnd = (a: number, b: number) => a + Math.random() * (b - a)
    // 每把剑的下落时机、速度、插入角度（±10°）和深浅都随机，插入顺序也是乱的
    const swords: SwordSpec[] = Array.from({ length: SWORD_COUNT }, (_, i) => {
      const k = i - (SWORD_COUNT - 1) / 2
      const angle = rnd(-10, 10)
      return {
        left: ((i + 0.5) / SWORD_COUNT) * width,
        dx: -k * (width / SWORD_COUNT) * rnd(0.4, 0.9),
        angle,
        fromAngle: angle - k * rnd(8, 16),
        delay: rnd(0, 0.25),
        dur: rnd(0.22, 0.32),
        sink: rnd(-6, 12),
        turns: Math.round(rnd(2, 4)),
      }
    })
    addFloater({ id: ++floaterId, kind: 'swords', x: width, y, swords }, SWORD_SHOW_MS)
    void playSwordArraySfx(
      swords.map((s) => ({ at: s.delay, land: s.dur, pan: (s.left / width) * 2 - 1 })),
    )
  }

  const SWORD_SHOW_MS = 1400

  const SPLASH_COLOR: Record<string, string> = {
    firePotion: '#fb923c',
    poisonPotion: '#4ade80',
    weakPotion: '#a78bfa',
    fearPotion: '#f472b6',
    healPotion: '#4ade80',
    elixirPotion: '#4ade80',
    regenPotion: '#4ade80',
    guardPotion: '#38bdf8',
    fortressPotion: '#38bdf8',
    energyPotion: '#facc15',
  }

  /** 自用药瓶在角色上方短抛，投掷药飞向敌人；命中后再结算效果。 */
  function throwPotion(potionId: string, to: HTMLElement | null) {
    const FLASK_FLIGHT_MS = 560 / options.speed
    const from = spriteOf('player')
    if (!from || !to) return
    const a = from.getBoundingClientRect()
    const b = to.getBoundingClientRect()
    const p0 = toStage(a.left + a.width / 2, a.top + a.height / 3)
    const p1 = toStage(b.left + b.width / 2, b.top + b.height / 2)
    addFloater(
      {
        id: ++floaterId,
        kind: 'flask',
        x: p0.x,
        y: p0.y,
        dx: p1.x - p0.x,
        dy: p1.y - p0.y,
        arc: from === to ? 84 : 200 + Math.abs(p1.x - p0.x) * 0.2,
        dur: FLASK_FLIGHT_MS / 1000,
        icon: potionDefs[potionId]?.icon ?? '🧪',
      },
      FLASK_FLIGHT_MS,
    )
    return new Promise((resolve) =>
      later(FLASK_FLIGHT_MS, () => {
        addFloater(
          {
            id: ++floaterId,
            kind: 'splash',
            x: p1.x,
            y: p1.y,
            cls: SPLASH_COLOR[potionId] ?? '#e5e7eb',
          },
          700,
        )
        resolve(undefined)
      }),
    )
  }

  /** 蓄力完成的怒吼：体型微微胀大再复原，身形高亮闪一下 */
  function roar(el: HTMLElement | null) {
    roarAura(el)
    return animate(
      el,
      [
        { transform: 'scale(1)', filter: 'brightness(1)' },
        { transform: 'scale(1.1)', filter: 'brightness(2.2)', offset: 0.35 },
        { transform: 'scale(1.1)', filter: 'brightness(1.3)', offset: 0.6 },
        { transform: 'scale(1)', filter: 'brightness(1)' },
      ],
      { duration: 440, easing: 'ease-in-out' },
    )
  }

  function slash(el: HTMLElement | null) {
    if (!el) return
    const r = el.getBoundingClientRect()
    const p = toStage(r.left + r.width / 2, r.top + r.height / 2)
    addFloater({ id: ++floaterId, kind: 'slash', x: p.x, y: p.y }, 360)
  }

  const SHAKE = [0, -14, 12, -8, 5, 0]
  const HIT_FLASH = 'brightness(1.9) sepia(1) saturate(6) hue-rotate(-50deg)'

  const GLOW = {
    block: 'rgba(56,189,248,.7)',
    heal: 'rgba(74,222,128,.7)',
    poison: 'rgba(74,222,128,.8)',
    energy: 'rgba(250,204,21,.9)',
    buff: 'rgba(250,204,21,.7)',
    debuff: 'rgba(192,132,252,.7)',
    enemyAct: 'rgba(167,139,250,.7)',
    cardHurt: 'rgba(239,68,68,.7)',
    cardAdd: 'rgba(148,163,184,.7)',
  } as const

  /** 播放动画并在演完时兑现；被取消 / 元素已移除也算演完，不能卡住演出队列 */
  const running = new Set<Animation>()
  function animate(
    el: HTMLElement | null,
    keyframes: Keyframe[],
    timing: KeyframeAnimationOptions,
  ) {
    const a = el?.animate(keyframes, timing)
    if (a) {
      a.playbackRate = reduced.value ? 8 : options.speed
      running.add(a)
      void a.finished.then(
        () => running.delete(a),
        () => running.delete(a),
      )
    }
    return a
      ? a.finished.then(
          () => a,
          () => a,
        )
      : Promise.resolve(undefined)
  }

  function hitReact(el: HTMLElement | null, duration = 180, hold = 0) {
    const frames: Keyframe[] = SHAKE.map((x, i) => ({
      transform: `translateX(${x}px)`,
      filter: i === 1 || i === 2 ? HIT_FLASH : 'none',
    }))
    // 保持命中帧，再继续回弹。停顿计入同一条可取消、随倍速播放的动画。
    if (hold > 0) {
      const contact = (duration - hold) / (SHAKE.length - 1)
      frames[1]!.offset = contact / duration
      frames.splice(2, 0, { ...frames[1], offset: (contact + hold) / duration })
    }
    return animate(el, frames, { duration, easing: hold ? 'linear' : 'ease-out' })
  }

  const glow = (el: HTMLElement | null, color: string, duration = 210) =>
    animate(
      el,
      [
        { transform: 'scale(1)', boxShadow: `0 0 0 0 ${color}` },
        { transform: 'scale(1.12)', boxShadow: `0 0 36px 10px ${color}`, offset: 0.4 },
        { transform: 'scale(1)', boxShadow: `0 0 0 0 ${color}` },
      ],
      { duration, easing: 'ease-out' },
    )

  // 蓄力只等到触点；连击期间保持前倾，末段统一回位。
  let pose: Animation | undefined
  function recover() {
    const current = pose
    if (!current) return
    pose = undefined
    current.reverse()
    current.playbackRate = -2 * options.speed
    running.add(current)
    const clear = () => {
      running.delete(current)
      current.cancel()
    }
    void current.finished.then(clear, clear)
  }
  async function lunge(el: HTMLElement | null, direction: number, motion: Motion, hold: boolean) {
    if (!el || motion === 'still' || reduced.value) return
    pose?.cancel()
    const dx = direction * { dash: 94, heavy: 68, shot: 18, cast: 0 }[motion]
    const action = el.animate(
      [
        { transform: 'none' },
        { transform: `translateX(${-direction * 12}px) scale(.94)`, offset: 0.42 },
        { transform: `translate(${dx}px,-6px) scale(1.09)`, offset: 0.86 },
        { transform: `translate(${dx}px,-6px) scale(1.09)` },
      ],
      {
        duration: motionDuration(motion),
        easing: 'ease-in-out',
        fill: 'forwards',
      },
    )
    pose = action
    action.playbackRate = options.speed
    try {
      await action.finished
    } catch {
      return
    }
    if (!hold && pose === action) recover()
  }

  function impactScreen(amp: number, shade: number, duration: number) {
    if (reduced.value) return
    if (shade)
      void animate(
        root.value?.querySelector<HTMLElement>('[data-fx="impact-shade"]') ?? null,
        [
          { opacity: 0 },
          { opacity: shade, offset: 0.12 },
          { opacity: shade, offset: 0.55 },
          { opacity: 0 },
        ],
        { duration: duration + 150 },
      )
    if (!amp) return
    void animate(
      root.value,
      [
        { transform: 'translate(0,0)' },
        { transform: `translate(${-amp}px,${amp / 2}px)` },
        { transform: `translate(${amp}px,${-amp / 2}px)` },
        { transform: `translate(${-amp / 2}px,0)` },
        { transform: 'translate(0,0)' },
      ],
      { duration: 300 },
    )
  }
  function screenHit(big: boolean) {
    if (reduced.value) return
    impactScreen(big ? 12 : 6, 0, 300)
    void animate(vignette.value, [{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 0 }], {
      duration: 520,
    })
  }

  /** 读档 / 重开 / 卸载：未播完的飘字和定时器全部作废 */
  function resetVisuals() {
    pose?.cancel()
    pose = undefined
    running.forEach((a) => a.cancel())
    running.clear()
    timers.forEach((id) => clearTimeout(id))
    timers.clear()
    floaters.value = []
    addedCards.value = []
  }

  return {
    root,
    toStage,
    floaters,
    addedCards,
    nextFloaterId: () => ++floaterId,
    blockEl: opts.blockEl,
    energyEl,
    spriteOf,
    float,
    shieldUp,
    healRing,
    roarAura,
    flyToPile,
    swordArray,
    throwPotion,
    roar,
    slash,
    hitReact,
    glow,
    lunge,
    recover,
    impactScreen,
    screenHit,
    later,
    GLOW,
    resetVisuals,
  }
}
