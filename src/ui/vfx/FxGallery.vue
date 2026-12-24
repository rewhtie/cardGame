<script setup lang="ts">
import PixelSlider from '../pixel/PixelSlider.vue'
import { computed, onMounted, ref, watch } from 'vue'
import { characters } from '@/data/characters'
import { enemyCatalog } from '@/data/enemies'
import { enemySprite } from '../enemySprites'
import { characterSprite } from '../characterSprites'
import { catalog, categories, matches, type Entry } from '@/vfx/catalog'
import { defaults, readLibrary, storageKey, type Preset } from '@/vfx/library'
import license from '@/vendor/pixelfx/LICENSE?raw'
import notice from '@/vendor/pixelfx/NOTICE.md?raw'
import FxStage from './FxStage.vue'

defineEmits<{ close: [] }>()
const heroes = characters.filter((c) => characterSprite(c.id))
const enemies = enemyCatalog.map((e) => e.def).filter((e) => enemySprite(e.id))
const hero = ref('warrior'),
  enemy = ref('slime'),
  background = ref('theme-bg')
const paused = ref(window.matchMedia('(prefers-reduced-motion: reduce)').matches)
const replay = ref(0)
const current = ref(catalog.find((f) => f.id === 'melee/sword-slash')!)
const settings = ref({ ...defaults })
const category = ref(''),
  query = ref(''),
  onlyFavorites = ref(false)
const library = ref(readLibrary(null))
const message = ref(''),
  presetName = ref('')
const showLicense = ref(false)
const results = ref<HTMLDivElement>()
const search = ref<HTMLInputElement>(),
  idInput = ref<HTMLInputElement>()
onMounted(() => {
  try {
    library.value = readLibrary(localStorage.getItem(storageKey))
  } catch {
    message.value = '本机存储不可用，收藏与预设仅本次有效'
  }
  if (window.matchMedia('(pointer: fine)').matches) search.value?.focus()
  revealSelection()
})
function revealSelection() {
  results.value?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' })
}
const favorite = computed(() => library.value.favorites.includes(current.value.id))
const filtered = computed(() =>
  catalog.filter(
    (f) =>
      (!category.value || category.value === f.category) &&
      (!onlyFavorites.value || library.value.favorites.includes(f.id)) &&
      matches(f, query.value),
  ),
)
watch([filtered, current], revealSelection, { flush: 'post' })
watch(filtered, (list) => {
  if (list.length && !list.some((f) => f.id === current.value.id)) choose(list[0]!)
})
function choose(f: Entry) {
  current.value = f
  settings.value = { ...defaults }
  message.value = ''
  presetName.value = ''
  replay.value++
}
function persist(text: string) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(library.value))
    message.value = text
  } catch {
    message.value = '无法写入本机，改动仅本次有效'
  }
}
function toggleFavorite() {
  const id = current.value.id
  library.value.favorites = favorite.value
    ? library.value.favorites.filter((f) => f !== id)
    : [id, ...library.value.favorites]
  persist(favorite.value ? '已收藏' : '已取消收藏')
}
function save() {
  const name = presetName.value.trim()
  if (!name) return
  if (library.value.presets.some((p) => p.name === name)) {
    message.value = '预设名称已存在，请换一个名称'
    return
  }
  library.value.presets.unshift({ id: current.value.id, name, settings: { ...settings.value } })
  presetName.value = ''
  persist('预设已保存到本机')
}
function restart() {
  paused.value = false
  replay.value++
}
function removePreset(i: number) {
  library.value.presets.splice(i, 1)
  persist('已删除预设')
}
function clearFilters() {
  category.value = query.value = ''
  onlyFavorites.value = false
}
function apply(p: Preset) {
  clearFilters()
  choose(catalog.find((f) => f.id === p.id)!)
  settings.value = { ...p.settings }
  message.value = `已应用：${p.name}`
}
async function copyId() {
  try {
    await navigator.clipboard.writeText(current.value.id)
    message.value = '已复制特效 ID'
  } catch {
    idInput.value?.select()
    message.value = '已选中 ID，请手动复制'
  }
}
const ranges = [
  { key: 'scale', label: '大小', min: 0.5, max: 2, step: 0.05, unit: '×' },
  { key: 'speed', label: '速度', min: 0.25, max: 3, step: 0.25, unit: '×' },
  { key: 'hue', label: '色相', min: 0, max: 360, step: 1, unit: '°' },
] as const
</script>

