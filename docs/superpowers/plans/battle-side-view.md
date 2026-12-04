# 战斗界面 2D 横版 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把战斗界面从「怪物一排 + 玩家左下角面板」改成横版对峙：玩家模型在左、怪物在右、共用一条地平线，每个模型下方统一血条与 buff，能量移到左下角横条。

**Architecture:** 玩家模型由一个新增的 `CharacterView` 渲染，立绘通过 `import.meta.glob('@/assets/characters/*.webp')` 查找，缺图时回退到「剪影 + 职业 emoji」占位符。`BattleView` 的敌方行与玩家面板合并成一个横版舞台，玩家铭牌留在 `BattleView` 内以便保留 `playerEl` / `blockEl` / `energyEl` 三个特效锚点。`EnemyView` 只调整铭牌顺序。

**Tech Stack:** Vue 3 `<script setup>`、TypeScript、UnoCSS、Vite `import.meta.glob`。

**Spec:** `docs/superpowers/specs/battle-side-view-design.md`

## Global Constraints

- 设计分辨率 1280×720，舞台整体等比缩放；战斗区可用高度约 328px（720 − 144 `pt-36` − 224 手牌行 − 24 `pb-6`）。
- 不写验证测试（用户明确要求）；每个任务的验证只跑 `pnpm typecheck` / `pnpm lint`。
- 不新增依赖、不新增素材文件；`src/assets/characters/` 先留空。
- 以下锚点必须继续有效，不能改名或换成组件实例：
  - `playerEl`：必须指向真实 DOM 节点（受击 / 飘字 / 药水起点）
  - `blockEl`：玩家护盾徽章
  - `energyEl`：能量条
  - `[data-enemy-index]`、`[data-fx="sprite"]`：拖拽选目标与敌人特效
- 拖拽阈值 `HAND_TOP = 470` 与手牌位置不变，不要改。
- 不自动 git commit；用户要求时再提交。
- 怪物立绘不镜像；横版靠站位、地平线、落地阴影表达。
- 主题色沿用现有 UnoCSS 映射（slate 已重映射为墨黑 / 骨白）。

## Review Focus

实现后重点看这五处（没有自动化测试，需要手测）：

1. 玩家立绘缺图时占位符不能是空白或布局塌陷；`src/assets/characters/` 为空时 `import.meta.glob` 必须返回空表。
2. 多个敌人、召唤 / 分裂产生的敌人、随从时，左右两栏不能挤出舞台或压到手牌上。
3. 玩家 buff 很多时（10+ 个能力牌），铭牌不能把立绘顶出地平线或盖住手牌。
4. 出牌拖拽仍能命中每个敌人；敌人被保护时不能选中；`HAND_TOP` 行为不变。
5. 伤害飘字、格挡护盾、回能闪光的落点仍对准模型 / 护盾 / 能量条，不飘到旧面板位置。

---

### Task 1: 角色立绘映射与 CharacterView

**Files:**
- Create: `src/assets/characters/.gitkeep`
- Create: `src/ui/characterSprites.ts`
- Create: `src/ui/CharacterView.vue`

**Interfaces:**
- Produces:
  - `characterSprite(id: string): string | undefined` —— 职业 id 对应的立绘 URL
  - `<CharacterView :id="string" :name="string" :icon="string" />` —— 只画模型，不包含血条 / buff

- [ ] **Step 1: 建立素材目录**

创建空目录并放占位文件，让 Vite 的 glob 在目录为空时不报警：

```bash
mkdir -p src/assets/characters && touch src/assets/characters/.gitkeep
```

- [ ] **Step 2: 写 `src/ui/characterSprites.ts`**

照 `src/ui/enemySprites.ts` 的写法：

```ts
const files = import.meta.glob('@/assets/characters/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>

const sprites = new Map<string, string>(
  Object.entries(files).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1, -5), url]),
)

/** 职业立绘：src/assets/characters/<职业 id>.webp；没有就返回 undefined，由调用方画占位符 */
export function characterSprite(id: string): string | undefined {
  return sprites.get(id)
}
```

- [ ] **Step 3: 写 `src/ui/CharacterView.vue`**

签名与结构：

