/**
 * 职业立绘：src/assets/characters/<职业 id>.webp。
 * 没有立绘的职业回退到占位符（由 CharacterView 画）。
 */
const files = import.meta.glob('@/assets/characters/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>

const sprites = new Map<string, string>(
  Object.entries(files).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1, -5), url]),
)

export function characterSprite(id: string): string | undefined {
  return sprites.get(id)
}
