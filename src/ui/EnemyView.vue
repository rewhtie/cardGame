<script setup lang="ts">
import StatusAura from './vfx/StatusAura.vue'
import Emoji from '@/ui/Emoji.vue'
import { attackBonusAt } from '@/engine/intents'
import { enemyAttack } from '@/engine/blades'
import { calcAttack, statusById } from '@/engine/statuses'
import type { CardDef, EnemyState, Intent } from '@/engine/types'
import { computed, ref, watch } from 'vue'
import HoverTip from './HoverTip.vue'
import StatusIcons from './StatusIcons.vue'
import { enemySprite, enemySpriteFlipped, enemySpriteScale } from './enemySprites'

const props = defineProps<{
  enemy: EnemyState
  intent: Intent | null
  /** 玩家当前状态：用于把攻击意图换算成最终伤害 */
  playerStatuses: Record<string, number>
  /** 玩家当前格挡：冰霜穿甲 / 增伤的预览要看它 */
  playerBlock?: number
  /** 被拖拽中的卡牌指着这只敌人：高亮怪物模型 */
  hovered?: boolean
  /** 即将分裂：原意图被打断，显示「？？？」 */
  splitting?: boolean
  /** 用于把意图里的牌 id 换成牌名 */
  cards?: Readonly<Record<string, CardDef>>
  /** 由这只敌人的尸体转化出的随从（显示在铭牌最下方） */
  minions?: readonly { hp: number }[]
}>()

const TIP_ICON: Record<Intent['type'], string> = {
  attack: '⚔',
  defend: '🛡',
  heal: '💚',
  shareLife: '⚖️',
  sacrificeExplosion: '💣',
  explode: '💥',
  revive: '💜',
  debuff: '🔻',
  buff: '🔺',
  addCards: '🟢',
  idle: '💤',
  summon: '📣',
  steal: '🪙',
  flee: '💨',
  protect: '🛡',
  deathStrike: '💥',
  regroup: '👻',
}
const stunned = computed(() => (props.enemy.statuses.stunned ?? 0) > 0)

/** 只有「这一场里刚死」才播倒地动画；进场时就已是尸体的直接显示倒地姿态 */
const dying = ref(false)
/** 手绘立绘；没有的敌人回退到表情图标 */
const sprite = computed(() => enemySprite(props.enemy.def.id, props.enemy.phaseChanged))
const spriteScale = computed(() => enemySpriteScale(props.enemy.def.id))
/** 原画朝右的立绘镜像过来，统一面向左侧的玩家 */
const spriteFlipped = computed(() => enemySpriteFlipped(props.enemy.def.id, props.enemy.phaseChanged))
watch(
  () => props.enemy.hp > 0,
  (alive, wasAlive) => {
    dying.value = wasAlive && !alive
  },
)
const cardName = (id: string) => props.cards?.[id]?.name ?? id
const dmg = computed(() =>
  props.intent?.type === 'attack'
    ? enemyAttack(
        props.intent.damage + attackBonusAt(props.enemy.def, props.enemy.turns ?? 0),
        props.enemy,
        { block: props.playerBlock ?? 0, statuses: props.playerStatuses },
      ).damage
    : 0,
)

/** 遗志重击的最终伤害：同普通攻击走 enemyAttack；主攻击是攻击时活力已被它消耗，这里不重复计入 */
const strikeDmg = (base: number) =>
  enemyAttack(
    base,
    props.intent?.type === 'attack' ? { ...props.enemy, statuses: { ...props.enemy.statuses, vigor: 0 } } : props.enemy,
    { block: props.playerBlock ?? 0, statuses: props.playerStatuses },
  ).damage

