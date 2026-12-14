import { describe, expect, it } from 'vitest'
import { ODYSSEY_ENTITY_IDS as E } from '../data/worldScenarioOdyssey'
import { createDefaultWorldScenario } from '../data/worldScenarios'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import type { WorldScenarioAction, WorldScenarioGraph, WorldScenarioRuntime } from '../types/world'
import { createEmptyWorldState, createWorldEntity, issueWorldEntityCommand, parseStoredWorldState } from './worldEntity'
import { computeScenarioSwimlanes } from './worldScenarioCanvasLayout'
import { healthRatio, scenarioGraph, setFaction, show } from './worldScenarioGraphBuilder'
import { startWorldScenario } from './worldScenarioImport'
import { advanceWorldScenarios } from './worldScenarioRuntime'
import { validateWorldScenario } from './worldScenarioValidation'
import { advanceWorldSimulationSteps } from './worldSimulationRuntime'
import { getWorldStoryActions } from './worldStoryActions'

const party = (entityId: string, leaderId = 'leader'): WorldScenarioAction => ({
  type: 'join-party', entityId, leaderId, partyName: 'Pilgrims', status: 'active',
})
const from = (graph: WorldScenarioGraph, id: string, port = 'out') =>
  graph.edges.filter(edge => edge.from.nodeId === id && edge.from.port === port).map(edge => edge.to)
const knight = worldEntityDefinitionById.get('knight')!
const actors = ['leader', 'tang', 'bajie', 'sha', 'horse']
const story = (graph: WorldScenarioGraph): WorldScenarioRuntime => ({
  enabled: true, id: 'group', assetId: 'fixture', title: 'group', description: 'group', graph, processedEventIds: [],
})
const fixture = (graph: WorldScenarioGraph) => ({
  ...createEmptyWorldState('fixture'),
  entities: actors.map((id, i) => createWorldEntity(knight, {
    id, name: id, factionId: 'blue', transform: { x: 4 * i, z: 0 },
  })),
  scenarios: [story(graph)],
})
const opening = (parallelActions: boolean, setupLength = 0) => {
  const g = scenarioGraph({ parallelActions })
  g.chain(g.start(),
    ...Array.from({ length: setupLength }, (_, i) => g.act(`prep-${i}`, setFaction('leader', 'blue'))),
    g.acts('enlist', actors.slice(1).map(id => party(id))),
    g.wait('next', { talk: { eventType: 'interaction', actorId: 'leader' } }),
  )
  // Wait has one required output only in test fixtures that continue.
  g.link(g.port('next', 'talk'), g.outcome('end', 'done'))
  return g.build()
}

