import { describe, expect, it } from 'vitest'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { createDefaultWorldScenarios } from '../data/worldScenarios'
import type {
  WorldEvent,
  WorldScenarioGraph,
  WorldScenarioGraphEdge,
  WorldScenarioGraphNode,
  WorldScenarioRuntime,
  WorldState,
} from '../types/world'
import type { WorldScenarioAsset } from '../types/worldScenario'
import { createEmptyWorldState, createWorldEntity, parseStoredWorldState } from './worldEntity'
import { addWorldScenario, startWorldScenario } from './worldScenarioImport'
import { advanceWorldScenarios } from './worldScenarioRuntime'

const knight = worldEntityDefinitionById.get('knight')!
const edge = (from: string, to: string, port = 'out'): WorldScenarioGraphEdge => ({ id: `${from}:${port}->${to}`, from: { nodeId: from, port }, to })
const talk = (id: string, actorId: string, targetId: string, timeSeconds: number): WorldEvent => ({ id, timeSeconds, type: 'interaction', actorId, targetId })
const roundTrip = (world: WorldState) => parseStoredWorldState(JSON.parse(JSON.stringify(world)), world.planId)!

/** Every node kind and most optional fields. */
const fullGraph = (): WorldScenarioGraph => ({
  nodes: [
    { id: 'start', kind: 'start', position: { x: 0, y: 0 } },
    {
      id: 'meet', kind: 'wait', title: 'Meet the envoy', position: { x: 200, y: 0 }, timeoutSeconds: 30, cooldownSeconds: 2,
      cases: [
        { id: 'talk', label: 'Talk', trigger: {
          eventType: 'interaction', actorId: 'hero', targetId: 'envoy',
          alternatives: [{ eventType: 'interaction', actorId: 'hero', targetId: 'eileen' }],
          conditions: { mode: 'all', conditions: [{ type: 'faction', entityId: 'envoy', factionId: 'blue' }] },
        } },
        { id: 'hurt', trigger: { eventType: 'health-threshold', targetId: 'envoy', threshold: 0.5 } },
      ],
    },
    { id: 'say', kind: 'dialogue', title: 'Bargain', lines: [
      { id: 'l1', speakerId: 'envoy', text: 'You came.', durationSeconds: 1 },
      { id: 'l2', speakerId: 'hero', text: 'Where is the caravan?', durationSeconds: 1 },
    ], ai: { mode: 'choice', instruction: 'Bargain', speakerIds: ['hero', 'envoy'], maxDialogueLines: 2 },
    choices: [{ id: 'deal', label: 'Deal', aiGuidance: 'polite' }, { id: 'fight', label: 'Fight', lines: [{ id: 'f', speakerId: 'envoy', text: 'Then die.', durationSeconds: 1 }] }],
    fallbackChoiceId: 'deal' },
    { id: 'hostile', kind: 'action', action: { type: 'set-faction', entityId: 'envoy', factionId: 'red', delaySeconds: 1.5 } },
    { id: 'clue', kind: 'action', action: { type: 'grant-clue', entityId: 'hero', clue: { id: 'caravan', text: 'The caravan went north.', kind: 'fact', confidence: 0.8, tags: ['caravan'] } } },
    { id: 'pause', kind: 'delay', seconds: 3 },
    { id: 'either', kind: 'join', mode: 'any', cancelOthers: true },
    { id: 'check', kind: 'check', cases: [
      { id: 'knows', label: 'Knows', conditions: { mode: 'all', conditions: [{ type: 'clue', entityId: 'hero', clueId: 'caravan' }] } },
      { id: 'empty', conditions: { mode: 'any', conditions: [] } },
    ] },
    { id: 'win', kind: 'outcome', outcomeId: 'informed', lock: true, haltCampaign: true },
    { id: 'note', kind: 'outcome', outcomeId: 'noted', lock: false, endStoryline: false },
    { id: 'lose', kind: 'outcome', outcomeId: 'timeout' },
  ],
  edges: [
    edge('start', 'meet'), edge('meet', 'say', 'talk'), edge('meet', 'lose', 'timeout'), edge('meet', 'lose', 'hurt'),
    edge('say', 'hostile', 'fight'), edge('say', 'clue', 'deal'), edge('say', 'clue'),
    edge('hostile', 'either'), edge('clue', 'pause'), edge('pause', 'either'),
    edge('either', 'note'), edge('note', 'check'), edge('check', 'win', 'knows'), edge('check', 'lose', 'else'),
  ],
})