/** 意图悬浮说明：一句话讲清下一步要干什么 */
const mainIntentTip = computed(() => {
  const i = props.intent
  if (!i) return null
  switch (i.type) {
    case 'attack':
      return {
        name: '攻击',
        text:
          (i.hits && i.hits > 1
            ? `造成 ${dmg.value} 点伤害，连击 ${i.hits} 次`
            : `造成 ${dmg.value} 点伤害`) +
          (props.enemy.statuses.swindle ? '（讹诈：扣除最大生命值上限）' : '') +
          (i.addCards
            ? `，并往你的${i.addCards.to === 'draw' ? '抽牌堆' : '弃牌堆'}塞入 ${i.addCards.count} 张【${cardName(i.addCards.cardId)}】`
            : '') + (i.selfStun ? `，攻击后必定自身晕眩 ${i.selfStun} 回合` : ''),
        color: '#f87171',
      }
    case 'defend':
      return { name: '防御', text: `${i.target === 'allAllies' ? '自身与存活队友各' : i.target === 'selfAndAlly' ? '自身与相邻队友各' : ''}获得 ${i.block} 点格挡`, color: '#7dd3fc' }
    case 'heal':
      return { name: '恢复', text: `${i.target === 'allAllies' ? '自身与存活队友各' : i.target === 'selfAndAlly' ? '自身与相邻队友各' : '自身'}恢复 ${i.amount} 点生命`, color: '#86efac' }
    case 'sacrificeExplosion':
      return { name: '支付生命', text: `支付全部 ${props.enemy.hp} 生命，进入不可选择的待爆炸状态；下一回合优先爆炸，基础伤害等于支付量，不受自身力量影响`, color: '#fbbf24' }
    case 'explode':
      return { name: '延迟爆炸', text: `造成 ${calcAttack(i.damage, undefined, props.playerStatuses)} 点伤害，然后真正死亡；无视眩晕，待爆炸期间不能受到任何作用`, color: '#fbbf24' }
    case 'revive':
      return { name: '复活同族', text: `复活最早死亡的非复活者同族，恢复 ${Math.round((props.enemy.def.revival?.hpRatio ?? 0.5) * 100)}% 生命；剩余 ${Math.max(0, (props.enemy.def.revival?.limit ?? 0) - (props.enemy.revivesUsed ?? 0))} 次。待爆炸单位不算尸体，复活不会推进普通意图`, color: '#c084fc' }
    case 'shareLife':
      return { name: '生命共享', text: '与生命差最大的存活队友均分当前生命，双方各获得等同于转移生命量的格挡；不视为治疗或伤害，无存活队友时不生效', color: '#7dd3fc' }
    case 'addCards':
      return {
        name: '塞牌',
        text: `往你的${i.to === 'draw' ? '抽牌堆随机位置' : '弃牌堆'}塞入 ${i.count} 张【${cardName(i.cardId)}】，会占用抽牌`,
        color: '#c4b5fd',
      }
    case 'idle':
      return { name: '蓄力', text: '本回合什么也不做', color: '#c4b5fd' }
    case 'summon':
      return { name: '召唤', text: `召唤一只${i.enemy.name}`, color: '#c4b5fd' }
    case 'steal':
      return { name: '偷窃', text: `偷走你最多 ${i.amount} 金币，击败它可夺回`, color: '#c4b5fd' }
    case 'flee':
      return { name: '逃跑', text: '带着偷来的金币逃离战斗', color: '#c4b5fd' }
    case 'protect':
      return { name: '保护', text: '保护相邻队友（右侧优先）：它无法被单体攻击和单体技能选中，自动打出、随机目标也会跳过它；全体攻击照常命中。持续到自身下次行动前，自身死亡时提前解除', color: '#7dd3fc' }
    case 'deathStrike':
      return { name: '遗志重击', text: `造成 ${strikeDmg(i.damage)} 点伤害，然后碎裂死亡`, color: '#f87171' }
    case 'regroup':
      return { name: '合体', text: `有分身已阵亡：轮到它行动时所有分身消失，本体恢复 ${Math.round(i.ratio * 100)}% 生命并从第一个意图重来（存活分身越多恢复越多）`, color: '#c084fc' }
    case 'debuff':
    case 'buff': {
      const st = statusById[i.status]
      return {
        name: i.type === 'debuff' ? '减益' : '增益',
        text: `${i.type === 'debuff' ? (i.target === 'all' ? '给全场（你与所有敌人，含自身）' : '给你') : i.target === 'selfAndAlly' ? '自身与相邻队友各' : '自身'}添加 ${i.stacks} 层【${st?.name ?? i.status}】：${(st?.text ?? '').replaceAll('N', String(i.stacks))}`,
        color: '#c4b5fd',
      }
    }
  }
  return null
})
const intentTip = computed(() => {
  const main = mainIntentTip.value
  if (!main) return null
  const extra = (props.intent?.also ?? []).map((a) => {
    switch (a.type) {
      case 'addCards':
        return `往你的${a.to === 'draw' ? '抽牌堆随机位置' : '弃牌堆'}塞入 ${a.count} 张【${cardName(a.cardId)}】`
      case 'debuff':
        return `${a.target === 'all' ? '给全场（含自身）' : '给你'}添加 ${a.stacks} 层【${statusById[a.status]?.name ?? a.status}】`
      case 'buff':
        return `${a.target === 'selfAndAlly' ? '自身与相邻队友各' : '自身'}添加 ${a.stacks} 层【${statusById[a.status]?.name ?? a.status}】${a.untilNextAction ? '（到下次行动前）' : ''}`
      case 'defend':
        return `${a.target === 'allAllies' ? '自身与存活队友各' : a.target === 'selfAndAlly' ? '自身与相邻队友各' : ''}获得 ${a.block} 点格挡`
      case 'heal':
        return `${a.target === 'allAllies' ? '自身与存活队友各' : a.target === 'selfAndAlly' ? '自身与相邻队友各' : '自身'}恢复 ${a.amount} 点生命`
      case 'shareLife':
        return '与存活队友共享生命并获得转移量的格挡'
      case 'sacrificeExplosion':
        return '支付全部生命，下一回合爆炸'
      case 'explode':
        return `爆炸 ${calcAttack(a.damage, undefined, props.playerStatuses)} 点伤害`
      case 'revive':
        return '复活符合条件的同族尸体'
      case 'attack':
        return `攻击 ${enemyAttack(a.damage + attackBonusAt(props.enemy.def, props.enemy.turns ?? 0), props.enemy, { block: props.playerBlock ?? 0, statuses: props.playerStatuses }).damage} × ${a.hits ?? 1}`
      case 'summon':
        return `召唤${a.enemy.name}`
      case 'steal':
        return `偷取 ${a.amount} 金币`
      case 'flee':
        return '逃跑'
      case 'idle':
        return '蓄力'
      case 'protect':
        return '保护相邻队友（无法被单体选中，全体攻击可破）到下次行动前'
      case 'deathStrike':
        return `遗志重击 ${strikeDmg(a.damage)}，然后碎裂`
      case 'regroup':
        return `合体，本体恢复 ${Math.round(a.ratio * 100)}% 生命`
    }
  })
  return { ...main, text: [main.text, ...extra].join('；') }
})
</script>

