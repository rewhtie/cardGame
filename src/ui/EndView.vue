<script setup lang="ts">
import { computed } from 'vue'
import { characterById } from '@/data/characters'
import { characterSprite } from './characterSprites'
import PixelFx from './vfx/PixelFx.vue'
import PixelIcon from './pixel/PixelIcon.vue'
import PixelButton from './pixel/PixelButton.vue'
import RunProgress from './RunProgress.vue'

const props = defineProps<{
  victory: boolean
  character?: string
  deckCount: number
  relicCount: number
  seed: string
  progress: { stage: number; floor: number }
}>()
const hero = computed(() => characterById(props.character))
defineEmits<{ menu: []; retry: [] }>()
</script>
<template>
  <section class="pixel px-room ending" :class="{ won: victory }">
    <div class="absolute inset-0 overflow-hidden opacity-45 pointer-events-none">
      <PixelFx :fx="victory ? 'ui/confetti' : 'weather/rain'" full ambient :duration="1100" />
      <PixelFx
        v-if="victory"
        fx="explosions/firework-burst"
        :size="3"
        style="top: 24%; left: 72%"
      />
    </div>
    <article class="px-panel record">
      <h1 class="px-heading">
        <PixelIcon :name="victory ? 'crown' : 'sword'" />{{ victory ? '通关！' : '游戏结束' }}
      </h1>
      <div class="details">
        <img :src="characterSprite(hero.id)" alt="" class="px-frame" />
        <div class="results">
          <strong>{{ hero.name }}</strong>
          <RunProgress :progress="progress" />
          <span><PixelIcon name="card" />{{ deckCount }} 张牌</span>
          <span><PixelIcon name="relic" />{{ relicCount }} 件遗物</span>
        </div>
      </div>
      <div class="seed">
        种子 <b class="select-text">{{ seed }}</b>
      </div>
      <footer>
        <PixelButton variant="primary" icon="reset" @click="$emit('retry')">同种子重来</PixelButton>
        <PixelButton icon="home" @click="$emit('menu')">返回主菜单</PixelButton>
      </footer>
    </article>
  </section>
</template>
<style scoped>
.ending {
  position: relative;
  display: flex;
  align-items: center;
  padding-left: 12%;
  background-image: linear-gradient(#140e1b55, #140e1b55), url('../assets/citadel.png');
}
.record {
  position: relative;
  display: grid;
  gap: 22px;
  width: 490px;
  padding: 32px;
}
h1,
footer,
.details,
.results span {
  display: flex;
  align-items: center;
  gap: 14px;
}
h1 {
  font-size: 42px;
  justify-content: center;
}
.ending:not(.won) h1,
.ending:not(.won) h1 svg {
  color: #f79375;
}
.ending:not(.won) img {
  filter: grayscale(0.85);
}
.details {
  gap: 26px;
}
img {
  width: 184px;
  height: 184px;
  object-fit: contain;
  object-position: bottom;
}
.results {
  display: grid;
  gap: 12px;
}
strong {
  font-size: 22px;
  color: var(--gold);
}
.seed {
  padding: 12px 0;
  border-block: 2px solid #584654;
  color: var(--muted);
  text-align: center;
  overflow-wrap: anywhere;
}
b {
  letter-spacing: 2px;
  color: var(--paper);
}
footer button {
  flex: 1;
  min-height: 46px;
}
</style>
