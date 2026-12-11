import { describe, expect, it } from 'vitest'
import type { WorldScenarioRuntime } from '../types/world'
import { duplicateWorldScenarioFlow, resetWorldScenarioFlow } from './worldScenarioAuthoring'
import { createWorldScenarioGraphFlow } from './worldScenarioGraphAuthoring'

const makeScenario = (): WorldScenarioRuntime => ({
  id: 'story',
  assetId: 'asset',
  title: 'Story',
  description: 'Story',
  processedEventIds: [],
  graph: {
    nodes: [
      { id: 'start', kind: 'start' },
      { id: 'opening', kind: 'wait', title: 'Opening', description: 'Opening', cases: [{ id: 'c1', trigger: { eventType: 'interaction' } }] },
      { id: 'battle', kind: 'wait', title: 'Battle', description: 'Battle', cases: [{ id: 'c1', trigger: { eventType: 'defeated' } }] },
    ],
    edges: [
      { id: 'e1', from: { nodeId: 'start', port: 'out' }, to: 'opening' },
      { id: 'e2', from: { nodeId: 'opening', port: 'c1' }, to: 'battle' },
    ],
  },
})

describe('world scenario authoring', () => {
  it('creates and duplicates independent parallel flows without consuming old events', () => {
    const created = createWorldScenarioGraphFlow([makeScenario()], ['hero'], ['old-event'], 'zh-CN')
    expect(created).toMatchObject({
      id: 'story-graph',
      enabled: false,
      castEntityIds: ['hero'],
      processedEventIds: ['old-event'],
    })
    expect(created.graph.nodes.map((node) => node.kind)).toEqual(['start', 'wait'])

    const duplicated = duplicateWorldScenarioFlow(makeScenario(), [makeScenario()], ['existing'], 'zh-CN')
    expect(duplicated.id).toBe('story-copy')
    expect(duplicated.enabled).toBe(false)
    expect(duplicated.title).toBe('Story（副本）')
    expect(duplicated.processedEventIds).toEqual(['existing'])
    expect(duplicated.graph.nodes.map((node) => node.id)).toEqual(['start', 'opening', 'battle'])
  })

  it('restarts a flow from its start node without replaying historical events', () => {
    const scenario = makeScenario()
    scenario.graphState = {
      tokens: [{ id: 'token-1', nodeId: 'battle', status: 'waiting', activatedAtSeconds: 8 }],
      nodeRunCounts: { opening: 1 },
      nodeLastFiredAt: { opening: 8 },
      joinArrivals: {},
      consumedEventIds: ['old'],
      nextTokenSeq: 1,
    }
    scenario.processedEventIds = ['old']
    scenario.outcomeId = 'old-ending'
    const reset = resetWorldScenarioFlow(scenario, ['old', 'latest'])
    expect(reset.graphState).toBeUndefined()
    expect(reset.processedEventIds).toEqual(['old', 'latest'])
    expect(reset.outcomeId).toBeUndefined()
  })
})
