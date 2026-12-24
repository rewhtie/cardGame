import { damageLevel, elementalFinish } from '@/vfx/impact'
import { createHeroMotion, doctorAction, heroMask } from './heroMotion'
import { characterSprite } from '../characterSprites'
import type { Beat } from '@/vfx/beats'
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { enemyCatalog } from '@/data/enemies'
import { rawId } from '@/engine/enchant'
import { statusById } from '@/engine/statuses'
import type { BattleState, EnemyState, GameEvent } from '@/engine/types'
import {
  attacks,
  auras,
  cardBackdrop,
  monsterAttacks,
  options,
  quality,
  reduced,
  ruleFor,
  styles,
} from '@/vfx/game'
import type { Visual, Motion } from '@/vfx/rules'
import type { useBattleFx } from './useBattleFx'
const bosses = new Set(enemyCatalog.filter((x) => x.role === 'boss').map((x) => x.def.id))
interface Burst {
  key: number
  fx: Visual
  x: number
  y: number
  size: number
  duration: number
  flip: boolean
  actor?: string
  dx: number
  dy: number
}
type Target = HTMLElement | null | undefined
export function usePixels(
  fx: ReturnType<typeof useBattleFx>,
  state: () => BattleState,
  hero: () => string,
  enemies: () => EnemyState[],
) {
  const { spriteOf, toStage, lunge } = fx
  const actor = createHeroMotion(
    () => (reduced.value ? '' : hero()),
    () => options.speed,
  )
  watch([hero, reduced], actor.reset)
  const playerActor = computed(
    () => heroMask(hero(), actor.clip.value?.action) ?? characterSprite(hero()),
  )
  const bursts = ref<Burst[]>([])
  const backdrop = ref<{ key: number; id: string; duration: number }>()
  let seq = 0
  function point(el: HTMLElement) {
    const r = el.getBoundingClientRect()
    return toStage(r.left + r.width / 2, r.top + r.height / 2)
  }
  function burst(
    el: Target,
    visual: Visual,
    size = 2,
    duration = 530,
    flip = false,
    from?: Target,
  ) {
    if (!el || !quality.value || !el.offsetWidth) return
    const p = point(el),
      a = from ? point(from) : p
    const player = el === spriteOf('player')
    // 分别对准狮纹、剑刃和横杖，以舞台坐标计算。
    if (
      player &&
      actor.clip.value?.action === 'guard' &&
      (visual === 'impacts/shield-block' ||
        visual === 'impacts/parry' ||
        visual === 'holy/divine-shield')
    ) {
      if (hero() === 'plagueDoctor') {
        p.x += 32
        p.y -= 4
      } else p.x += hero() === 'swordSaint' ? 13 : 22
    }
    const limit = quality.value === 1 ? 4 : 12
    bursts.value = bursts.value.slice(1 - limit)
    bursts.value.push({
      ...p,
      fx: visual,
      size,
      duration: duration / options.speed,
      flip,
      key: ++seq,
      actor: player ? playerActor.value : el.querySelector('img')?.src,
      dx: a.x - p.x,
      dy: a.y - p.y,
    })
  }
  const remove = (key: number) => {
    bursts.value = bursts.value.filter((x) => x.key !== key)
  }
  const reset = () => {
    backdrop.value = undefined
    bursts.value = []
  }
  function arrival(i: number) {
    const id = enemies()[i]?.def.id
    if (!id || enemies()[i]!.hp <= 0) return
    const boss = bosses.has(id)
    burst(
      spriteOf('enemy', i),
      ruleFor('enemy', id).spawn ?? (boss ? 'spawn/spawn-portal' : 'spawn/poof'),
      boss ? 3 : 1.9,
      boss ? 1200 : 580,
    )
  }
  onMounted(() => enemies().forEach((_, i) => arrival(i)))
  // 消亡在 DOM 隐藏前取坐标，登场在新增立绘挂载之后。仅看已兑现血量。
  watch(enemies, (now, old) =>
    now.forEach((e, i) => {
      const before = old[i],
        id = e.def.id
      if (!before || before.def.id !== id) {
        void nextTick(() => arrival(i))
        return
      }
      const el = spriteOf('enemy', i)
      if (before.hp > 0 && e.hp <= 0 && !e.pendingExplosion && !e.fled) {
        const boss = bosses.has(id)
        burst(
          el,
          ruleFor('enemy', id).death ?? (boss ? 'spawn/shatter-death' : 'spawn/disintegrate'),
          boss ? 3.6 : 2.9,
          boss ? 1050 : 670,
        )
      } else if (!before.phaseChanged && e.phaseChanged)
        burst(el, id === 'eggshell' ? 'spawn/egg-hatch' : 'shadow/dark-explosion', 3, 880)
    }),
  )
  function cardProfile(cardId: string) {
    const id = rawId(cardId),
      card = state().cards[cardId] ?? state().cards[id],
      rule = ruleFor('card', id)
    const doctor = hero() === 'plagueDoctor' ? doctorAction(id) : undefined
    const ranged = doctor === 'mist' || doctor === 'vial' || doctor === 'ritual'
    const rare = card?.rarity === 'gold'
    const motion: Motion =
      rule.motion ??
      (ranged || card?.kind !== 'attack'
        ? 'cast'
        : ['throwSpear', 'swordQi'].includes(id)
          ? 'shot'
          : rare || ['heavyBlow', 'hammerBlow'].includes(id)
            ? 'heavy'
            : 'dash')
    const visual =
      rule.attack ??
      attacks[id] ??
      (card?.kind === 'power'
        ? 'arcane/spell-charge'
        : card?.kind === 'skill'
          ? 'holy/blessing'
          : (styles[hero()] ?? 'melee/sword-slash'))
    return { motion, visual, rare, hit: rule.hit, vialOnly: doctor === 'vial' && !rule.attack }
  }
  function showScene(scene?: string) {
    if (scene && quality.value === 2) {
      const duration = scene === 'transitions/slash-wipe' ? 420 : 760
      backdrop.value = { key: ++seq, id: scene, duration: duration / options.speed }
    }
  }
  function playCard(id: string, b: Beat) {
    if (rawId(id) !== 'execute') showScene(cardBackdrop(id))
    const el = spriteOf('player'),
      { motion, visual, rare, vialOnly } = cardProfile(id)
    if (b.total) actor.prepare(id, motion)
    else actor.cast(id, motion)
    if (!b.total && vialOnly) {
      // 纯施毒的目标反馈由随后到达的 statusApplied 播放，不在医生身上叠祝福。
      return lunge(el, 1, motion, false)
    }
    if (!b.total) burst(el, visual, rare ? 2.8 : 1.9, rare ? 850 : 480)
    else if (motion === 'shot') burst(spriteOf('enemy', b.firstTarget), visual, 1.6, 192, false, el)
    else if (rare || motion === 'cast') burst(el, 'arcane/spell-charge', 2, 400)
    return lunge(el, 1, motion, b.total > 0)
  }
  function enemyAction(e: Extract<GameEvent, { type: 'enemyActed' }>, b: Beat) {
    const el = spriteOf('enemy', e.enemyIndex),
      id = enemies()[e.enemyIndex]?.def.id ?? '',
      boss = bosses.has(id)
    if (e.intent.type === 'attack') {
      if (boss) burst(el, 'lightning/charge-up', 2.4, 370)
      return lunge(el, -1, boss ? 'heavy' : 'dash', b.total > 0)
    }
    burst(
      el,
      ruleFor('enemy', id).boost ??
        (e.intent.type === 'idle' ? 'fire/spirit-flame' : 'arcane/rune-circle'),
      boss ? 2.8 : 2,
    )
    return e.intent.type === 'idle' ? fx.roar(el) : fx.glow(el, fx.GLOW.enemyAct)
  }
  function block(e: Extract<GameEvent, { type: 'blockGained' }>) {
    if (e.amount <= 0) return
    if (e.target === 'player') actor.react('guard', 210)
    const el = spriteOf(e.target, e.enemyIndex)
    const large = e.amount >= 100
    if (e.amount >= 30) burst(el, 'holy/divine-shield', large ? 2.6 : 2.1, 390)
    const size = large ? 3.5 : e.amount >= 30 ? 2.9 : e.amount >= 10 ? 2.6 : 1.8
    burst(el, 'holy/divine-shield', size, large ? 760 : e.amount >= 30 ? 620 : 530)
  }
  function damage(e: Extract<GameEvent, { type: 'damageDealt' }>, beat: Beat, prev?: GameEvent) {
    const { index, total, source } = beat,
      el = spriteOf(e.target, e.enemyIndex)
    const last = index === total,
      final = last && index > 1
    const level = damageLevel(e.amount, final)
    const target = e.enemyIndex ?? 0
    const kill = e.target === 'enemy' ? e.kill : undefined
    const boss = !!kill && bosses.has(enemies()[target]?.def.id ?? '')
    const finish = !!kill && beat.finisher
    const base = index && !last ? 100 : final ? 208 : 175
    const hold = quality.value ? Math.max(level.hold, kill?.oneShot ? 75 : 0, boss ? 155 : 0) : 0
    const duration = (finish && quality.value ? 325 : base) + hold
    if (e.target === 'player' && (e.amount > 0 || e.blocked > 0))
      actor.react(e.amount > 0 ? 'hurt' : 'guard', duration)
    if (index && last) fx.recover()
    let hit: Visual = level.fx
    if (source?.type === 'cardPlayed') {
      const profile = cardProfile(source.cardId)
      if (index && e.target === 'enemy') actor.hit(source.cardId, profile.motion, duration, index)
      if (profile.motion !== 'shot' || index > 1)
        burst(el, profile.visual, profile.rare ? 2.65 : 2.05, last ? 425 : 200)
      hit = profile.hit ?? hit
    } else if (source?.type === 'enemyActed') {
      const id = enemies()[source.enemyIndex]?.def.id ?? ''
      burst(
        el,
        ruleFor('enemy', id).attack ??
          monsterAttacks[id] ??
          (id.includes('slime') ? 'nature/acid-splash' : 'melee/claw-swipe'),
        bosses.has(id) ? 2.75 : 2.1,
        last ? 465 : 220,
        true,
      )
    }
    // 破盾与反伤有自己的前景，但不能吞掉高伤害本身的冲击。
    if ((e.reflected || e.blocked > 0) && e.amount >= 25)
      burst(el, hit, level.size, e.amount >= 300 ? 640 : 380, e.target === 'player')
    if (e.reflected) hit = 'nature/thorns'
    if (e.blocked > 0)
      hit =
        e.amount > 0 ? 'ice/ice-shatter' : e.exactBlock ? 'impacts/parry' : 'impacts/shield-block'
    const size = e.blocked > 0 ? (final ? 3 : 2.3) : level.size
    burst(el, hit, size, e.amount >= 300 ? 640 : last ? 380 : 175, e.target === 'player')
    if (quality.value && el) {
      if (kill) {
        if (kill.oneShot || (source?.type === 'cardPlayed' && rawId(source.cardId) === 'execute'))
          showScene(cardBackdrop('execute'))
        if (kill.overkill && hit !== 'impacts/ground-slam')
          burst(el, 'impacts/ground-slam', 2.8, 440)
        const element = elementalFinish(beat, prev, target)
        if (element && element !== hit) burst(el, element, 2.9, 560)
        if (boss) burst(el, 'explosions/plasma-explosion', 3.4, 740)
      }
      const shake = Math.max(level.shake, boss ? 14 : kill?.overkill ? 5 : 0)
      if (shake || finish || hold)
        fx.impactScreen(e.target === 'enemy' ? shake : 0, finish ? 0.64 : hold ? 0.44 : 0, duration)
    }
    return { duration, hold }
  }
  function status(
    e: Extract<GameEvent, { type: 'statusApplied' | 'statusRemoved' | 'statusTriggered' }>,
  ) {
    const rule = ruleFor('status', e.status),
      good = statusById[e.status]?.kind === 'buff'
    const trigger = e.type === 'statusTriggered'
    const fallback = auras[e.status] ?? (good ? 'holy/blessing' : 'shadow/curse')
    const visual =
      e.type === 'statusRemoved'
        ? (rule.remove ?? 'spawn/poof')
        : trigger
          ? (rule.trigger ?? fallback)
          : (rule.gain ?? fallback)
    burst(spriteOf(e.target, e.enemyIndex), visual, trigger ? 2.7 : 2.1, trigger ? 520 : 390)
  }
  return {
    actor,
    playerActor,
    burst,
    bursts,
    backdrop,
    remove,
    reset,
    playCard,
    enemyAction,
    block,
    damage,
    status,
  }
}
