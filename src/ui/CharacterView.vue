<script setup lang="ts">
import Emoji from '@/ui/Emoji.vue'
import { computed } from 'vue'
import { characterSprite } from './characterSprites'

import HeroSprite from './battle/HeroSprite.vue'
import { hasFrames, heroMask, type HeroClip } from './battle/heroMotion'
const emit = defineEmits<{ finish: [key: number] }>()
const props = defineProps<{
  id: string
  name: string
  icon: string
  clip?: HeroClip
  still?: boolean
}>()
const sprite = computed(() => heroMask(props.id) ?? characterSprite(props.id))
</script>

<template>
  <div class="relative w-32 h-36 flex items-end justify-center">
    <HeroSprite
      v-if="hasFrames(id) && !still"
      :id="id"
      :name="name"
      :clip="clip"
      @finish="emit('finish', $event)"
    />
    <img
      v-else-if="sprite"
      :class="{ pixelated: hasFrames(id) }"
      :src="sprite"
      :alt="name"
      draggable="false"
      class="character-sprite"
    />
    <div v-else class="character-placeholder">
      <span class="character-placeholder-body" />
      <span class="character-placeholder-head"><Emoji :e="icon" /></span>
    </div>
    <span class="character-shadow" />
  </div>
</template>

<style scoped>
.pixelated {
  image-rendering: pixelated;
}
.character-sprite {
  width: 100%;
  height: 100%;
  object-fit: contain;
  object-position: bottom center;
  pointer-events: none;
  transform-origin: 50% 100%;
  filter: drop-shadow(0 6px 6px rgba(0, 0, 0, 0.65));
}

.character-placeholder {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-end;
  width: 100%;
  height: 100%;
}

.character-placeholder-body {
  position: absolute;
  bottom: 4px;
  left: 50%;
  width: 52px;
  height: 120px;
  transform: translateX(-50%);
  border-radius: 50% 50% 18px 18px;
  background: linear-gradient(180deg, #54473a, #18130f 70%);
  border: 2px solid #3a3029;
  box-shadow: inset 0 0 18px rgba(0, 0, 0, 0.6);
}

.character-placeholder-head {
  position: absolute;
  top: 18px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 1;
  font-size: 1.6rem;
  line-height: 1;
  filter: drop-shadow(0 2px 3px rgba(0, 0, 0, 0.8));
}

.character-shadow {
  position: absolute;
  left: 50%;
  bottom: -2px;
  width: 72%;
  height: 12px;
  transform: translateX(-50%);
  border-radius: 50%;
  background: radial-gradient(ellipse, rgba(0, 0, 0, 0.55), transparent 70%);
  pointer-events: none;
}
</style>