<template>
  <div
    class="relative flex flex-col items-center gap-2 px-2 pt-2 transition-all duration-500"
    :class="enemy.hp <= 0 && !enemy.pendingExplosion ? 'opacity-30 grayscale pointer-events-none delay-[700ms]' : ''"
  >
    <div v-if="splitting && enemy.hp > 0" class="text-lg font-bold text-purple-300">
      <HoverTip icon="❓" name="？？？" text="意图被打断：本回合将分裂成两只" color="#c4b5fd"
        ><Emoji e="❓" /> ？？？</HoverTip
      >
    </div>
    <div v-else-if="stunned && enemy.hp > 0" class="text-lg font-bold text-yellow-300">
      <HoverTip
        icon="💫"
        name="晕眩"
        :text="enemy.def.stunPhase && !enemy.stunPhaseChanged ? '本回合无法行动，跳过后进入新的意图循环' : '意图被打断：本回合无法行动，晕眩结束后恢复原来的意图'"
        color="#fde047"
        ><Emoji e="💫" /> 晕眩</HoverTip
      >
    </div>
    <div
      v-else-if="intent && (enemy.hp > 0 || enemy.pendingExplosion)"
      class="text-lg font-bold"
      :class="{
        'text-red-400': intent.type === 'attack',
        'text-sky-300': intent.type === 'defend',
        'text-purple-300': [
          'debuff',
          'buff',
          'summon',
          'steal',
          'flee',
          'addCards',
          'idle',
        ].includes(intent.type),
      }"
    >
      <HoverTip
        v-if="intentTip"
        :icon="TIP_ICON[intent.type]"
        :name="intentTip.name"
        :text="intentTip.text"
        :color="intentTip.color"
      >
        <template v-if="intent.type === 'attack'">
          <Emoji e="⚔" /> {{ dmg
          }}<template v-if="(intent.hits ?? 1) > 1">×{{ intent.hits }}</template>
          <span v-if="intent.addCards" class="ml-1"
            ><Emoji e="🟢" />{{ intent.addCards.count }}</span
          >
        </template>
        <template v-else-if="intent.type === 'defend'"><Emoji e="🛡" /> {{ intent.block }}</template>
        <template v-else-if="intent.type === 'addCards'"
          >{{ cardName(intent.cardId) }} ×{{ intent.count }}</template
        >
        <template v-else-if="intent.type === 'heal'"><Emoji e="💚" /> {{ intent.amount }}</template>
        <template v-else-if="intent.type === 'shareLife'"><Emoji e="⚖️" /> 生命共享</template>
        <template v-else-if="intent.type === 'sacrificeExplosion'"><Emoji e="💣" /> 支付 {{ enemy.hp }}</template>
        <template v-else-if="intent.type === 'explode'"><Emoji e="💥" /> {{ calcAttack(intent.damage, undefined, playerStatuses) }}</template>
        <template v-else-if="intent.type === 'revive'"><Emoji e="💜" /> 复活</template>
        <template v-else-if="intent.type === 'idle'"><Emoji e="💤" /> 蓄力</template>
        <template v-else-if="intent.type === 'summon'"><Emoji e="📣" /> 召唤</template>
        <template v-else-if="intent.type === 'steal'"
          ><Emoji e="🪙" /> 偷 {{ intent.amount }}</template
        >
        <template v-else-if="intent.type === 'flee'"><Emoji e="💨" /> 逃跑</template>
        <template v-else-if="intent.type === 'protect'"><Emoji e="🛡" /> 保护</template>
        <template v-else-if="intent.type === 'deathStrike'"><Emoji e="💥" /> {{ strikeDmg(intent.damage) }}</template>
        <template v-else-if="intent.type === 'regroup'"><Emoji e="👻" /> 合体 {{ Math.round(intent.ratio * 100) }}%</template>
        <template v-else>
          <Emoji :e="intent.type === 'debuff' ? '🔻' : '🔺'" />
          <Emoji :e="statusById[intent.status]?.icon" />
          {{ intent.stacks }}
        </template>
        <span v-for="(a, k) in intent.also ?? []" :key="k" class="ml-1 text-base"
          >+<Emoji :e="TIP_ICON[a.type]"
        /><template v-if="a.type === 'deathStrike'">{{ strikeDmg(a.damage) }}</template></span>
      </HoverTip>
    </div>
    <div
      data-fx="sprite"
      class="relative z-10 w-32 h-32 bg-transparent flex items-center justify-center text-4xl transition-all duration-150"
      :class="[
        sprite ? 'sprite-art' : 'rounded-full',
        enemy.pendingExplosion
          ? sprite ? 'glow-amber animate-pulse' : 'ring-4 ring-amber-400 animate-pulse'
          : enemy.hp <= 0
          ? dying
            ? 'sprite-dying'
            : 'sprite-corpse'
          : hovered
            ? sprite ? 'scale-110 glow-hover' : 'scale-110 ring-4 ring-amber-300 shadow-[0_0_32px_8px_rgba(251,191,36,0.6)] brightness-125'
            : enemy.block > 0
              ? sprite ? 'glow-block' : 'ring-4 ring-sky-300 shadow-[0_0_28px_6px_rgba(56,189,248,0.6)]'
              : '',
      ]"
    >
      <StatusAura v-if="enemy.hp > 0 && cards" :statuses="enemy.statuses" :actor="sprite" />
      <img
        v-if="sprite"
        :src="sprite"
        :alt="enemy.def.name"
        draggable="false"
        class="sprite-img"
        :style="{ transform: `scale(${spriteFlipped ? -spriteScale : spriteScale}, ${spriteScale})` }"
      />
      <span v-else :style="enemy.def.iconColor ? { color: enemy.def.iconColor, textShadow: '0 0 2px #e2e8f0, 0 0 16px currentColor', fontFamily: 'serif', fontWeight: '900', fontSize: '1.6em' } : undefined"><Emoji :e="enemy.def.icon ?? '🟢'" /></span>
    </div>
    <!-- 铭牌：模型下方，统一「名字 + 生命 → 血条 → buff」；绝对定位，不参与根节点高度。
         宽度跟着怪物区的列宽走（--plate-w），数量多列被压扁时铭牌一起收窄，不会互相压字。
         层级压在所有模型下面（模型 z-10）：怪物叠放时血条会被邻居的立绘盖住，
         悬浮的那一列整列抬起（BattleView 的 .enemy-slot），铭牌再露出来 -->
    <div class="fighter-plate" :style="{ width: 'var(--plate-w, 12rem)' }">
      <div class="flex items-center justify-between gap-2 text-sm min-w-0">
        <span class="font-bold truncate">{{ enemy.def.name }}</span>
        <span class="whitespace-nowrap shrink-0">
          <Emoji e="❤" /> {{ enemy.hp }}/{{ enemy.maxHpOverride ?? enemy.def.maxHp }}
          <span v-if="enemy.stolenGold" class="ml-1 text-amber-300"
            ><Emoji e="🪙" /> {{ enemy.stolenGold }}</span
          >
        </span>
      </div>
      <div class="relative w-full h-2.5">
        <div class="w-full h-full bg-slate-700 rounded overflow-hidden">
          <div
            class="h-full transition-[width] duration-300"
            :class="enemy.block > 0 ? 'bg-sky-400' : 'bg-red-500'"
            :style="{ width: `${(enemy.hp / (enemy.maxHpOverride ?? enemy.def.maxHp)) * 100}%` }"
          />
        </div>
        <!-- 防御盾牌在血条右侧、与血条垂直居中；绝对定位不影响血条自身居中，有防御时血条变蓝 -->
        <div
          v-if="enemy.block > 0"
          class="absolute left-full -ml-3 -mt-1 top-1/2 -translate-y-1/2 w-10 h-10 drop-shadow-[0_0_6px_rgba(56,189,248,0.8)]"
        >
          <span class="absolute inset-0 flex items-center justify-center text-4xl leading-none"
            ><Emoji e="🛡"
          /></span>
          <span
            class="absolute inset-0 flex items-center justify-center text-xs leading-none font-black text-white [text-shadow:0_0_4px_#0c4a6e,0_0_4px_#0c4a6e]"
            style="top: 9px"
            >{{ enemy.block }}</span
          >
        </div>
      </div>
      <StatusIcons :statuses="enemy.statuses" />
      <!-- 状态提示放在铭牌最下方：同一排敌人的血条与 buff 才不会高低不齐 -->
      <div v-if="enemy.pendingExplosion" class="text-center text-xs text-amber-300">待爆炸 · 不可选择</div>
      <HoverTip v-else-if="(enemy.statuses.guarded ?? 0) > 0 && enemy.hp > 0" icon="🛡" name="被保护" text="无法被单体攻击和单体技能选中，自动打出、随机目标也会跳过它；全体攻击照常命中。先打倒或等保护者行动后即可选中" color="#7dd3fc"><span class="text-xs text-sky-300">被保护 · 单体无法选中</span></HoverTip>
      <HoverTip v-else-if="enemy.def.deathHealFamily" icon="💚" name="同族恢复" text="死亡时将其他存活同族恢复至满血；不复活尸体，不影响待爆炸单位" color="#86efac"><span class="text-xs text-green-300">死亡恢复存活同族</span></HoverTip>
      <HoverTip v-else-if="enemy.def.delayedExplosion" icon="💣" name="延迟爆炸" text="支付多少生命，下一回合就以该值为基础伤害爆炸；直接被击杀时爆炸基础伤害为 0。待爆炸不算尸体，不能受到任何作用" color="#fbbf24"><span class="text-xs text-amber-300">延迟爆炸</span></HoverTip>
      <span v-else-if="enemy.def.revival" class="text-center text-xs text-purple-300">复活剩余 {{ Math.max(0, enemy.def.revival.limit - (enemy.revivesUsed ?? 0)) }} 次</span>
      <!-- 随从占据被转化的尸体位置 -->
      <div
        v-for="(m, mi) in minions"
        :key="'m' + mi"
        class="text-center text-sm text-emerald-300"
      >
        <Emoji e="🌿" /> 随从 {{ m.hp }}/20
      </div>
    </div>
  </div>
