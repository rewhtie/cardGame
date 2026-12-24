<script setup lang="ts">
import Emoji from '@/ui/Emoji.vue'
import { characters } from '@/data/characters'
import { relics } from '@/data/items'

import { characterSprite } from './characterSprites'
import PixelButton from './pixel/PixelButton.vue'

defineEmits<{ choose: [id: string]; back: [] }>()
</script>

<template>
  <section class="pixel px-room px-center roster absolute inset-0 z-20">
    <h1 class="px-heading">选择职业</h1>
    <div class="px-choices">
      <button
        v-for="c in characters"
        :key="c.id"
        class="px-button px-choice"
        :aria-label="c.name"
        @click="$emit('choose', c.id)"
      >
        <span class="portrait px-frame"
          ><img v-if="characterSprite(c.id)" :src="characterSprite(c.id)" alt="" /><Emoji
            v-else
            :e="c.icon"
        /></span>
        <strong>{{ c.name }}</strong>
        <span class="px-badge">初始 {{ c.deck.length }} 张牌</span>
        <small class="bio">{{ c.desc }}</small>
        <span v-for="id in c.relics" :key="id" class="gift"
          ><b><Emoji :e="relics[id]?.icon" /> {{ relics[id]?.name }}</b
          ><small>{{ relics[id]?.text }}</small></span
        >
      </button>
    </div>
    <PixelButton class="back" @click="$emit('back')">返回</PixelButton>
  </section>
</template>
<style scoped>
.roster {
  padding: 20px 40px;
  gap: 18px;
  container-type: size;
}
h1 {
  margin: 0;
  width: 440px;
  font-size: 32px;
}
.px-choice {
  gap: 8px;
}
.portrait {
  grid-template: minmax(0, 1fr) / minmax(0, 1fr);
  height: clamp(130px, calc(100cqh - 415px), 215px);
  width: 100%;
  font-size: 64px;
  background: linear-gradient(#181520 80%, #624153 80% 83%, #302433 83%);
  border-color: #644657;
}
.portrait img {
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  object-fit: contain;
  object-position: bottom;
  filter: drop-shadow(3px 4px #100f18);
}
.px-choice:is(:hover, :focus-visible) .portrait {
  border-color: var(--gold);
}
.bio {
  flex: 1;
}
.gift {
  display: grid;
  gap: 4px;
  border-top: 2px solid var(--bronze);
  padding-top: 8px;
  width: 100%;
  min-height: 82px;
  align-content: start;
}
b {
  color: var(--gold);
}
.back {
  width: 156px;
  font-size: 18px;
}
</style>