```vue
<script setup lang="ts">
import Emoji from '@/ui/Emoji.vue'
import { computed } from 'vue'
import { characterSprite } from './characterSprites'

const props = defineProps<{ id: string; name: string; icon: string }>()
const sprite = computed(() => characterSprite(props.id))
</script>

<template>
  <div class="relative w-32 h-36 flex items-end justify-center">
    <img
      v-if="sprite"
      :src="sprite"
      :alt="name"
      draggable="false"
      class="character-sprite"
    />
    <div v-else class="character-placeholder">
      <span class="character-placeholder-body" />
      <span class="character-placeholder-icon"><Emoji :e="icon" /></span>
      <span class="character-placeholder-name">{{ name }}</span>
    </div>
  </div>
</template>
```

样式要求（scoped）：
- `.character-sprite`：`width/height:100%`、`object-fit: contain`、`transform-origin: 50% 100%`、`drop-shadow(0 6px 6px rgba(0,0,0,.65))`
- `.character-placeholder`：`relative w-full h-full flex flex-col items-center justify-end`
- `.character-placeholder-body`：`position:absolute; bottom:4px; left:50%; width:52px; height:120px; transform:translateX(-50%); border-radius:50% 50% 18px 18px; background:linear-gradient(180deg,#54473a,#18130f 70%); border:2px solid #3a3029`
- `.character-placeholder-icon`：`position:relative; z-index:1; font-size:2rem`，贴在人形上部
- `.character-placeholder-name`：`position:relative; z-index:1; margin-bottom:6px; font-size:12px; color:#a38f70`

- [ ] **Step 4: 类型检查**

Run: `pnpm typecheck`
Expected: 通过，无新增错误。

---

### Task 2: BattleView 横版舞台

**Files:**
- Modify: `src/ui/BattleView.vue`

**Interfaces:**
- Consumes: `characterById(id?: string): CharacterDef`（`src/data/characters.ts`）、`CharacterView`（Task 1）
- Produces: `BattleView` 新增可选 prop `character?: string`

- [ ] **Step 1: 增加 prop 与依赖**

在 `defineProps` 里加 `character?: string`。导入：

```ts
import { characterById } from '@/data/characters'
import CharacterView from './CharacterView.vue'
```

新增 computed：

```ts
const character = computed(() => characterById(props.character))
const playerHp = computed(() => Math.max(0, props.state.player.hp + lag.playerHp))
```

- [ ] **Step 2: 用舞台行替换敌方行与玩家面板**

把模板里原来的 `<div class="flex justify-center gap-10">…敌人…</div>` 和底部行的左栏（`ref="playerEl"` 那块）替换成一个舞台行。结构：

```html
<div class="stage relative flex-1 min-h-0 flex items-end justify-between gap-8 px-20" :style="{ '--plate-gap': '100px' }">
  <!-- 玩家：模型参与布局，铭牌绝对定位挂在下方，不参与高度 -->
  <div class="fighter">
    <div ref="playerEl" class="relative">
      <CharacterView :id="character.id" :name="character.name" :icon="character.icon" />
    </div>
    <div class="fighter-plate w-48">
      <div class="flex items-center justify-between text-sm">
        <span class="font-bold">{{ character.name }}</span>
        <span><Emoji e="❤" /> {{ playerHp }}/{{ state.player.maxHp }}</span>
      </div>
      <div class="relative w-full h-4">
        <div class="w-full h-full bg-slate-700 rounded overflow-hidden">
          <div
            class="h-full transition-[width] duration-300"
            :class="shownBlock > 0 ? 'bg-sky-400' : 'bg-red-500'"
            :style="{ width: `${(playerHp / Math.max(1, state.player.maxHp)) * 100}%` }"
          />
        </div>
        <div
          ref="blockEl"
          data-fx="player-block"
          class="absolute left-full -ml-3 -mt-1 top-1/2 -translate-y-1/2 w-10 h-10 drop-shadow-[0_0_6px_rgba(56,189,248,0.8)] transition-opacity duration-150"
          :class="shownBlock > 0 ? 'opacity-100' : 'opacity-0 pointer-events-none'"
        >
          <span class="absolute inset-0 flex items-center justify-center text-4xl leading-none"><Emoji e="🛡" /></span>
          <span class="absolute inset-0 flex items-center justify-center text-xs leading-none font-black text-white [text-shadow:0_0_4px_#0c4a6e,0_0_4px_#0c4a6e]" style="top: 9px">{{ shownBlock }}</span>
        </div>
      </div>
      <StatusIcons :statuses="state.player.statuses" />
    </div>
  </div>

  <!-- 敌人行：保持原有 v-for / v-show / order / data-enemy-index / 随从。
       最多占屏幕 55%（44rem = 704px）：放不下时列距压成负值，模型左右叠成一簇，全部收在右侧；
       叠放的可读性交给层级，不靠间距 -->
  <div class="flex items-end justify-end min-w-0" :style="{ maxWidth: '44rem' }">
    …原敌人 v-for 内容原样保留，外层 div 追加列距 / 错峰 / 抬起（见下）…
  </div>
</div>
```

