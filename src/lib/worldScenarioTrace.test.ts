import { describe, expect, it } from 'vitest'
import type { WorldScenarioGraph, WorldScenarioGraphEdge, WorldScenarioGraphNode, WorldScenarioRuntime } from '../types/world'
import { createEmptyWorldState } from './worldEntity'
import { createScenarioGraphState } from './worldScenarioGraph'
import { advanceWorldScenarios } from './worldScenarioRuntime'
import { scenarioTrace } from './worldScenarioTrace'

const edge = (id: string, to: string, port = 'out'): WorldScenarioGraphEdge => ({
  id: [id, port, to].join('-'), from: { nodeId: id, port }, to,
})
const delay = (id: string, seconds = 3): WorldScenarioGraphNode => ({ kind: 'delay', id, seconds })
const story = (): WorldScenarioRuntime => ({
  id: 'trace', assetId: 'graph', title: 'test', description: '', processedEventIds: [],
  graph: {
    nodes: [
      { id: 'start', kind: 'start' },
      { id: 'decision', kind: 'wait', cases: [{ id: 'talk', trigger: { eventType: 'interaction' } }], timeoutSeconds: 1 },
      delay('chosen'), delay('other'), delay('tail'), delay('shared'), delay('island'),
    ],
    edges: [
      edge('start', 'decision'), edge('decision', 'chosen', 'timeout'), edge('decision', 'other', 'talk'),
      edge('other', 'tail'), edge('tail', 'shared'), edge('chosen', 'shared'),
    ],
  },
})
const run = (scenario: WorldScenarioRuntime) => {
  const world = advanceWorldScenarios({ ...createEmptyWorldState('trace'), scenarios: [scenario] })
  return advanceWorldScenarios({ ...world, elapsedSeconds: 2 }).scenarios[0]
}

describe('play mode storyline trace', () => {
  it('reads real timer transitions, then a JSON restore, without mutating the run', () => {
    const scenario = run(story())
    const saved = JSON.stringify(scenario)
    const trace = scenarioTrace(scenario)
    expect(trace.currentIds).toEqual(['chosen'])
    expect(Object.fromEntries(trace.byId)).toEqual({
      start: 'completed', decision: 'completed', chosen: 'active', other: 'skipped',
      tail: 'skipped', shared: 'pending', island: 'unreachable',
    })
    expect(scenarioTrace(JSON.parse(saved))).toEqual(trace)
    expect(JSON.stringify(scenario)).toBe(saved)
  })

  it('keeps alternatives open when a loop can revisit the same decision', () => {
    const scenario = story()
    scenario.graph.edges.push(edge('shared', 'decision'))
    const trace = scenarioTrace(run(scenario))
    expect(trace.byId.get('other')).toBe('pending')
    expect(trace.byId.get('tail')).toBe('pending')
  })

  it('honors a second start and a partially satisfied ALL gate', () => {
    const scenario = story()
    const graph: WorldScenarioGraph = scenario.graph
    graph.nodes.push({ id: 'start2', kind: 'start' }, { id: 'join', kind: 'join', mode: 'all' }, delay('after'))
    graph.edges.push(edge('start2', 'other'), edge('start2', 'join'), edge('chosen', 'join'), edge('join', 'after'))
    const current = run(scenario)
    expect(current.graphState?.joinArrivals.join).toEqual(['start2'])
    expect(scenarioTrace(current).byId.get('other')).toBe('active')
    expect(scenarioTrace(current).byId.get('after')).toBe('pending')
    graph.edges.push(edge('island', 'join'))
    expect(scenarioTrace({ ...current, graph }).byId.get('after')).toBe('unreachable')
  })

  it('distinguishes an impossible ALL rendezvous with a recorded arrival from a skipped branch', () => {
    const scenario = story()
    scenario.graph.nodes.push({ id: 'join', kind: 'join', mode: 'all' }, delay('after'))
    scenario.graph.edges.push(edge('decision', 'join', 'timeout'), edge('other', 'join'), edge('join', 'after'))
    const current = run(scenario)
    expect(current.graphState?.joinArrivals.join).toEqual(['decision'])
    const trace = scenarioTrace(current)
    expect(trace.byId.get('other')).toBe('skipped')
    expect(trace.byId.get('join')).toBe('unreachable')
    expect(trace.byId.get('after')).toBe('unreachable')
  })

  it('prioritizes speech, dedupes parallel tokens and ignores historical counts on active loops', () => {
    const { graph } = story()
    const state = createScenarioGraphState(graph, 0)
    const token = state.tokens[0]
    state.tokens = [
      { ...token, nodeId: 'decision', status: 'waiting' },
      { ...token, nodeId: 'chosen', status: 'queued' },
      { ...token, nodeId: 'chosen', status: 'dialogue' },
    ]
    state.nodeRunCounts.decision = 2
    const trace = scenarioTrace({ graph, graphState: state })
    expect(trace.currentIds).toEqual(['chosen', 'decision'])
    expect(trace.byId.get('decision')).toBe('waiting')
    expect(trace.byId.get('chosen')).toBe('active')
    expect(trace.byId.get('other')).toBe('pending')
  })

  it('does not invent progress on missing state or treat a disabled lane as terminated', () => {
    expect(new Set(scenarioTrace(story()).byId.values())).toEqual(new Set(['pending']))
    const scenario = run(story())
    const paused = scenarioTrace({ ...scenario, enabled: false })
    expect(paused.byId.get('chosen')).toBe('waiting')
    expect(paused.byId.get('shared')).toBe('pending')
    const halted = scenarioTrace({ ...scenario, haltedAtSeconds: 0 })
    expect(halted.currentIds).toEqual([])
    expect(halted.byId.get('shared')).toBe('unreachable')
    expect(halted.byId.get('decision')).toBe('completed')
  })
})
