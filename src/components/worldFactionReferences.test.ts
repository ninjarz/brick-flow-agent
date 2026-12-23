import { describe, expect, it } from 'vitest'
import { referencesFaction } from './worldFactionReferences'
import { cycleWorldEntityFaction } from '../lib/worldEntityClipboard'

describe('faction editing safety', () => {
  it('blocks deletion for nested trigger conditions and either side in a diplomacy action', () => {
    const scenarios = [{ graph: { nodes: [
      { kind: 'wait', cases: [{ trigger: { readyWhen: { conditions: [{ type: 'faction', factionId: 'waystation' }] } } }] },
      { kind: 'action', action: { type: 'set-faction-relation', a: 'court', b: 'pilgrims', relation: 'allied' } },
    ] } }]
    for (const id of ['waystation', 'court', 'pilgrims']) expect(referencesFaction(scenarios, id)).toBe(true)
    expect(referencesFaction(scenarios, 'unused')).toBe(false)
    expect(referencesFaction([{ text: 'court' }], 'court')).toBe(false)
  })
  it('cycles through custom placement factions as well as red, blue and neutral', () => {
    const order = ['blue', 'red', 'neutral', 'pilgrims']
    expect(cycleWorldEntityFaction('neutral', order)).toBe('pilgrims')
    expect(cycleWorldEntityFaction('pilgrims', order)).toBe('blue')
  })
})