怪物叠放：列距允许为负，层级解决遮挡。铭牌（名字 / 血条 / buff）压在模型之下，悬浮或拖拽瞄准的那一列整列抬到最上层；这样怪物再多也不用为了不压字去收窄列宽、留间距。

```ts
const ENEMY_AREA_W = 704
const ENEMY_COL_W = 160
const ENEMY_GAP_W = 48
const ENEMY_PLATE_W = 192
const enemyLayout = computed(() => {
  const n = Math.max(1, enemies.value.length)
  // 放得下就用正常间距；放不下摊薄成负间距，总宽恒为 704
  const gap = n > 1 ? Math.min(ENEMY_GAP_W, (ENEMY_AREA_W - n * ENEMY_COL_W) / (n - 1)) : 0
  // 铭牌跟列距走：间距宽给满 192，列被压扁时收到列宽 160
  return { gap, plate: Math.min(ENEMY_PLATE_W, Math.max(ENEMY_COL_W, ENEMY_COL_W + gap)) }
})
// 正整数：奇数位列往上抬一档，偶数位留在原地
const STAGGER_PX = 32
const staggerOf = (i: number) => ((rankOf.value.get(i) ?? i) % 2 ? STAGGER_PX : 0)
const isLeftmost = (i: number) => (rankOf.value.get(i) ?? i) === 0
```

```html
<div
  v-for="(enemy, i) in enemies"
  …
  class="enemy-slot shrink-0"
  :class="{ raised: hoverEnemy === i || aim === i }"
  :style="{
    order: -(enemy.def.actionPriority ?? 0),
    width: `${ENEMY_COL_W}px`,
    '--plate-w': `${enemyLayout.plate}px`,
    marginLeft: isLeftmost(i) ? '0px' : `${enemyLayout.gap}px`,
    marginBottom: `${staggerOf(i)}px`,
  }"
>
```

错峰用 `margin-bottom` 而不是 `transform`：`transform` 会生成层叠上下文，整列的层级被关在自己里面，「我的模型压你的铭牌」就做不到了（`items-end` 对齐的是 margin box，正 margin-bottom 正好把整列顶起来）。最左那一列不加左外边距，其余列用 `margin-left` 排开，负值即叠压——flex 的 `gap` 不接受负数。

层叠规则：

```css
.enemy-slot {
  transition: margin-bottom 0.5s;
}
.enemy-slot:hover,
.enemy-slot.raised {
  position: relative;
  z-index: 20;
}
.stage {
  isolation: isolate; /* 抬起只压过别的怪物列，压不过手牌 / 飘字 */
}
```

`EnemyView` 里模型 `relative z-10`、铭牌 `z-0`，于是同一层里所有模型都画在所有铭牌之上；抬起的一列整列 `z-20`，模型和铭牌一起压过邻居。只改层级不改位置，指针不会因为抬起而落到别的列，悬浮不闪。