const graphWorld = (graph: WorldScenarioGraph, overrides: Partial<WorldScenarioRuntime> = {}): WorldState => ({
  ...createEmptyWorldState('graph-storage'),
  entities: ['hero', 'envoy', 'eileen'].map((id, index) => createWorldEntity(knight, { id, factionId: 'blue', transform: { x: index * 6, z: 0 } })),
  scenarios: [{ id: 'confront', assetId: 'graph', title: 'Confront', description: 'Confront', processedEventIds: [], graph, castEntityIds: ['hero', 'envoy', 'eileen'], ...overrides }],
})

const step = (world: WorldState, timeSeconds: number, ...events: WorldEvent[]) => advanceWorldScenarios({ ...world, elapsedSeconds: timeSeconds, events: [...world.events, ...events] })

describe('node graph save files (G3)', () => {
  it('keeps every node, edge and runtime field through save and load, and resumes identically', () => {
    let world = step(graphWorld(fullGraph()), 0)
    world = step(world, 1, talk('t1', 'hero', 'envoy', 1))
    expect(world.scenarios[0].graphState?.tokens.map((token) => token.status)).toEqual(['dialogue'])

    const restored = roundTrip(world)
    expect(restored.scenarios[0].graph).toEqual(world.scenarios[0].graph)
    expect(restored.scenarios[0].graphState).toEqual(world.scenarios[0].graphState)

    // Both copies continue the same way, through the delay, the join and the outcome.
    let original = world
    let loaded = restored
    for (let time = 1.5; time <= 12; time += 0.5) {
      original = step(original, time)
      loaded = roundTrip(step(loaded, time))
      expect(loaded.scenarios[0].graphState).toEqual(original.scenarios[0].graphState)
      expect(loaded.scenarios[0].outcomeId).toEqual(original.scenarios[0].outcomeId)
    }
    expect(original.scenarios[0].outcomeId).toBe('informed')
    expect(original.scenarios[0].graphState?.ended).toBe(true)
  })

  it('keeps a graph storyline and infers its cast', () => {
    const world = graphWorld(fullGraph(), { castEntityIds: undefined })
    const restored = roundTrip(world)
    expect(restored.scenarios).toHaveLength(1)
    expect(restored.scenarios[0].castEntityIds?.slice().sort()).toEqual(['eileen', 'envoy', 'hero'])
  })

  it('drops broken parts of a saved graph instead of failing', () => {
    const world = graphWorld(fullGraph())
    const raw = JSON.parse(JSON.stringify(world))
    const graph = raw.scenarios[0].graph
    graph.nodes.push(
      { id: 'meet', kind: 'delay', seconds: 1 },                            // duplicate id
      { id: 'weird', kind: 'teleporter' },                                  // unknown kind
      { id: 'bad-action', kind: 'action', action: { type: 'summon-dragon', delaySeconds: 4 } },
      { id: 'no-outcome', kind: 'outcome' },                                // missing outcome id
      { id: 'slow', kind: 'delay', seconds: 99_999 },
    )
    graph.edges.push(
      { id: 'to-nowhere', from: { nodeId: 'start', port: 'out' }, to: 'ghost' },
      { id: 'bad-port', from: { nodeId: 'start', port: 'sideways' }, to: 'meet' },
      { id: 'start:out->meet', from: { nodeId: 'start', port: 'out' }, to: 'say' }, // duplicate edge id
      { from: { nodeId: 'start', port: 'out' }, to: 'meet' },               // no id
    )
    raw.scenarios[0].graphState = {
      tokens: [
        { id: 'token-7', nodeId: 'meet', status: 'waiting', activatedAtSeconds: 0 },
        { id: 'token-8', nodeId: 'ghost', status: 'waiting', activatedAtSeconds: 0 },
        { id: 'token-9', nodeId: 'say', status: 'dancing', activatedAtSeconds: 0 },
        { id: 'token-7', nodeId: 'say', status: 'waiting', activatedAtSeconds: 0 },
      ],
      nodeRunCounts: { meet: 2, ghost: 5, say: -1 },
      nodeLastFiredAt: { meet: 1 },
      joinArrivals: { either: ['hostile', 3] },
      consumedEventIds: ['e1', 4],
      nextTokenSeq: 2,
    }
    const restored = parseStoredWorldState(raw, world.planId)!
    const parsed = restored.scenarios[0]
    expect(parsed.graph!.nodes.map((node) => node.id)).toEqual([...fullGraph().nodes.map((node) => node.id), 'bad-action', 'slow'])
    expect(parsed.graph!.nodes.find((node) => node.id === 'bad-action')).toEqual({ id: 'bad-action', kind: 'delay', seconds: 4 })
    expect(parsed.graph!.nodes.find((node) => node.id === 'slow')).toMatchObject({ seconds: 3_600 })
    expect(parsed.graph!.edges).toEqual(fullGraph().edges)
    expect(parsed.graphState).toEqual({
      tokens: [{ id: 'token-7', nodeId: 'meet', status: 'waiting', activatedAtSeconds: 0 }],
      nodeRunCounts: { meet: 2 },
      nodeLastFiredAt: { meet: 1 },
      joinArrivals: { either: ['hostile'] },
      consumedEventIds: ['e1'],
      nextTokenSeq: 7,
    })
  })

  it('drops a storyline that has no usable graph', () => {
    const raw = JSON.parse(JSON.stringify(graphWorld(fullGraph())))
    raw.scenarios[0].graph = { nodes: [{ id: 'x', kind: 'nonsense' }], edges: [] }
    expect(parseStoredWorldState(raw, raw.planId)!.scenarios).toEqual([])
  })
})

