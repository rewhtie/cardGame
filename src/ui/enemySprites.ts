/**
 * 敌人立绘：src/assets/enemies/<敌人 id>.webp；进入血量阶段后优先用 <id>-hatched / <id>-phase。
 * 没有立绘的敌人回退到 def.icon 表情。
 */
const files = import.meta.glob('@/assets/enemies/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>

const sprites = new Map<string, string>(
  Object.entries(files).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1, -5), url]),
)

/** 同一形象的不同体型共用立绘 */
const ALIAS: Record<string, string> = {
  'ghost-wisp': 'ghost',
  'medium-spike-slime': 'large-spike-slime',
  'medium-acid-slime': 'large-acid-slime',
  'small-slime': 'slime',
}

const PHASE_SUFFIX: Record<string, string> = { eggshell: 'hatched' }

/**
 * 原画是朝右（背对玩家）的立绘：渲染时水平镜像，让所有怪物都面向左侧的玩家。
 * 只看原画本身朝哪边——正视 / 左右对称的（石柱、封印等）不用加。
 */
const FLIPPED = new Set([
  'bull-head',
  'drainer',
  'eggshell-hatched',
  'elite-etch',
  'ghost',
  'glyph-wrong',
  'golem-guard',
  'golem-mender',
  'golem-striker',
  'slime-boss',
  'statue',
  'summoner',
])

export const FLIPPED_IDS: readonly string[] = [...FLIPPED]

/** 这只敌人实际用哪张立绘（含别名与阶段） */
function spriteKey(id: string, phaseChanged: boolean): string {
  const phased = PHASE_SUFFIX[id]
  if (phaseChanged && phased && sprites.has(`${id}-${phased}`)) return `${id}-${phased}`
  return sprites.has(id) ? id : (ALIAS[id] ?? id)
}

export function enemySprite(id: string, phaseChanged = false): string | undefined {
  return sprites.get(spriteKey(id, phaseChanged))
}

/** 立绘需不需要左右镜像（原画朝右） */
export function enemySpriteFlipped(id: string, phaseChanged = false): boolean {
  return FLIPPED.has(spriteKey(id, phaseChanged))
}

/** 体型较小的变体按比例缩小显示 */
export function enemySpriteScale(id: string): number {
  if (id === 'small-slime' || id === 'ghost-wisp') return 0.7
  if (id.startsWith('medium-')) return 0.85
  return 1
}
