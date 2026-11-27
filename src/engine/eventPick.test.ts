import { describe, expect, it } from 'vitest'
import { cards } from '@/data/cards'
import { slime } from '@/data/enemies'
import { events } from '@/data/events'
import { createRun, dispatchRun, type RunState } from './run'

const atEvent = (id: string, deck: string[]): RunState => {
  const run = createRun({ seed: 'EV', cards, deck, enemy: slime, events })
  return {
    ...run,
    screen: 'event',
    event: { id, result: [], pending: [], pick: null, optionIndex: null },
  }
}

describe('事件删除两张牌', () => {
  const deck = ['strike', 'defend', 'bash', 'strike']
  const choose = () => dispatchRun(atEvent('echoMirror', deck), { type: 'chooseEventOption', index: 1 }).state

  it('一次选两张，而不是分两次各选一张', () => {
    const s = choose()
    expect(s.screen).toBe('eventPick')
    expect(s.event?.pickCount).toBe(2)
    const r = dispatchRun(s, { type: 'eventPickCard', deckIndexes: [0, 2] })
    expect(r.state.screen).toBe('event')
    expect(r.state.content.deck).toEqual(['defend', 'strike'])
    expect(r.events.filter((e) => e.type === 'cardRemoved')).toHaveLength(2)
  })

  it('张数不对或重复选同一张都无效', () => {
    const s = choose()
    expect(dispatchRun(s, { type: 'eventPickCard', deckIndexes: [0] }).state).toBe(s)
    expect(dispatchRun(s, { type: 'eventPickCard', deckIndexes: [1, 1] }).state).toBe(s)
  })
})
