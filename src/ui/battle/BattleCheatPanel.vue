<script setup lang="ts">
import { ref } from 'vue'
import { BUFFS, DEBUFFS } from '@/engine/statuses'
import type { Action, BattleState } from '@/engine/types'

defineProps<{ state: BattleState; canAct: boolean; hasRelics?: boolean }>()
const emit = defineEmits<{ action: [action: Action] }>()

const cheatOpen = ref(false)
const cheatStatusId = ref(BUFFS[0]?.id ?? '')
const cheatTarget = ref<'player' | number>('player')
const cheatStacks = ref(1)
const CHEAT_STACK_PRESETS = [-99, -1, 1, 3, 5, 10]
const cheatBtn =
  'px-2.5 py-1 rounded-md border border-red-400/30 bg-red-900/70 hover:bg-red-700 text-xs text-red-50 shadow transition-colors disabled:(opacity-40 cursor-not-allowed hover:bg-red-900/70)'
const cheatField =
  'flex-1 min-w-0 h-7 rounded-md border border-slate-600 px-2 text-xs outline-none focus:border-red-400'
// 原生控件的文字色用内联样式强制指定，避免被浏览器默认的黑字覆盖
const cheatFieldStyle = { color: '#f1e9dc', backgroundColor: '#2d2420', colorScheme: 'dark' }
function applyCheatStatus() {
  const stacks = Math.trunc(Number(cheatStacks.value))
  if (!cheatStatusId.value || !stacks) return
  const t = cheatTarget.value
  emit('action', {
    type: 'cheatStatus',
    side: t === 'player' ? 'player' : 'enemy',
    enemyIndex: t === 'player' ? 0 : t,
    status: cheatStatusId.value,
    stacks,
  })
}
</script>

<template>
  <div
    class="absolute right-3 z-50 flex flex-col items-end gap-1.5"
    :class="hasRelics ? 'top-28' : 'top-16'"
  >
    <button
      :class="cheatBtn"
      :disabled="!canAct"
      @click="emit('action', { type: 'cheatDamage', amount: 9999 })"
    >
      作弊：直接胜利
    </button>
    <button
      :class="cheatBtn"
      :disabled="!canAct"
      @click="emit('action', { type: 'cheatDraw', count: 3 })"
    >
      作弊：抽三张牌
    </button>
    <button
      :class="cheatBtn"
      :disabled="!canAct"
      @click="emit('action', { type: 'cheatEnergy', amount: 3 })"
    >
      作弊：回复3点能量
    </button>
    <button :class="cheatBtn" :aria-expanded="cheatOpen" @click="cheatOpen = !cheatOpen">
      作弊：添加状态 {{ cheatOpen ? '▲' : '▼' }}
    </button>
    <div
      v-if="cheatOpen"
      class="flex flex-col gap-2 p-3 w-64 rounded-lg border border-red-400/30 bg-slate-900/95 shadow-xl backdrop-blur text-xs text-slate-100"
    >
      <label class="flex items-center gap-2">
        <span class="w-8 shrink-0 text-slate-400">状态</span>
        <select v-model="cheatStatusId" :class="cheatField" :style="cheatFieldStyle">
          <optgroup label="增益">
            <option v-for="d in BUFFS" :key="d.id" :value="d.id">{{ d.icon }} {{ d.name }}</option>
          </optgroup>
          <optgroup label="减益">
            <option v-for="d in DEBUFFS" :key="d.id" :value="d.id">
              {{ d.icon }} {{ d.name }}
            </option>
          </optgroup>
        </select>
      </label>
      <label class="flex items-center gap-2">
        <span class="w-8 shrink-0 text-slate-400">目标</span>
        <select v-model="cheatTarget" :class="cheatField" :style="cheatFieldStyle">
          <option value="player">玩家</option>
          <option v-for="(e, i) in state.enemies" :key="i" :value="i">
            敌人 {{ i + 1 }}：{{ e.def.name }}{{ e.hp <= 0 ? '（已死亡）' : '' }}
          </option>
        </select>
      </label>
      <label class="flex items-center gap-2">
        <span class="w-8 shrink-0 text-slate-400">层数</span>
        <input
          v-model.number="cheatStacks"
          type="number"
          step="1"
          :class="cheatField"
          :style="cheatFieldStyle"
        />
      </label>
      <p class="pl-10 -mt-1 text-slate-400">正数加层，负数扣层，扣光即移除</p>
      <div class="flex gap-1 pl-10">
        <button
          v-for="n in CHEAT_STACK_PRESETS"
          :key="n"
          class="flex-1 h-6 rounded border text-xs transition-colors"
          :class="
            cheatStacks === n
              ? 'border-red-400 bg-red-800 text-white'
              : 'border-slate-600 bg-slate-800 text-slate-200 hover:border-red-400/60'
          "
          @click="cheatStacks = n"
        >
          {{ n }}
        </button>
      </div>
      <button
        :class="[cheatBtn, 'h-8 justify-center text-sm']"
        :disabled="!canAct"
        @click="applyCheatStatus"
      >
        {{ cheatStacks < 0 ? '扣除' : '施加' }}
      </button>
    </div>
  </div>
</template>
