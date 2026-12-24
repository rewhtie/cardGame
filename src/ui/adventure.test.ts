import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createRun } from '@/engine/run'
import { characters } from '@/data/characters'
import { cards } from '@/data/cards'
import { enemyCatalog } from '@/data/enemies'
import CharacterSelectView from './CharacterSelectView.vue'
import RestView from './RestView.vue'
import RewardView from './RewardView.vue'
import EventView from './EventView.vue'

const run = createRun({ seed: 'pixel', cards, deck: ['strike'], enemy: enemyCatalog[0]!.def })

describe('冒险界面', () => {
  beforeEach(() => vi.stubGlobal('localStorage', { getItem: () => null }))
  afterEach(() => {
    vi.unstubAllGlobals()
  })
  it('职业选择逐一展示真实立绘和起始牌数', async () => {
    const html = await renderToString(h(CharacterSelectView))
    for (const c of characters) {
      expect(html).toContain(`${c.id}.webp`)
      expect(html).toContain(`初始 ${c.deck.length} 张牌`)
    }
  })
  it('营地能看到当前血量和满血时不可休息的原因', async () => {
    const html = await renderToString(
      h(RestView, { hp: 80, maxHp: 80, healAmount: 24, canForge: false }),
    )
    expect(html).toContain('80 / 80')
    expect(html).toContain('生命已满')
    expect(html).toContain('没有可升级的牌')
  })
  it('事件选择显示引擎返回的禁用理由', async () => {
    const html = await renderToString(
      h(EventView, {
        run,
        def: {
          id: 'test',
          title: '桥',
          icon: '🌉',
          text: '过桥',
          options: [{ label: '付费', cost: { gold: 3 }, outcomes: [] }],
        },
      }),
    )
    expect(html).toContain('金币不足')
    expect(html).toContain('disabled')
  })
  it('奖励显示实际可选卡数及待领取数量', async () => {
    const html = await renderToString(
      h(RewardView, {
        run: {
          ...run,
          rewards: [
            { type: 'cards', choices: ['strike', 'defend'] },
            { type: 'gold', amount: 21 },
          ],
        },
      }),
    )
    expect(html).toContain('从 2 张中选 1 张')
    expect(html).toContain('待领取 2')
    expect(html).toContain('21 金币')
  })
  it('只读地图也会标注当前位置和房间类型', async () => {
    const { default: MapView } = await import('./MapView.vue')
    const node = run.map.floors[0]![0]!
    const html = await renderToString(
      h(MapView, { run: { ...run, current: node.id, visited: [node.id] }, readonly: true }),
    )
    expect(html).toContain('当前位置')
    expect(html).not.toContain('上帝模式')
  })
  it('商店标明货架用途、余额和删除价格', async () => {
    const { default: ShopView } = await import('./ShopView.vue')
    const html = await renderToString(
      h(ShopView, {
        run: {
          ...run,
          gold: 123,
          shop: { cards: [], relics: [], potions: [], removeCost: 77, removed: false },
        },
      }),
    )
    expect(html).toContain('持有 123 金币')
    expect(html).toContain('遗物')
    expect(html).toContain('药水')
    expect(html).toContain('77')
  })
  it('减少动态效果时直接展示可领取的遗物名称和金币', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn() }))
    const { default: TreasureView } = await import('./TreasureView.vue')
    const { relics } = await import('@/data/items')
    const html = await renderToString(
      h(TreasureView, {
        run: {
          ...run,
          rewards: [
            { type: 'relic', id: 'legendVest' },
            { type: 'gold', amount: 60 },
          ],
        },
      }),
    )
    expect(html.match(/<button[^>]*拿走[^>]*>.*?<\/button>/s)?.[0]).toContain(
      `>${relics.legendVest!.name}<`,
    )
    expect(html).toContain('60 金币')
  })
})
