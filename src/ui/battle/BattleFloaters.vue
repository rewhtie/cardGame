<script setup lang="ts">
import Emoji from '@/ui/Emoji.vue'
import CardView from '@/ui/CardView.vue'
import type { CardDef } from '@/engine/types'
import type { Floater } from './useBattleFx'

/** 飘字与斩击 / 剑阵 / 药水等一次性特效层；坐标已是设计像素 */
defineProps<{ floaters: Floater[]; cards: Record<string, CardDef> }>()
</script>

<template>
  <template v-for="f in floaters" :key="f.id">
    <div
      v-if="f.kind === 'text'"
      class="fx-float absolute pointer-events-none z-30 font-black text-3xl whitespace-nowrap"
      :class="f.cls"
      :style="{ left: `${f.x}px`, top: `${f.y}px` }"
    >
      <Emoji :e="f.text" />
    </div>
    <div
      v-else-if="f.kind === 'pileFly' && f.cardId && cards[f.cardId]"
      class="fx-pile-fly absolute pointer-events-none z-30"
      :class="f.cls"
      :style="{ left: `${f.x}px`, top: `${f.y}px`, '--dx': `${f.dx}px`, '--dy': `${f.dy}px` }"
    >
      <CardView :card="cards[f.cardId]!" :playable="true" class="pointer-events-none" />
    </div>
    <div
      v-else-if="f.kind === 'slash'"
      class="fx-slash absolute pointer-events-none z-30"
      :style="{ left: `${f.x}px`, top: `${f.y}px` }"
    />
    <div
      v-else-if="f.kind === 'shield'"
      class="fx-shield absolute pointer-events-none z-30"
      :class="f.cls"
      :style="{ left: `${f.x}px`, top: `${f.y}px` }"
    >
      <b><Emoji e="🛡" /></b>
    </div>
    <div
      v-else-if="f.kind === 'roar'"
      class="fx-roar absolute pointer-events-none z-30"
      :style="{ left: `${f.x}px`, top: `${f.y}px` }"
    >
      <i /><i /><i />
    </div>
    <div
      v-else-if="f.kind === 'flask'"
      class="fx-flask absolute pointer-events-none z-30"
      :style="{
        left: `${f.x}px`,
        top: `${f.y}px`,
        '--dx': `${f.dx}px`,
        '--dy': `${f.dy}px`,
        '--arc': `${f.arc}px`,
        '--dur': `${f.dur}s`,
      }"
    >
      <b><Emoji :e="f.icon ?? '🧪'" /></b>
    </div>
    <div
      v-else-if="f.kind === 'splash'"
      class="fx-splash absolute pointer-events-none z-30"
      :style="{ left: `${f.x}px`, top: `${f.y}px`, '--c': f.cls }"
    >
      <i /><i v-for="n in 8" :key="n" :style="{ '--r': `${n * 45 + 12}deg` }" />
    </div>
    <div
      v-else-if="f.kind === 'swords'"
      class="fx-swords absolute pointer-events-none z-30"
      :style="{ left: '0px', top: `${f.y}px`, width: `${f.x}px` }"
    >
      <i
        v-for="(s, n) in f.swords"
        :key="n"
        :style="{
          left: `${s.left}px`,
          bottom: `${-s.sink}px`,
          '--dx': `${s.dx}px`,
          '--a': `${s.angle}deg`,
          '--a0': `${s.fromAngle}deg`,
          '--delay': `${s.delay}s`,
          '--dur': `${s.dur}s`,
        }"
      >
        <svg
          viewBox="0 0 40 220"
          width="34"
          height="187"
          :style="{ animationDuration: `${s.dur}s`, animationDelay: `${s.delay}s` }"
        >
          <defs>
            <linearGradient id="sw-blade" x1="0" x2="1">
              <stop offset="0" stop-color="#94a3b8" />
              <stop offset="0.5" stop-color="#f1f5f9" />
              <stop offset="1" stop-color="#cbd5e1" />
            </linearGradient>
            <linearGradient id="sw-gold" x1="0" x2="1">
              <stop offset="0" stop-color="#b45309" />
              <stop offset="0.5" stop-color="#fde68a" />
              <stop offset="1" stop-color="#b45309" />
            </linearGradient>
          </defs>
          <!-- 剑身：柳叶形锋面，中线一道血槽，尖端朝下 -->
          <path
            d="M14 62 L26 62 L27 176 L20 220 L13 176 Z"
            fill="url(#sw-blade)"
            stroke="#475569"
            stroke-width="0.8"
          />
          <path d="M20 62 L27 176 L20 220 Z" fill="#ffffff" opacity="0.35" />
          <path
            d="M20 70 L20 178"
            stroke="#64748b"
            stroke-width="2"
            stroke-linecap="round"
            opacity="0.7"
          />
          <!-- 护手：两端上翘的弯月形 -->
          <path
            d="M2 52 Q8 66 20 62 Q32 66 38 52 Q30 56 20 54 Q10 56 2 52 Z"
            fill="url(#sw-gold)"
            stroke="#78350f"
            stroke-width="0.8"
          />
          <circle cx="20" cy="58" r="3" fill="#dc2626" stroke="#7f1d1d" stroke-width="0.6" />
          <!-- 剑柄：缠绳 + 剑首 -->
          <rect x="17" y="20" width="6" height="32" rx="2" fill="#451a03" />
          <path
            d="M17 26 L23 29 M17 32 L23 35 M17 38 L23 41 M17 44 L23 47"
            stroke="#d97706"
            stroke-width="1.2"
          />
          <circle cx="20" cy="14" r="6" fill="url(#sw-gold)" stroke="#78350f" stroke-width="0.8" />
          <path d="M20 8 L20 2" stroke="#78350f" stroke-width="2" stroke-linecap="round" />
        </svg>
      </i>
    </div>
    <div
      v-else
      class="fx-heal-particles absolute pointer-events-none z-30"
      :style="{ left: `${f.x}px`, top: `${f.y}px` }"
    >
      <span v-for="i in 9" :key="i" />
    </div>
  </template>