要求：
- `playerEl` 只包 `CharacterView`，不要包铭牌（受击位移不能带动血条）。
- `.fighter` / `.fighter-plate` 用 scoped 样式：`.fighter { position: relative; }`，`.fighter-plate { position: absolute; top: 100%; left: 50%; transform: translateX(-50%); }`。
- 敌人列同样套 `.fighter`（模型已在 `EnemyView` 内，`EnemyView` 根节点即模型 + 铭牌），把铭牌绝对定位交给 `EnemyView`（Task 3）。这里只保证敌人行 `items-end`。列宽固定 `ENEMY_COL_W`（160），铭牌宽 `--plate-w` 跟列距走，怪多时列距压成负值、模型叠放。
- 玩家铭牌宽度 `w-48`；血条与护盾样式直接复用敌人那套，不再用 `block-badge` 大徽章。

- [ ] **Step 3: 底部行左栏改成回合 / 能量 / 抽牌堆**

原 `ref="playerEl"` 的左栏整块删除，换成：

```html
<div class="w-40 shrink-0 flex flex-col items-start gap-1">
  <div class="text-sm text-slate-400">回合 {{ state.turn }}</div>
  <!-- 能量只留数字：横条没必要，回能飘字仍以这块为落点 -->
  <div ref="energyEl" class="flex items-center gap-2 text-lg font-bold text-amber-300">
    <Emoji e="⚡" />
    <span class="energy-num">{{ state.player.energy }}/{{ state.player.maxEnergy }}</span>
  </div>
  <PileButton data-pile="draw" kind="draw" label="抽牌堆" :count="state.drawPile.length" @click="openPile = 'draw'" />
</div>
```

`energy-num` 样式（scoped）：`font-variant-numeric: tabular-nums`。能量不画进度条——上限固定、每回合回满，数字加图标已经够，横条只是重复信息。

- [ ] **Step 4: 加落地阴影**

不画地平线——一条横贯屏幕的渐变线在横版里意义不大，敌我分居两侧加脚底阴影已经足够读出前后关系。只给模型脚下加一层椭圆阴影：

```css
::after {
  content: '';
  position: absolute;
  left: 50%;
  bottom: -2px;
  width: 70%;
  height: 12px;
  transform: translateX(-50%);
  border-radius: 50%;
  background: radial-gradient(ellipse, rgba(0, 0, 0, 0.55), transparent 70%);
  pointer-events: none;
}
```

- [ ] **Step 5: 删掉旧面板遗留**

删除 `BattleView.vue` 里不再使用的 `.block-badge` / `.block-icon` / `.block-num` / `.block-badge-on` / `.block-badge-off` / `@keyframes block-pop` 样式，以及原左栏的 `absolute left-[4.75rem] bottom-[18px]` 竖排 `StatusIcons`。

- [ ] **Step 6: 类型检查**

Run: `pnpm typecheck`
Expected: 通过。

---

### Task 3: EnemyView 铭牌顺序

**Files:**
- Modify: `src/ui/EnemyView.vue:291-327`（名字、血条、生命数值、StatusIcons 这一段）

**Interfaces:**
- Consumes: `StatusIcons` 现有接口；`enemy`、`intent` 等现有 props 不变
- Produces: `EnemyView` 根节点仍带 `data-fx="sprite"` 的后代；DOM 结构变化不影响 `[data-enemy-index] [data-fx="sprite"]` 查询

- [ ] **Step 1: 名字与生命数值并成一行**

把

```html
<div class="font-bold">{{ enemy.def.name }}</div>
...
<div class="text-sm"><Emoji e="❤" /> {{ enemy.hp }}/{{ enemy.maxHpOverride ?? enemy.def.maxHp }} …</div>
```

合并到血条上方的一行：

```html
<div class="flex items-center justify-between gap-2 w-48 text-sm">
  <span class="font-bold">{{ enemy.def.name }}</span>
  <span>
    <Emoji e="❤" /> {{ enemy.hp }}/{{ enemy.maxHpOverride ?? enemy.def.maxHp }}
    <span v-if="enemy.stolenGold" class="ml-1 text-amber-300"><Emoji e="🪙" /> {{ enemy.stolenGold }}</span>
  </span>
</div>
```

原来的待爆炸 / 被保护 / 同族恢复 / 复活次数提示保留在这一行之上（原位置）。

- [ ] **Step 2: buff 紧贴血条下方**