</template>

<style scoped>
/* 铭牌：挂在模型正下方（根节点只有上内边距，padding-box 的底边就是立绘脚底，与玩家脚底齐平），不参与根节点高度 */
.fighter-plate {
  position: absolute;
  top: 100%;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  gap: 4px;
}

/* 手绘立绘：用 drop-shadow 沿轮廓发光，替代圆形 ring */
.sprite-art {
  width: 9rem;
  height: 9rem;
  filter: drop-shadow(0 6px 6px rgba(0, 0, 0, 0.65));
}
.sprite-img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  pointer-events: none;
  transform-origin: 50% 100%;
}
.sprite-art.glow-hover {
  filter: drop-shadow(0 0 3px #f5e6c8) drop-shadow(0 0 14px rgba(220, 38, 38, 0.85)) brightness(1.12);
}
.sprite-art.glow-block {
  filter: drop-shadow(0 0 3px #e0f2fe) drop-shadow(0 0 14px rgba(56, 189, 248, 0.8));
}
.sprite-art.glow-amber {
  filter: drop-shadow(0 0 4px #fde68a) drop-shadow(0 0 16px rgba(251, 191, 36, 0.9));
}
/* 死亡：被击中的闪白 + 左右抖动，随后向一侧倒下、压扁、褪色，最后停在尸体姿态 */
.sprite-dying {
  animation: enemy-die 0.95s cubic-bezier(0.4, 0, 0.7, 1) forwards;
}
.sprite-corpse {
  transform: translateY(20px) rotate(78deg) scale(0.82, 0.7);
  opacity: 0.45;
  filter: grayscale(1) brightness(0.65);
}
@keyframes enemy-die {
  0% {
    transform: none;
    filter: brightness(2.4) saturate(0);
  }
  10% {
    transform: translateX(-8px) scale(1.06);
    filter: brightness(1.8) saturate(0.4);
  }
  20% {
    transform: translateX(8px) scale(1.04);
  }
  30% {
    transform: translateX(-5px) rotate(-5deg);
    filter: brightness(1.2) grayscale(0.3);
  }
  55% {
    transform: translateY(-6px) rotate(10deg) scale(1.02);
    opacity: 1;
  }
  100% {
    transform: translateY(20px) rotate(78deg) scale(0.82, 0.7);
    opacity: 0.45;
    filter: grayscale(1) brightness(0.65);
  }
}
</style>