<template>
  <section
    class="gallery pixel"
    aria-label="特效图鉴"
    @keydown.esc.stop="showLicense ? (showLicense = false) : $emit('close')"
  >
    <header>
      <button class="px-button" @click="$emit('close')">‹ 返回图鉴</button>
      <h2>特效图鉴</h2>
      <span>{{ categories.length }} 类 · {{ catalog.length }} 个特效</span>
      <button class="px-button credits" @click="showLicense = true">PixelFX · 许可</button>
    </header>
    <aside class="px-panel index">
      <input
        ref="search"
        v-model="query"
        type="search"
        placeholder="搜索中文、英文或 ID"
        aria-label="搜索特效"
      />
      <div class="row">
        <select v-model="category" aria-label="特效分类">
          <option value="">全部分类</option>
          <option v-for="c in categories" :key="c.key" :value="c.key">
            {{ c.title }}（{{ c.count }}）
          </option>
        </select>
        <button
          class="px-button"
          :aria-pressed="onlyFavorites"
          @click="onlyFavorites = !onlyFavorites"
        >
          ★ {{ library.favorites.length }}
        </button>
      </div>
      <small>匹配 {{ filtered.length }} 项</small>
      <div ref="results" class="results">
        <button
          v-for="fx in filtered"
          :key="fx.id"
          class="px-button"
          :aria-pressed="current.id === fx.id"
          @click="choose(fx)"
        >
          <span>{{ fx.name }} {{ library.favorites.includes(fx.id) ? '★' : '' }}</span
          ><small>{{ fx.title }}</small>
        </button>
        <p v-if="!filtered.length">
          没有符合条件的特效。<button class="px-button" @click="clearFilters">清空筛选</button>
        </p>
      </div>
    </aside>
    <main>
      <div class="row title">
        <h2>{{ current.name }}</h2>
        <span>{{ current.english }}</span>
        <button class="px-button" :aria-pressed="favorite" @click="toggleFavorite">
          {{ favorite ? '★ 已收藏' : '☆ 收藏' }}
        </button>
      </div>
      <FxStage
        :id="current.id"
        :settings="settings"
        :hero="hero"
        :enemy="enemy"
        :background="background"
        :paused="paused"
        :replay="replay"
      />
      <div class="row controls">
        <button class="px-button primary" @click="paused = !paused">
          {{ paused ? '▶ 播放' : 'Ⅱ 暂停' }}
        </button>
        <button class="px-button" @click="restart">重播</button>
        <input
          ref="idInput"
          readonly
          :value="current.id"
          aria-label="特效 ID"
          @click="idInput?.select()"
        />
        <button class="px-button" @click="copyId">复制 ID</button>
      </div>
      <div class="row scene">
        <select v-model="hero" aria-label="预览角色">
          <option value="">仅特效</option>
          <option v-for="c in heroes" :key="c.id" :value="c.id">{{ c.name }}</option>
        </select>
        <select v-model="enemy" :disabled="!hero" aria-label="受击怪物">
          <option v-for="e in enemies" :key="e.id" :value="e.id">{{ e.name }}</option>
        </select>
        <select v-model="background" aria-label="背景">
          <option value="theme-bg">战斗背景</option>
          <option value="sky">夜幕</option>
          <option value="dark">暗底</option>
          <option value="light">浅底</option>
        </select>
      </div>
    </main>
    <aside class="px-panel params">
      <div class="row">
        <h3>演出参数</h3>
        <button class="px-button" @click="settings = { ...defaults }">重置</button>
      </div>
      <label v-for="r in ranges" :key="r.key"
        >{{ r.label }}<output>{{ settings[r.key] }}{{ r.unit }}</output>
        <PixelSlider
          v-model="settings[r.key]"
          :aria-label="r.label"
          :min="r.min"
          :max="r.max"
          :step="r.step"
        />
      </label>
      <label><input v-model="settings.flip" type="checkbox" /> 水平镜像</label>
      <h3>本机预设</h3>
      <form class="row" @submit.prevent="save">
        <input
          v-model="presetName"
          placeholder="预设名称"
          maxlength="24"
          aria-label="预设名称"
        /><button class="px-button" :disabled="!presetName.trim()">保存</button>
      </form>
      <small role="status">{{ message || '保存当前特效和演出参数' }}</small>
      <div class="presets">
        <div v-for="(p, i) in library.presets" :key="p.name" class="row">
          <button class="px-button" :title="p.id" @click="apply(p)">{{ p.name }}</button>
          <button class="px-button" :aria-label="`删除预设 ${p.name}`" @click="removePreset(i)">
            ×
          </button>
        </div>
      </div>
    </aside>
    <div v-if="showLicense" class="license">
      <button class="px-button" @click="showLicense = false">返回特效图鉴</button>
      <pre>{{ license + '\n' + notice }}</pre>
    </div>
  </section>
