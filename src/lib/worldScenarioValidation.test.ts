import { describe, expect, it } from 'vitest'
import type { WorldScenarioGraphNode, WorldScenarioRuntime } from '../types/world'
import { scenarioGraph } from './worldScenarioGraphBuilder'
import { validateWorldScenario } from './worldScenarioValidation'

const validScenario = (): WorldScenarioRuntime => {
  const g = scenarioGraph()
  const opening = g.wait('opening', { talk: { eventType: 'interaction', actorId: 'hero', targetId: 'envoy' } }, { title: 'Opening', description: 'Talk' })
  const say = g.say('say', [{ id: 'line', speakerId: 'envoy', text: 'Listen.', durationSeconds: 2 }])
  const hostile = g.act('hostile', { type: 'set-faction', entityId: 'envoy', factionId: 'red' })
  const battle = g.wait('battle', { win: { eventType: 'defeated', targetId: 'envoy' } }, { title: 'Battle', description: 'Fight' })
  const reveal = g.act('reveal', { type: 'set-visibility', target: { kind: 'structure', id: 'outpost' }, visible: true })
  const end = g.outcome('end', 'completed')
  g.chain(g.start(), opening)
  g.chain(g.port(opening, 'talk'), say, hostile, battle)
  g.chain(g.port(battle, 'win'), reveal, end)
  return {
    id: 'scenario',
    assetId: 'asset',
    title: 'Scenario',
    description: 'Scenario',
    castEntityIds: ['hero', 'envoy'],
    processedEventIds: [],
    graph: g.build(),
  }
}

describe('world scenario validation', () => {
  it('accepts a connected scenario with valid references', () => {
    expect(validateWorldScenario(validScenario(), {
      entityIds: ['hero', 'envoy'],
      structureIds: ['outpost'],
    })).toEqual([])
  })

  it('reports missing references, unreachable nodes, and broken edges', () => {
    const scenario = validScenario()
    scenario.castEntityIds = ['hero', 'missing-cast']
    const say = scenario.graph.nodes.find((node) => node.id === 'say') as Extract<WorldScenarioGraphNode, { kind: 'dialogue' }>
    say.lines[0] = { ...say.lines[0], speakerId: 'missing-speaker', text: '' }
    scenario.graph.edges = scenario.graph.edges.map((edge) => edge.to === 'battle' ? { ...edge, to: 'missing-node' } : edge)
    const issues = validateWorldScenario(scenario, {
      entityIds: ['hero', 'envoy'],
      structureIds: ['outpost'],
    })

    expect(issues.some((issue) => issue.code === 'missing-entity' && issue.referenceId === 'missing-cast')).toBe(true)
    expect(issues.some((issue) => issue.code === 'missing-entity' && issue.referenceId === 'missing-speaker')).toBe(true)
    expect(issues.some((issue) => issue.code === 'invalid-dialogue')).toBe(true)
    expect(issues.some((issue) => issue.code === 'graph-missing-node' && issue.referenceId === 'missing-node')).toBe(true)
    expect(issues.some((issue) => issue.code === 'graph-unreachable-node' && issue.nodeId === 'battle')).toBe(true)
  })

  it('reports unsafe authoring details before play', () => {
    const scenario = validScenario()
    const say = scenario.graph.nodes.find((node) => node.id === 'say') as Extract<WorldScenarioGraphNode, { kind: 'dialogue' }>
    say.lines = [
      { id: 'same', speakerId: 'hero', text: 'One', durationSeconds: 1 },
      { id: 'same', speakerId: 'envoy', text: 'Two', durationSeconds: 1 },
    ]
    const hostile = scenario.graph.nodes.find((node) => node.id === 'hostile') as Extract<WorldScenarioGraphNode, { kind: 'action' }>
    hostile.action = { type: 'set-faction', entityId: 'envoy', factionId: 'red', delaySeconds: 121 }
    const issues = validateWorldScenario(scenario, { entityIds: ['hero', 'envoy'], structureIds: ['outpost'] })
    expect(issues.map((issue) => issue.code)).toEqual(expect.arrayContaining(['duplicate-dialogue-id', 'invalid-action-delay']))
    expect(validateWorldScenario({ ...scenario, graph: { nodes: [], edges: [] } }, { entityIds: [], structureIds: [] }))
      .toContainEqual(expect.objectContaining({ code: 'graph-start-count', severity: 'error' }))
  })
})