describe('safe parallel story actions', () => {
  it('lays four stable action IDs in a single column and waits for every join once', () => {
    const graph = opening(true)
    const peers = actors.slice(1).map((_, i) => `enlist-${i + 1}`)
    expect(from(graph, 'start')).toEqual(peers)
    expect(graph.nodes.find(n => n.id === 'enlist-1-parallel-all')).toMatchObject({ kind: 'join', mode: 'all' })
    expect(new Set(peers.map(id => graph.nodes.find(n => n.id === id)!.position!.x)).size).toBe(1)
    expect(new Set(peers.map(id => graph.nodes.find(n => n.id === id)!.position!.y)).size).toBe(4)
    expect(peers.map(id => from(graph, id))).toEqual(peers.map(() => ['enlist-1-parallel-all']))
    expect(from(graph, 'enlist-1-parallel-all')).toEqual(['next'])
    expect(validateWorldScenario(story(graph), { entityIds: actors, structureIds: [] })).toEqual([])
    const result = advanceWorldScenarios(fixture(graph))
    const legacy = advanceWorldScenarios(fixture(opening(false)))
    expect(result.parties).toEqual(legacy.parties)
    expect(result.parties[0].members.map(m => m.entityId)).toEqual(actors)
    expect(result.scenarios[0].graphState?.tokens.map(t => t.nodeId)).toEqual(['next'])
    expect(result.scenarios[0].graphState?.nodeRunCounts['enlist-1-parallel-all']).toBe(1)
  })

  it('keeps partially activated forks recoverable across the engine step budget and reload', () => {
    // At 64 transitions the join is only partly applied; restore its saved
    // pending tokens and arrivals before advancing again. No actions replay.
    let world = advanceWorldScenarios(fixture(opening(true, 58)))
    expect(world.scenarios[0].graphState?.tokens.some(t => t.nodeId === 'enlist-1-parallel-all')).toBe(true)
    expect(world.scenarios[0].graphState?.nodeRunCounts['enlist-1-parallel-all']).toBeUndefined()
    expect(world.scenarios[0].graphState?.joinArrivals['enlist-1-parallel-all']).toEqual(['enlist-1'])
    world = parseStoredWorldState(JSON.parse(JSON.stringify(world)), 'fixture')!
    expect(world).toBeDefined()
    world = advanceWorldScenarios({ ...world, elapsedSeconds: 1 })
    expect(world.parties[0].members.map(m => m.entityId)).toEqual(actors)
    const counts = world.scenarios[0].graphState?.nodeRunCounts
    expect(actors.slice(1).map((_, i) => counts?.[`enlist-${i + 1}`])).toEqual([1, 1, 1, 1])
    expect(counts?.['enlist-1-parallel-all']).toBe(1)
    expect(world.scenarios[0].graphState?.tokens.map(t => t.nodeId)).toEqual(['next'])
  })

  it('does not parallelize delayed writes, shared targets, leader changes or an authored fork', () => {
    const g = scenarioGraph()
    const other = g.delay('other', 2)
    g.chain(g.start(), g.acts('unsafe', [
      party('tang'),
      { ...party('bajie'), delaySeconds: 1 },
      party('leader'),
      party('tang', 'sha'),
      party('bajie', 'horse'),
      show({ kind: 'entity', id: 'bajie' }),
      { type: 'issue-command', entityId: 'bajie', command: { type: 'stop' } },
      healthRatio('leader', .5),
      setFaction('tang', 'red'), setFaction('tang', 'red'),
    ]))
    g.chain(other, g.acts('own-fork', [setFaction('tang', 'red'), setFaction('bajie', 'red')]))
    g.link(other, g.delay('another', 1))
    const graph = g.build()
    expect(graph.nodes.some(node => node.kind === 'join')).toBe(false)
    expect(from(graph, 'unsafe-6')).toEqual(['unsafe-7'])
    expect(from(graph, 'own-fork-1')).toEqual(['own-fork-2'])
  })

  it('opens the actual Journey West lineup under one all-complete join', () => {
    const asset = createDefaultWorldScenario('zh-CN', 'scenario-journey-west-flaming-mountain')!
    const graph = asset.scenario!.graph!
    expect(from(graph, 'xy-m1-say')).toEqual(['xy-m1-act-1', 'xy-m1-act-2', 'xy-m1-act-3', 'xy-m1-act-4'])
    expect(from(graph, 'xy-m1-act-1-parallel-all')).toEqual(['xy-m1-act-5'])
    expect(from(graph, 'xy-m1-act-5')).toEqual(['xy-m2'])
  })

  it('shows the eight Troy crew in one column and musters them once in formation on the real departure command', () => {
    const asset = createDefaultWorldScenario('zh-CN', 'scenario-odyssey-nostos')!
    let seq = 0
    const { world, plan } = startWorldScenario(asset, prefix => prefix + ++seq)!
    const [main] = world.scenarios
    const { graph } = main
    const actor = (key: string) => world.entities.find(e => e.autonomy.decisionKey === key)!.id
    const leader = actor(E.odysseus)
    const crew = [E.eurylochus, E.polites, E.perimedes, E.elpenor, E.sailor1, E.sailor2, E.sailor3, E.sailor4].map(actor)
    const peers = crew.map((_, i) => `od-m1-embark-${i + 1}`)
    const barrier = 'od-m1-embark-1-parallel-all'
    const { globalPositions: pos } = computeScenarioSwimlanes(world.scenarios).laneById.get(main.id)!
    expect(from(graph, 'od-m1', 'depart')).toEqual(peers)
    peers.forEach((id, i) => {
      expect(graph.nodes.find(n => n.id === id)).toMatchObject({
        kind: 'action', action: { type: 'join-party', entityId: crew[i], leaderId: leader },
      })
      expect(pos[id].x).toBe(pos[peers[0]].x)
      if (i) expect(pos[id].y).toBeGreaterThan(pos[peers[i - 1]].y)
      expect(from(graph, id)).toEqual([barrier])
    })
    expect(graph.nodes.find(n => n.id === barrier)).toMatchObject({ kind: 'join', mode: 'all' })
    expect(pos[barrier].x).toBeGreaterThan(pos[peers[0]].x)
    expect(from(graph, barrier)).toEqual(['od-m1-embark-9'])

    const options = { enableAi: false, plan }
    const ready = advanceWorldScenarios({ ...world, paused: false }, options)
    const depart = getWorldStoryActions(ready, plan.structures).find(a => a.nodeId === 'od-m1')!
    const issued = issueWorldEntityCommand(ready, depart.actorId, depart.command, undefined, 'replace')
    expect(issued.ok).toBe(true)
    const result = advanceWorldSimulationSteps(advanceWorldScenarios(issued.world, options), plan, 10, {
      enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false,
    })
    const members = result.parties.find(p => p.leaderId === leader)!.members
    expect(members.map(m => m.entityId)).toEqual([leader, ...crew])
    expect(new Set(members.map(m => m.joinedAtSeconds)).size).toBe(1)
    const progress = result.scenarios[0].graphState!
    for (const id of [...peers, barrier, 'od-m1-embark-9']) expect(progress.nodeRunCounts[id], id).toBe(1)
    expect(progress.tokens.map(t => t.nodeId)).toEqual(['od-m1-depart-say'])
  })
})