</template>

<style scoped>
.fx-float {
  transform: translate(-50%, -50%);
  text-shadow:
    0 2px 0 rgba(0, 0, 0, 0.8),
    0 0 8px rgba(0, 0, 0, 0.6);
  animation: fx-float-up 1s ease-out forwards;
}
.fx-damage,
.fx-hurt {
  color: #fca5a5;
  font-size: 2.4rem;
}
.fx-hurt {
  color: #f87171;
}
.fx-blocked,
.fx-block {
  color: #7dd3fc;
  text-shadow:
    0 2px 0 rgba(0, 0, 0, 0.8),
    0 0 14px rgba(56, 189, 248, 0.9);
}
.fx-block {
  font-size: 2.4rem;
}
.fx-blocked {
  font-size: 1.8rem;
}

/* 玩家防御徽章：有防御时醒目的蓝色盾牌，数值变化时弹一下 */

.fx-shield {
  width: 0;
  height: 0;
}
.fx-shield-sm {
  transform: scale(0.5);
}
.fx-energy {
  color: #fde047;
  font-size: 2rem;
  text-shadow:
    0 2px 0 rgba(0, 0, 0, 0.8),
    0 0 14px rgba(250, 204, 21, 0.9);
}
.fx-shield i {
  position: absolute;
  left: -60px;
  top: -60px;
  width: 120px;
  height: 120px;
  border-radius: 50%;
  border: 4px solid #7dd3fc;
  box-shadow:
    0 0 24px 6px rgba(56, 189, 248, 0.7),
    inset 0 0 24px 4px rgba(56, 189, 248, 0.5);
  background: radial-gradient(circle, rgba(125, 211, 252, 0.35), transparent 70%);
  animation: fx-shield-ring 0.7s ease-out forwards;
}
.fx-shield b {
  position: absolute;
  left: -50px;
  top: -62px;
  width: 100px;
  text-align: center;
  font-size: 5rem;
  line-height: 1;
  filter: drop-shadow(0 0 16px rgba(56, 189, 248, 1));
  animation: fx-shield-icon 0.85s ease-out forwards;
}
@keyframes fx-shield-ring {
  0% {
    opacity: 0;
    transform: scale(1.8);
  }
  30% {
    opacity: 1;
  }
  100% {
    opacity: 0;
    transform: scale(0.7);
  }
}
@keyframes fx-shield-icon {
  0% {
    opacity: 0;
    transform: scale(2.2);
  }
  35% {
    opacity: 1;
    transform: scale(1);
  }
  75% {
    opacity: 1;
    transform: scale(1.08);
  }
  100% {
    opacity: 0;
    transform: scale(1);
  }
}
.fx-heal {
  color: #86efac;
}
.fx-poison {
  color: #4ade80;
}
.fx-buff,
.fx-debuff {
  font-size: 1.25rem;
}
.fx-buff {
  color: #6ee7b7;
}
.fx-debuff {
  color: #fda4af;
}
@keyframes fx-float-up {
  0% {
    opacity: 0;
    transform: translate(-50%, -30%) scale(0.5);
  }
  15% {
    opacity: 1;
    transform: translate(-50%, -60%) scale(1.3);
  }
  30% {
    transform: translate(-50%, -70%) scale(1);
  }
  100% {
    opacity: 0;
    transform: translate(-50%, -190%) scale(1);
  }
}
/* 怒吼：三圈白色气息依次向外扩散、渐隐 */
.fx-roar {
  width: 0;
  height: 0;
}
.fx-roar i {
  position: absolute;
  left: -80px;
  top: -80px;
  width: 160px;
  height: 160px;
  border-radius: 50%;
  opacity: 0;
  background: radial-gradient(
    circle,
    transparent 55%,
    rgba(255, 255, 255, 0.55) 72%,
    transparent 100%
  );
  box-shadow: 0 0 24px 6px rgba(255, 255, 255, 0.45);
  animation: fx-roar-ring 0.9s ease-out forwards;
}
.fx-roar i:nth-child(2) {
  animation-delay: 0.12s;
}
.fx-roar i:nth-child(3) {
  animation-delay: 0.24s;
}
@keyframes fx-roar-ring {
  0% {
    opacity: 0.9;
    transform: scale(0.7);
  }
  100% {
    opacity: 0;
    transform: scale(1.9);
  }
}
/* 投掷药水：外层匀速横移，内层抛物线纵移 + 旋转，合成一条弧线 */
.fx-flask {
  width: 0;
  height: 0;
  animation: fx-flask-x var(--dur) linear forwards;
}
.fx-flask b {
  position: absolute;
  left: -16px;
  top: -16px;
  font-size: 32px;
  line-height: 32px;
  filter: drop-shadow(0 0 8px rgba(255, 255, 255, 0.7));
  animation: fx-flask-y var(--dur) linear forwards;
}
@keyframes fx-flask-x {
  to {
    transform: translateX(var(--dx));
  }
}
@keyframes fx-flask-y {
  0% {
    transform: translateY(0) rotate(0deg) scale(0.8);
    animation-timing-function: ease-out;
  }
  45% {
    transform: translateY(calc(var(--dy) * 0.5 - var(--arc))) rotate(300deg) scale(1.15);
    animation-timing-function: ease-in;
  }
  90% {
    opacity: 1;
  }
  100% {
    transform: translateY(var(--dy)) rotate(640deg) scale(1);
    opacity: 0;
  }
}
/* 药瓶碎裂：中心一圈药液扩散 + 八滴飞溅 */
.fx-splash {
  width: 0;
  height: 0;
}
.fx-splash i:first-child {
  position: absolute;
  left: -60px;
  top: -60px;
  width: 120px;
  height: 120px;
  border-radius: 50%;
  background: radial-gradient(circle, var(--c) 0%, transparent 70%);
  opacity: 0;
  animation: fx-splash-pool 0.6s ease-out forwards;
}
.fx-splash i:not(:first-child) {
  position: absolute;
  left: -5px;
  top: -5px;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: var(--c);
  box-shadow: 0 0 8px var(--c);
  animation: fx-splash-drop 0.6s ease-out forwards;
}
@keyframes fx-splash-pool {
  0% {
    opacity: 0.95;
    transform: scale(0.3);
  }
  100% {
    opacity: 0;
    transform: scale(1.7);
  }
}
@keyframes fx-splash-drop {
  0% {
    opacity: 1;
    transform: rotate(var(--r)) translateX(10px);
  }
  100% {
    opacity: 0;
    transform: rotate(var(--r)) translateX(80px) scale(0.4);
  }
}
/* 剑阵：剑尖朝下，容器顶边 = 敌人脚下的线，剑身向上伸出 */
.fx-swords {
  height: 0;
}
.fx-swords i {
  position: absolute;
  width: 34px;
  height: 187px;
  margin-left: -17px;
  transform-origin: 50% 100%;
  opacity: 0;
  filter: drop-shadow(0 0 7px rgba(186, 230, 253, 0.85));
  animation:
    fx-sword-drop var(--dur) cubic-bezier(0.5, 0, 0.9, 0.6) var(--delay) both,
    fx-sword-fade 0.4s ease-in 1s forwards;
}
/* 下坠时绕剑身轴线翻面（水平压扁再翻回来），落地前转正 */
.fx-swords i svg {
  display: block;
  animation: fx-sword-spin linear both;
}
@keyframes fx-sword-drop {
  0% {
    opacity: 0;
    transform: translate(var(--dx), -700px) rotate(var(--a0));
  }
  15% {
    opacity: 1;
  }
  100% {
    opacity: 1;
    transform: translate(0, 0) rotate(var(--a));
  }
}
@keyframes fx-sword-spin {
  0% {
    transform: scaleX(1);
  }
  18% {
    transform: scaleX(-0.15);
  }
  34% {
    transform: scaleX(1);
  }
  48% {
    transform: scaleX(-0.9);
  }
  60% {
    transform: scaleX(0.2);
  }
  72% {
    transform: scaleX(1);
  }
  84% {
    transform: scaleX(-0.4);
  }
  100% {
    transform: scaleX(1);
  }
}
@keyframes fx-sword-fade {
  to {
    opacity: 0;
  }
}
/* 治疗粒子：多道竖直绿色光柱从下往上飘散、渐隐 */
.fx-heal-particles {
  width: 150px;
  height: 190px;
  margin: -130px 0 0 -75px;
}
.fx-heal-particles span {
  position: absolute;
  bottom: 0;
  width: 4px;
  height: 26px;
  opacity: 0;
  border-radius: 999px;
  background: linear-gradient(180deg, transparent, #6ee7b7 40%, #ecfdf5);
  box-shadow: 0 0 12px 3px rgba(52, 211, 153, 0.8);
  animation: fx-heal-rise 1s ease-out forwards;
}
/* 左右散开、长短错落、先后升起 */
.fx-heal-particles span:nth-child(1) {
  left: 8%;
  height: 22px;
  animation-delay: 0.05s;
}
.fx-heal-particles span:nth-child(2) {
  left: 20%;
  height: 32px;
  animation-delay: 0.28s;
}
.fx-heal-particles span:nth-child(3) {
  left: 31%;
  height: 24px;
  animation-delay: 0.12s;
}
.fx-heal-particles span:nth-child(4) {
  left: 42%;
  height: 36px;
  animation-delay: 0.4s;
}
.fx-heal-particles span:nth-child(5) {
  left: 52%;
  height: 28px;
  animation-delay: 0.02s;
}
.fx-heal-particles span:nth-child(6) {
  left: 62%;
  height: 34px;
  animation-delay: 0.22s;
}
.fx-heal-particles span:nth-child(7) {
  left: 73%;
  height: 20px;
  animation-delay: 0.34s;
}
.fx-heal-particles span:nth-child(8) {
  left: 84%;
  height: 30px;
  animation-delay: 0.08s;
}
.fx-heal-particles span:nth-child(9) {
  left: 94%;
  height: 24px;
  animation-delay: 0.46s;
}
@keyframes fx-heal-rise {
  0% {
    opacity: 0;
    transform: translateY(0) scaleY(0.5);
  }
  20% {
    opacity: 1;
    transform: translateY(-24px) scaleY(1);
  }
  100% {
    opacity: 0;
    transform: translateY(-150px) scaleY(1.15);
  }
}

/* 斩击：一道斜向光刃快速划过 */
.fx-slash {
  width: 190px;
  height: 7px;
  margin: -3px 0 0 -95px;
  border-radius: 999px;
  background: linear-gradient(90deg, transparent, #fff 45%, #fde68a 55%, transparent);
  box-shadow: 0 0 14px 3px rgba(253, 230, 138, 0.9);
  transform: rotate(-35deg);
  animation: fx-slash 0.3s ease-out forwards;
}
.fx-pile-fly {
  animation: fx-pile-fly 0.65s cubic-bezier(0.5, 0, 0.8, 0.4) forwards;
}
.fx-pile-fly.exhaust {
  filter: sepia(1) saturate(4) hue-rotate(-30deg) drop-shadow(0 0 16px rgba(251, 146, 60, 0.9));
}
@keyframes fx-pile-fly {
  0% {
    opacity: 1;
    transform: translate(-50%, -50%) scale(0.75);
  }
  100% {
    opacity: 0.2;
    transform: translate(calc(-50% + var(--dx)), calc(-50% + var(--dy))) scale(0.12);
  }
}
@keyframes fx-slash {
  0% {
    opacity: 1;
    transform: rotate(-35deg) scaleX(0);
  }
  50% {
    opacity: 1;
    transform: rotate(-35deg) scaleX(1);
  }
  100% {
    opacity: 0;
    transform: rotate(-35deg) scaleX(1.1);
  }
}
</style>