describe('node graph import (G3)', () => {
  const ids = () => {
    let index = 0
    return (prefix: string) => `${prefix}-imp-${index++}`
  }
  const base = createDefaultWorldScenarios('zh-CN')[0]
  const [hero, guide, other] = base.world.entities.map((entity) => entity.id)
  const graphSource: WorldScenarioRuntime = {
    id: 'source-graph', assetId: base.id, title: 'Graph', description: 'Graph', processedEventIds: [], campaignId: 'raven',
    castEntityIds: [hero, guide],
    graph: {
      nodes: [
        { id: 'start', kind: 'start' },
        { id: 'meet', kind: 'wait', cases: [
          { id: 'talk', trigger: { eventType: 'interaction', actorId: hero, targetId: guide, alternatives: [
            { eventType: 'interaction', actorId: hero, targetId: other },
            { eventType: 'interaction', actorId: hero, targetId: 'ghost' },
          ] } },
          { id: 'haunt', trigger: { eventType: 'interaction', actorId: 'ghost', targetId: guide } },
        ] },
        { id: 'again', kind: 'check', cases: [{ id: 'yes', conditions: { mode: 'all', conditions: [
          { type: 'stage-status', scenarioId: 'source-graph', stageId: 'meet', minRuns: 1 },
          { type: 'faction', entityId: guide, factionId: 'blue' },
        ] } }] },
        { id: 'say', kind: 'dialogue', lines: [
          { id: 'g', speakerId: guide, text: 'Follow me.', durationSeconds: 1 },
          { id: 'x', speakerId: 'ghost', text: 'Boo.', durationSeconds: 1 },
        ], ai: { mode: 'dialogue', instruction: 'Guide', speakerIds: [hero, guide, 'ghost'] } },
        { id: 'turn', kind: 'action', action: { type: 'set-faction', entityId: guide, factionId: 'red' } },
        { id: 'curse', kind: 'action', action: { type: 'set-faction', entityId: 'ghost', factionId: 'red', delaySeconds: 2 } },
        { id: 'done', kind: 'outcome', outcomeId: 'guided' },
      ],
      edges: [
        edge('start', 'meet'), edge('meet', 'again', 'talk'), edge('meet', 'done', 'haunt'),
        edge('again', 'say', 'yes'), edge('again', 'say', 'else'),
        edge('say', 'turn'), edge('turn', 'curse'), edge('curse', 'done'),
      ],
    },
    graphState: { tokens: [{ id: 'token-1', nodeId: 'meet', status: 'waiting', activatedAtSeconds: 3 }], nodeRunCounts: {}, nodeLastFiredAt: {}, joinArrivals: {}, consumedEventIds: ['old'], nextTokenSeq: 1 },
  }
  const asset: WorldScenarioAsset = { ...base, additionalScenarios: [...(base.additionalScenarios ?? []), graphSource] }

  it('remaps references inside nodes, keeps node ids and clears the run state', () => {
    const loaded = startWorldScenario(asset, ids())!
    const byOriginal = Object.fromEntries(base.world.entities.map((entity, index) => [entity.id, loaded.importedEntityIds[index]]))
    const imported = loaded.world.scenarios.find((scenario) => scenario.title === 'Graph')!
    expect(imported.id).not.toBe('source-graph')
    expect(imported.graphState).toBeUndefined()
    expect(imported.campaignId).toMatch(/^raven~/)
    const nodes = Object.fromEntries(imported.graph!.nodes.map((node) => [node.id, node]))
    expect(Object.keys(nodes)).toEqual(graphSource.graph!.nodes.map((node) => node.id))
    expect(nodes.meet).toEqual({ id: 'meet', kind: 'wait', cases: [{ id: 'talk', trigger: {
      eventType: 'interaction', actorId: byOriginal[hero], targetId: byOriginal[guide], conditions: undefined,
      alternatives: [{ eventType: 'interaction', actorId: byOriginal[hero], targetId: byOriginal[other], conditions: undefined }],
    } }] })
    expect(nodes.again).toMatchObject({ cases: [{ id: 'yes', conditions: { conditions: [
      { type: 'stage-status', scenarioId: imported.id, stageId: 'meet' },
      { type: 'faction', entityId: byOriginal[guide] },
    ] } }] })
    expect(nodes.say).toMatchObject({ lines: [{ id: 'g', speakerId: byOriginal[guide] }], ai: { speakerIds: [byOriginal[hero], byOriginal[guide]] } })
    expect(nodes.turn).toMatchObject({ kind: 'action', action: { entityId: byOriginal[guide] } })
    expect(nodes.curse).toEqual({ id: 'curse', kind: 'delay', seconds: 2 })
    // The removed "haunt" case takes its connection with it.
    expect(imported.graph!.edges.map((item) => item.id)).toEqual(graphSource.graph!.edges.filter((item) => item.from.port !== 'haunt').map((item) => item.id))
  })

  it('runs two imported copies independently', () => {
    const idFactory = ids()
    const first = startWorldScenario(asset, idFactory)!
    const second = addWorldScenario(first.plan, first.world, asset, idFactory)!
    const copies = second.world.scenarios.filter((scenario) => scenario.title === 'Graph')
    expect(copies).toHaveLength(2)
    expect(copies[0].campaignId).not.toBe(copies[1].campaignId)
    const secondIds = second.importedEntityIds
    const secondCopy = copies[1]
    const meet = secondCopy.graph!.nodes.find((node) => node.id === 'meet') as Extract<WorldScenarioGraphNode, { kind: 'wait' }>
    expect(meet.cases[0].trigger.actorId).toBe(secondIds[0])

    let world = advanceWorldScenarios({ ...second.world, elapsedSeconds: 0 })
    world = advanceWorldScenarios({ ...world, elapsedSeconds: 1, events: [...world.events, talk('second-talk', secondIds[0], secondIds[1], 1)] })
    const [a, b] = world.scenarios.filter((scenario) => scenario.title === 'Graph')
    expect(a.graphState?.tokens.map((token) => token.nodeId)).toEqual(['meet'])
    expect(b.graphState?.tokens.map((token) => token.nodeId)).toEqual(['say'])
  })
})