</template>

<style scoped>
.gallery {
  position: absolute;
  inset: 0;
  z-index: 40;
  color: #f2e6cc;
  display: grid;
  grid-template-columns: 282px minmax(0, 1fr) 290px;
  grid-template-rows: 60px minmax(0, 1fr);
  gap: 12px 16px;
  padding: 0 20px 20px;
  font-size: 17px;
  accent-color: #e6bd76;
}
header,
.row {
  display: flex;
  align-items: center;
  gap: 10px;
}
header {
  grid-column: 1/-1;
  border-bottom: 2px solid var(--bronze);
  gap: 20px;
}
h2,
h3 {
  margin: 0;
  color: var(--gold);
}
h2 {
  font-size: 25px;
}
h3 {
  font-size: 19px;
}
small,
header span,
.title span {
  color: var(--muted);
  font-size: 15px;
}
.credits,
.title button,
.params h3 + button {
  margin-left: auto;
}
button {
  min-width: 0;
  padding: 6px 10px;
  font-size: 16px;
}
input:not([type='checkbox']),
select {
  min-width: 0;
  width: 100%;
  font: inherit;
  border: 2px solid #705363;
  background: var(--abyss);
  color: var(--paper);
  padding: 7px 9px;
}
select {
  cursor: pointer;
}
select:disabled {
  opacity: 0.55;
}
input::placeholder {
  color: var(--muted);
}
.row button {
  flex-shrink: 0;
}
aside,
main {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-top: 14px;
  overflow: auto;
}
.results,
.presets {
  overflow-y: auto;
  min-height: 0;
  flex: 1;
}
.results button {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  border: 0;
  border-bottom: 1px solid #504152;
  background: var(--slate);
  box-shadow: none;
  text-shadow: none;
  font-weight: 500;
  padding: 10px 12px;
  border-radius: 0;
}
.results button:hover {
  background: var(--stone);
}
.results button[aria-pressed='true'] {
  box-shadow: inset 4px 0 #e6bd76;
  background: #642535;
}
main {
  justify-content: safe center;
  gap: 10px;
  padding: 4px;
}
main > * {
  flex-shrink: 0;
}
.title span {
  text-transform: capitalize;
}
.controls input {
  text-align: center;
  font-size: 16px;
  background: var(--abyss);
  color: #d5b998;
  user-select: text;
}
.params {
  gap: 10px;
}
.params > h3 {
  padding-top: 14px;
  border-top: 1px solid #694331;
}
output {
  float: right;
  color: #edc891;
  font-variant-numeric: tabular-nums;
}
.presets .row {
  margin-bottom: 7px;
}
.presets button:first-child {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: left;
}
.license {
  z-index: 2;
  position: absolute;
  inset: 0;
  background: var(--abyss);
  padding: 36px;
  overflow: auto;
}
pre {
  white-space: pre-wrap;
  font: inherit;
  line-height: 1.45;
  user-select: text;
}
main :deep(.stage) {
  box-shadow:
    0 0 0 2px var(--bronze),
    0 4px var(--ink);
}
</style>
