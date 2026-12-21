import names from './names.json'

// 上游有少数显示名和文件名不同，两种写法都应搜得到。
const aliases: Record<string, string> = {
  'small-explosion': 'Explosion',
  'crit-hit': 'Critical hit',
  cannonball: 'Cannon shot',
  flare: 'Signal flare',
  'muzzle-pistol': 'Pistol shot',
  'muzzle-shotgun': 'Shotgun blast',
  'muzzle-smg': 'SMG burst',
  'heal-aoe': 'Healing ring',
}

export const categories = Object.entries(names).map(([key, { title, names }]) => ({
  key,
  title,
  count: Object.keys(names).length,
}))

export const catalog = Object.entries(names).flatMap(([category, group]) =>
  Object.entries(group.names).map(([slug, name]) => ({
    category,
    title: group.title,
    id: `${category}/${slug}`,
    name,
    english: aliases[slug]?.toLowerCase() ?? slug.replaceAll('-', ' '),
  })),
)
export type Entry = (typeof catalog)[number]

export function matches(fx: Entry, query: string) {
  const text = `${fx.title} ${fx.name} ${fx.id} ${fx.english}`
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word))
}
