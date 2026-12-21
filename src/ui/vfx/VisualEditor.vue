<script setup lang="ts">
import { ref } from 'vue'
import { catalog } from '@/vfx/catalog'
import { defaults, readLibrary, storageKey } from '@/vfx/library'
import { motions, slots, cleanRule, type Group, type Rule, type Cue } from '@/vfx/rules'
import { ruleKey, rules, ruleFor } from '@/vfx/game'
const props = defineProps<{ group: Group; id: string }>()
const dev = import.meta.env.DEV
const key = props.group + ':' + props.id
const draft = ref(ruleFor(props.group, props.id))
const fields = Object.entries(slots[props.group]) as [keyof Omit<Rule, 'motion'>, string][]
function presets() {
  try {
    return readLibrary(localStorage.getItem(storageKey)).presets
  } catch {
    return []
  }
}
const saved = presets()
const token = (cue: Cue) => JSON.stringify({ id: cue.id, settings: cue.settings })
const choices = catalog.map((item) => ({
  label: item.title + ' · ' + item.name,
  value: token({ id: item.id, settings: defaults }),
}))
const message = ref(''),
  busy = ref(false)
function select(field: keyof Omit<Rule, 'motion'>, e: Event) {
  const value = (e.target as HTMLSelectElement).value
  if (value) draft.value[field] = JSON.parse(value)
  else delete draft.value[field]
  message.value = ''
}
async function save(reset = false) {
  const rule = reset ? {} : cleanRule(props.group, draft.value)
  const next = { ...rules }
  if (Object.keys(rule).length) next[key] = rule
  else delete next[key]
  busy.value = true
  try {
    if (dev) {
      const res = await fetch('/__dev/visuals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Visual-Editor': '1' },
        body: JSON.stringify({ key, rule }),
      })
      if (!res.ok) throw new Error('保存失败')
    } else localStorage.setItem(ruleKey, JSON.stringify(next))
    if (next[key]) rules[key] = rule
    else delete rules[key]
    draft.value = ruleFor(props.group, props.id)
    message.value = reset ? '已恢复自动匹配' : '已保存特效'
  } catch {
    message.value = '保存失败，请重试'
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <details class="visual-editor" @change="message = ''">
    <summary>像素特效 · {{ dev ? '保存到项目' : '仅本机' }}</summary>
    <fieldset :disabled="busy">
      <label v-if="group === 'card'"
        >动作模板<select v-model="draft.motion">
          <option :value="undefined">自动匹配</option>
          <option v-for="(label, k) in motions" :key="k" :value="k">{{ label }}</option>
        </select></label
      >
      <label v-for="[field, title] in fields" :key="field"
        >{{ title }}特效
        <select :value="draft[field] ? token(draft[field]!) : ''" @change="select(field, $event)">
          <option value="">自动匹配</option>
          <option v-if="draft[field]" :value="token(draft[field]!)">
            当前 · {{ catalog.find((x) => x.id === draft[field]?.id)?.name }}
          </option>
          <optgroup v-if="saved.length" label="图鉴预设">
            <option v-for="p in saved" :key="p.name" :value="token(p)">{{ p.name }}</option>
          </optgroup>
          <optgroup label="全部素材">
            <option v-for="item in choices" :key="item.value" :value="item.value">
              {{ item.label }}
            </option>
          </optgroup>
        </select></label
      >
      <div>
        <button type="button" @click="save()">保存特效</button
        ><button type="button" @click="save(true)">恢复自动匹配</button
        ><span role="status">{{ message }}</span>
      </div>
    </fieldset>
  </details>
</template>
<style scoped>
.visual-editor {
  border: 1px solid #745433;
  border-radius: 6px;
  padding: 10px 14px;
  background: #251c16;
  color: #f5d798;
  font-size: 14px;
}
summary,
button,
select {
  cursor: pointer;
}
fieldset {
  display: grid;
  gap: 8px;
  border: 0;
  padding: 12px 0 0;
  margin: 0;
}
label {
  display: grid;
  grid-template-columns: 6em 1fr;
  align-items: center;
}
button,
select {
  background: #171312;
  border: 1px solid #785c39;
  color: #f1e6d4;
  padding: 5px 10px;
  border-radius: 4px;
  margin-right: 8px;
  font: inherit;
}
button:first-child {
  color: #ffe197;
  border-color: #cd9239;
}
button:hover,
select:hover {
  background: #443221;
}
</style>
