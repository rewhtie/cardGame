import { catalog } from './catalog'

export const defaults = { speed: 1, scale: 1, hue: 0, flip: false }
export type Settings = typeof defaults
export interface Preset {
  id: string
  name: string
  settings: Settings
}
export interface Library {
  favorites: string[]
  presets: Preset[]
}
export const storageKey = 'cardFire:pixelfx:v1'

export function validSettings(s: Settings) {
  return (
    s &&
    typeof s.flip === 'boolean' &&
    Number.isFinite(s.speed) &&
    s.speed >= 0.25 &&
    s.speed <= 3 &&
    Number.isFinite(s.scale) &&
    s.scale >= 0.5 &&
    s.scale <= 2 &&
    Number.isFinite(s.hue) &&
    s.hue >= 0 &&
    s.hue <= 360
  )
}

export function readLibrary(raw: string | null): Library {
  const result: Library = { favorites: [], presets: [] }
  if (!raw) return result
  try {
    const saved = JSON.parse(raw)
    const ids = new Set(catalog.map((f) => f.id))
    if (Array.isArray(saved?.favorites))
      result.favorites = [...new Set<string>(saved.favorites)].filter((id) => ids.has(id))
    if (Array.isArray(saved?.presets))
      result.presets = saved.presets.filter(
        (p: Preset) =>
          ids.has(p?.id) &&
          typeof p.name === 'string' &&
          p.name.trim() &&
          validSettings(p.settings),
      )
  } catch {
    /* 旧数据损坏时不阻止打开图鉴 */
  }
  return result
}
