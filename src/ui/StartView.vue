<script setup lang="ts">
import PixelBar from './pixel/PixelBar.vue'
import PixelButton from './pixel/PixelButton.vue'
import { characterSprite } from './characterSprites'
import { quitApp } from '@/platform/window'
import { version } from '../../package.json'
import { computed, onBeforeUnmount, ref } from 'vue'
import type { RunSave } from '@/engine/save'
import { runProgress } from '@/engine/progress'

const props = defineProps<{ save: RunSave | null }>()
const emit = defineEmits<{ start: []; continue: []; codex: []; settings: [] }>()

/** 存档摘要包含重新进入的节点，避免战斗存档显示上一层。 */
const summary = computed(() => {
  const r = props.save?.run
  if (!r) return ''
  const p = runProgress({ ...r, current: props.save?.enter?.id ?? r.current })
  const stage = p.stage === 1 ? '第一阶段' : '第二阶段'
  return `${stage} · 第 ${p.floor} 层 · 生命 ${r.player.hp}/${r.player.maxHp} · 金币 ${r.gold}`
})

// 已有存档时，新游戏需要再点一次确认，避免误覆盖
const armed = ref(false)
let armTimer: ReturnType<typeof setTimeout> | undefined
function newGame() {
  if (!props.save || armed.value) {
    clearTimeout(armTimer)
    armed.value = false
    emit('start')
    return
  }
  armed.value = true
  armTimer = setTimeout(() => (armed.value = false), 3000)
}
onBeforeUnmount(() => clearTimeout(armTimer))

const portrait = computed(() => characterSprite(props.save?.run.character ?? 'warrior'))
</script>
<template>
  <section class="menu pixel">
    <img class="land" src="@/assets/citadel.png" alt="" />
    <img v-if="portrait" :src="portrait" alt="" class="hero" />
    <div class="cover">
      <h1>CardFire</h1>
      <div class="px-heading motto">卡牌 · 爬塔 · 远征</div>
      <nav aria-label="主菜单">
        <PixelButton
          v-if="save"
          icon="play"
          variant="primary"
          aria-label="继续游戏"
          @click="emit('continue')"
          ><span
            >继续游戏<small>{{ summary }}</small
            ><PixelBar :value="save.run.player.hp" :max="save.run.player.maxHp" /></span
        ></PixelButton>
        <PixelButton
          icon="sword"
          :variant="armed ? 'danger' : save ? undefined : 'primary'"
          :aria-label="armed ? '再次点击确认覆盖存档' : '新游戏'"
          @click="newGame"
          ><span aria-live="polite"
            >{{ armed ? '再次点击确认' : '新游戏'
            }}<small v-if="save">{{
              armed ? '将覆盖当前存档' : '开始新旅程会覆盖存档'
            }}</small></span
          ></PixelButton
        >
        <PixelButton icon="book" @click="emit('codex')">图鉴</PixelButton>
        <PixelButton icon="gear" @click="emit('settings')">设置</PixelButton>
      </nav>
    </div>
    <footer>
      <span>v{{ version }}</span
      ><PixelButton icon="exit" @click="quitApp">退出游戏</PixelButton>
    </footer>
  </section>
</template>
<style scoped>
.menu {
  position: absolute;
  inset: 0;
  overflow: hidden;
  display: flex;
  align-items: center;
}
.land {
  position: absolute;
  width: 100%;
  height: 100%;
  image-rendering: pixelated;
}
.hero {
  position: absolute;
  left: 57%;
  bottom: 18%;
  transform: translateX(-50%);
  width: 24%;
  height: 37%;
  object-fit: contain;
  object-position: bottom;
  filter: drop-shadow(4px -2px #ff935b) drop-shadow(0 6px #100e1a);
}
.cover {
  position: relative;
  width: 480px;
  margin: 0 0 32px 88px;
  text-align: center;
}
h1 {
  font-size: 102px;
  font-weight: 1000;
  line-height: 1.14;
  letter-spacing: -4px;
  margin: 0;
  color: #ffdb88;
  -webkit-text-stroke: 6px #1c0b1e;
  paint-order: stroke fill;
  text-shadow:
    0 -4px #fff2c1,
    0 5px #e78042,
    0 10px #9f3030,
    0 14px #56172c,
    5px 17px #090810;
}
.motto {
  font-size: 17px;
  letter-spacing: 6px;
  margin: 22px 48px 40px;
}
nav {
  display: grid;
  gap: 14px;
  margin: auto;
  width: 354px;
  filter: drop-shadow(0 5px #080711);
}
nav .px-button {
  display: grid;
  place-items: center;
  font-size: 22px;
  letter-spacing: 4px;
  min-height: 58px;
  border: 0;
  padding: 12px 8px;
  box-shadow:
    inset 0 0 0 3px var(--bronze),
    inset 0 0 0 6px #160f1b,
    inset 0 9px #ffffff24,
    inset 0 -10px #0005;
  background-color: #292437;
  clip-path: polygon(
    0 8px,
    4px 8px,
    4px 4px,
    8px 4px,
    8px 0,
    calc(100% - 8px) 0,
    calc(100% - 8px) 4px,
    calc(100% - 4px) 4px,
    calc(100% - 4px) 8px,
    100% 8px,
    100% calc(100% - 8px),
    calc(100% - 8px) calc(100% - 8px),
    calc(100% - 8px) 100%,
    8px 100%,
    8px calc(100% - 8px),
    0 calc(100% - 8px)
  );
}
nav .primary {
  background-color: #a32e34;
  --bronze: #ffc96e;
}
nav .danger {
  background-color: #681829;
}
nav :deep(svg) {
  position: absolute;
  left: 42px;
  top: 15px;
}
nav .px-button:is(:hover, :focus-visible) {
  --bronze: var(--gold);
  transform: translateX(7px);
  background-color: #66313a;
}
nav .px-button:is(:hover, :focus-visible)::before {
  content: '';
  position: absolute;
  left: 15px;
  top: 21px;
  height: 16px;
  background: var(--gold);
  clip-path: polygon(
    0 0,
    33% 0,
    33% 20%,
    66% 20%,
    66% 40%,
    100% 40%,
    100% 60%,
    66% 60%,
    66% 80%,
    33% 80%,
    33% 100%,
    0 100%
  );
  width: 12px;
}
.px-bar {
  margin: 4px auto 0;
  height: 9px;
}
small {
  display: block;
  letter-spacing: 0;
  font-size: 14px;
  font-weight: 500;
  color: var(--paper);
  margin-top: 3px;
}
footer {
  position: absolute;
  bottom: 20px;
  left: 56px;
  right: 28px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  color: var(--muted);
}
footer button {
  display: flex;
  align-items: center;
  gap: 10px;
  background: var(--abyss);
}
</style>
