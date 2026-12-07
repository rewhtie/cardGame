// 提取所有唯一图标（卡牌/遗物/药水/职业），按 Emoji.vue 的解析规则算出目标文件名
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = process.cwd()

// ---- 卡牌 ----
const CARD_DIRS = ['colorless', 'doctor', 'warrior', 'swordSaint', 'ancientTree', 'exclusive']
const CARD_FILES = []
for (const d of CARD_DIRS) {
  for (const f of readdirSync(join(ROOT, 'src/data/cards', d))) if (f.endsWith('.ts')) CARD_FILES.push(join(ROOT, 'src/data/cards', d, f))
}
CARD_FILES.push(join(ROOT, 'src/data/cards/curses.ts'))

const cards = []
const cardRe = /Card\.\w+\('([^']+)',\s*'([^']+)'\)([\s\S]*?)(?=Card\.\w+\('|$)/g
for (const f of CARD_FILES) {
  const src = readFileSync(f, 'utf8')
  for (const m of src.matchAll(cardRe)) {
    const [, id, name, body] = m
    const iconM = body.match(/\.icon\('([^']+)'\)/)
    cards.push({ id, name, icon: iconM ? iconM[1] : null })
  }
}

// ---- 遗物 / 药水 ----
function parseItems(section) {
  const src = readFileSync(join(ROOT, 'src/data/items.ts'), 'utf8')
  const seg = src.slice(src.indexOf(`export const ${section}`), src.indexOf('export const', src.indexOf(`export const ${section}`) + 1))
  const out = []
  for (const m of seg.matchAll(/\b(\w+):\s*\{([^}]*)\}/g)) {
    const [, key, body] = m
    const id = body.match(/id:\s*'([^']+)'/)
    const name = body.match(/name:\s*'([^']+)'/)
    const icon = body.match(/icon:\s*'([^']+)'/)
    if (id && name) out.push({ id: id[1], name: name[1], icon: icon ? icon[1] : null })
  }
  return out
}
const relics = parseItems('relics')
const potions = parseItems('potions')

// ---- 职业 ----
const classIcons = ['⚔️', '🐦', '🗡️', '🌳'].map((icon, i) => ({ id: ['warrior', 'plagueDoctor', 'swordSaint', 'ancientTree'][i], name: ['战士', '鸦嘴医生', '剑圣', '参天古树'][i], icon }))

// ---- 目标文件名（与 Emoji.vue key() 一致）----
function emojiKey(s) {
  let cps = [...s].map((c) => c.codePointAt(0))
  if (!cps.includes(0x200d)) cps = cps.filter((c) => c !== 0xfe0f)
  return cps.map((c) => c.toString(16)).join('-')
}
const NAMED_RE = /^[a-z0-9-]+$/i

const all = [...cards.map((c) => ({ kind: 'card', ...c })), ...relics.map((r) => ({ kind: 'relic', ...r })), ...potions.map((p) => ({ kind: 'potion', ...p })), ...classIcons.map((c) => ({ kind: 'class', ...c }))]

const icons = new Map() // key -> {key, type, value, name, usedBy}
for (const it of all) {
  if (!it.icon) continue
  const key = NAMED_RE.test(it.icon) ? it.icon : emojiKey(it.icon)
  if (!icons.has(key)) icons.set(key, { key, type: NAMED_RE.test(it.icon) ? 'named' : 'emoji', value: it.icon, name: it.name, usedBy: [] })
  icons.get(key).usedBy.push(`${it.kind}:${it.id}`)
}

const list = [...icons.values()].sort((a, b) => a.key.localeCompare(b.key))
console.log('卡牌:', cards.length, '| 遗物:', relics.length, '| 药水:', potions.length, '| 职业:', classIcons.length)
console.log('唯一图标总数:', list.length)
console.log('  emoji 类:', list.filter((i) => i.type === 'emoji').length)
console.log('  named 类:', list.filter((i) => i.type === 'named').length)
writeFileSync('tools/_icons.json', JSON.stringify(list, null, 2))
console.log('已写 tools/_icons.json')