把 `<StatusIcons :statuses="enemy.statuses" />` 从末尾移到血条 `div` 之后、生命数值原来的位置之前；最终顺序：

```
意图 / 晕眩（最上）
模型 [data-fx="sprite"]
名字 + 生命数值（一行）
血条（护盾在右侧）
StatusIcons（buff）
```

- [ ] **Step 3: 铭牌与模型要能分开定位**

给 `EnemyView` 根节点加 `relative`，把“名字 + 生命数值 + 血条 + buff”整块包进 `<div class="fighter-plate w-48">`（与 `BattleView` 的 `.fighter-plate` 同名同规则），模型部分（`data-fx="sprite"` 那个 `w-40 h-40`）保持在流内。`.fighter-plate` 是绝对定位，不参与根节点高度，所以根节点高度 = 意图块 + 模型框，`top: 100%` 正好落在模型框底边——与玩家 `CharacterView` 的脚对齐。

```css
.fighter-plate {
  position: absolute;
  top: 100%;
  left: 50%;
  transform: translateX(-50%);
}
```

注意尺寸：有立绘时 `data-fx="sprite"` 的 div 带 `.sprite-art`（`width/height: 9rem`），scoped 规则优先级高于 UnoCSS 的 `w-32 h-32`，所以这个盒子实际就是 144px 高，不是 128px，也不存在“容器 128 + 内容溢出 16”的情况。`top: 100%` 取的就是 144px 盒子的底边，正好等于立绘脚底，和玩家 `h-36`（144px）的脚齐平，不需要再对齐两边高度。

另外根节点只能用 `pt-2`（上内边距）不能用 `p-2`：铭牌挂在 padding-box 底边，留了下内边距敌人的脚会离地平线浮起 8px。


- [ ] **Step 4: 类型检查**

Run: `pnpm typecheck`
Expected: 通过。

---

### Task 4: RunView 传入职业 id

**Files:**
- Modify: `src/ui/RunView.vue:237`

**Interfaces:**
- Consumes: `RunState.character?: string`
- Produces: `BattleView` 收到 `character`

- [ ] **Step 1: 传参**

```html
<BattleView
  v-else-if="run.screen === 'battle' && run.battle"
  :state="run.battle"
  :character="run.character"
  :aim="aimEnemy"
  :has-relics="run.relics.length > 0"
  @action="(action) => emit('send', { type: 'battle', action })"
  @continue="emit('send', { type: 'continue' })"
/>
```

`DevTestView` 与 `SfxScene` 不传，回退到 `characterById(undefined)` 的默认职业。

- [ ] **Step 2: 类型检查**

Run: `pnpm typecheck`
Expected: 通过。

---

### Task 5: 收尾与视觉微调

**Files:**
- Modify: `src/ui/BattleView.vue`、`src/ui/EnemyView.vue`、`src/ui/CharacterView.vue`
- Possibly: `src/ui/StageFrame.vue`（不需要就不动）

- [ ] **Step 1: 跑 lint**

Run: `pnpm lint`
Expected: 无 error；有 style 问题按提示修复。

- [ ] **Step 2: 启动开发服务手测**

Run: `pnpm dev`，打开 `http://localhost:1420`，进一场战斗检查：
- 玩家模型在左、怪物在右，脚在同一条地平线上
- 玩家与怪物的铭牌顺序都是「名字 + 生命 → 血条 → buff」
- 能量条在左下角，出牌 / 回能时飘字落在能量条上
- 拖动攻击牌能命中每个敌人；只剩一只敌人时单击直接打出
- 伤害飘字、护盾、治疗光效落在模型上

- [ ] **Step 3: 按手测结果微调间距**

只调 `w-40` / `h-44` / `gap-16` / `--plate-gap` / 血条宽度这类布局值，不改结构。调完再跑一次 `pnpm typecheck`。

`--plate-gap` 的取值约束（720 设计高度下）：720 − 144（`pt-36`）− 24（`pb-6`）− 224（`h-56`）= 328 是舞台高度；怪物一列 188（上内边距 8 + 意图 28 + 间距 8 + 立绘 144），所以预留 ≤ 100 时意图才停得进舞台、不会顶到状态栏。有指挥牌时舞台被它占掉约 44px，预留相应收到 60。

---

### Task 6: 手牌收起与弧形铺开

**Files:**
- Modify: `src/ui/HandView.vue`、`src/ui/BattleView.vue`

- [ ] **Step 1: 底部行降到一半**

底部行 `h-56` → `h-28`（224 → 112），舞台从 328 涨到 440，怪物一侧多出 112px。
左栏 `gap-2` → `gap-1`：回合 20 + 能量 28 + 牌堆 56 + 两处间距 8 = 112，正好贴住底行上沿；右栏 56 + 8 + 44 = 108，够用。

- [ ] **Step 2: 手牌下沉一半，悬浮只升起单张**

`HandView` 根节点 `min-h-56` → `h-28` + `items-end`：牌高 13rem（208），底行 7rem，牌自然溢出到舞台下方。
收起态 `translateY(8rem)`：牌下沿沉到屏幕外，可见高度 119px（上半张 104px + 抬高 15px）。

根节点再加 `-mb-6`：整排下移一个 `pb-6`，牌槽才落在屏幕最底下（601..720），与露出的那段牌对齐。

悬浮判定和牌的运动必须分开：判定框（`.hand-slot`）固定不动、高 119px（露出的半张再往上加 15px）；牌包在 `.hand-lift` 里，绝对定位 `bottom: 2.4375rem`（24 + 15，展开位 473..681，仍在拉牌锚点 `HAND_TOP = 470` 下方）。若让判定框跟着牌跑，指针停在牌的下沿时会先触发悬浮、牌升起离开指针、`hover` 失效、牌落回、再次触发——来回闪。

```css
.hand-slot {
  height: 7.4375rem; /* 119px = 牌高 208 的一半 104 + 15，正好是收起时露出的那条 */
}

.hand-lift {
  position: absolute;
  left: 0;
  bottom: 2.4375rem;
  transform-origin: 50% 100%;
  transform: translateY(calc(var(--sag, 0px) + 8rem)) rotate(var(--angle, 0deg));
  transition: transform 0.22s cubic-bezier(0.2, 0.8, 0.2, 1) 0.14s;
}
.hand-slot:hover .hand-lift,
.hand-slot.dragging .hand-lift {
  transform: translateY(var(--sag, 0px)) rotate(var(--angle, 0deg));
  transition-delay: 0s;
}
```

收起态的 0.14s 延迟是给鼠标穿过牌缝留的余量。

**整排永远不展开。** 拖拽 / 选牌时也只有被拖的那一张留在升起位（`.hand-slot.dragging`，鼠标离开手牌区不缩回去，否则像被牌甩开），其余照常收起。选牌模式的 `pick-ring` 光晕画在露出的半张上，够用。

**按下判定放在牌槽上**，不放在卡面上：牌的展开位是 473..681，而悬浮判定带是 601..720，牌升起后下面 39px 已经没有牌了，按下会落空；判定在牌槽上，整条露出的半张都能抓起来。`DRAG_THRESHOLD` 同时从 6 提到 10：点一下手抖几像素不该被当成拖拽，否则松手时既不打出也没反馈。

- [ ] **Step 3: 小幅弧状铺开**

```ts
const FAN_MAX_DEG = 6
const FAN_SAG_PX = 10
function fanOf(i: number, n: number) {
  if (n <= 1) return undefined
  const c = (i - (n - 1) / 2) / ((n - 1) / 2) // -1 最左 … 1 最右
  return { '--angle': `${(c * FAN_MAX_DEG).toFixed(2)}deg`, '--sag': `${(c * c * FAN_SAG_PX).toFixed(1)}px` }
}
```

中间最高、两侧各歪到 6° 并下沉 10px，以 `50% 100%` 为原点，读起来是一段浅弧。

- [ ] **Step 4: 入场动画改挂到卡面**

`[data-hand-slot]` 现在带弧形 / 收起位移，WAAPI 直接动画它会覆盖并回弹；改成 `[data-hand-slot] .card`，动画在牌槽坐标系里跑，结束后回到收起位移，不会跳。

- [ ] **Step 5: 检查**

Run: `pnpm typecheck && pnpm lint && pnpm build` — 全部通过。
