import { describe, expect, it } from 'vitest'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import type { WorldEvent, WorldScenarioRuntime, WorldState } from '../types/world'
import { createEmptyWorldState, createWorldEntity, parseStoredWorldState } from './worldEntity'
import {
  defeated,
  downed,
  enters,
  healthRatio,
  passedAtLeast,
  scenarioGraph,
  setFaction,
  show,
  story,
  talkTo,
} from './worldScenarioGraphBuilder'
import { advanceWorldScenarios } from './worldScenarioRuntime'
import { validateWorldScenario } from './worldScenarioValidation'

const knight = worldEntityDefinitionById.get('knight')!
const storyline = (id: string, graph: WorldScenarioRuntime['graph'], extra: Partial<WorldScenarioRuntime> = {}): WorldScenarioRuntime => ({
  id, assetId: 'builder', title: id, description: id, enabled: true, processedEventIds: [], graph, ...extra,
})
const world = (scenarios: WorldScenarioRuntime[], ids: string[]): WorldState => ({
  ...createEmptyWorldState('builder'),
  entities: ids.map((id, index) => createWorldEntity(knight, { id, name: id, factionId: 'blue', transform: { x: index * 6, z: 0 } })),
  scenarios,
})
const step = (state: WorldState, timeSeconds: number, ...events: WorldEvent[]) => advanceWorldScenarios({ ...state, elapsedSeconds: timeSeconds, events: [...state.events, ...events] })

/** journey_to_the_west_flaming_mountain_design_zh.md 5.3 `xy-side-guard`, written with the builder. */
const guardianLine = () => {
  const g = scenarioGraph()
  const fall = g.wait('xy-g1', { fall: downed('xy-tang') }, { title: '暗中护持', cooldownSeconds: 20 })
  g.chain(g.start(), fall)
  const spent = g.check('xy-g1-spent', { halt: { label: '取经中断', value: [passedAtLeast('xy-side-guard', 'xy-g1', 4)] } })
  g.chain(g.port(fall, 'fall'), spent)
  g.chain(
    g.port(spent, 'halt'),
    g.act('xy-g1-halt-story', story('取经中断', '唐僧再也走不动了。')),
    g.outcome('xy-g1-halted', 'xy-ending-halted', { haltCampaign: true }),
  )
  const protect = g.chain(
    g.port(spent, 'else'),
    g.act('xy-g1-protect-story', story('护法', '六丁六甲、护教伽蓝在暗中护持。')),
    g.delay('xy-g1-wait', 8.5),
    g.act('xy-g1-heal', healthRatio('xy-tang', 0.7)),
  )
  g.link(protect, fall)
  return g.build()
}

describe('scenario graph builder (G5)', () => {
  it('writes the Journey to the West guardian loop and plays it', () => {
    const graph = guardianLine()
    const guard = storyline('xy-side-guard', graph, { campaignId: 'xy-journey-west' })
    const mainGraph = scenarioGraph()
    mainGraph.chain(mainGraph.start(), mainGraph.wait('xy-m1', { talk: talkTo('xy-wukong', 'xy-tang') }))
    const main = storyline('xy-main-journey', mainGraph.build(), { campaignId: 'xy-journey-west' })
    expect(validateWorldScenario(guard, { entityIds: ['xy-tang'], structureIds: [] })).toEqual([])
    expect(graph.nodes.every((node) => node.position)).toBe(true)

    let state = parseStoredWorldState(JSON.parse(JSON.stringify(world([guard, main], ['xy-tang', 'xy-wukong']))), 'builder')!
    state = step(state, 0)
    const fall = (time: number) => ({ id: `fall-${time}`, timeSeconds: time, type: 'downed' as const, actorId: 'xy-tang', targetId: 'xy-tang' })
    for (const time of [1, 40, 80]) {
      state = step(state, time, fall(time))
      state = step(state, time + 9)
      state = step(state, time + 9.5)
    }
    expect(state.scenarios[0].graphState?.nodeRunCounts['xy-g1-heal']).toBe(3)
    expect(state.narrative.stories.filter((story) => story.title === '护法')).toHaveLength(3)
    state = step(state, 95, fall(95))
    expect(state.scenarios[0].graphState?.nodeRunCounts['xy-g1']).toBe(3)
    state = step(state, 120, fall(120))
    expect(state.scenarios[0].outcomeId).toBe('xy-ending-halted')
    expect(state.scenarios[1].haltedAtSeconds).toBe(120)
  })

  it('names ports after case keys, ids dialogue lines and chains action lists', () => {
    const g = scenarioGraph()
    const meet = g.wait('meet', { talk: { label: '交谈', value: talkTo('roland', 'envoy') }, raid: enters('roland', 'courtyard') }, { timeoutSeconds: 30 })
    g.chain(g.start(), meet)
    const say = g.say('say', [['envoy', '你来了。'], ['roland', '商队在哪？', 1.5]])
    const steps = g.acts('turn', [setFaction('envoy', 'red'), show({ kind: 'structure', id: 'outpost' }, 1)])
    const end = g.chain(g.port(meet, 'talk'), say, steps, g.outcome('end', 'fought'))
    g.link(g.port(meet, 'raid'), 'end')
    g.link(g.port(meet, 'timeout'), 'end')
    expect(end).toBe('end')
    const graph = g.build()
    const node = (id: string) => graph.nodes.find((item) => item.id === id)!
    expect(node('meet')).toMatchObject({ cases: [{ id: 'talk', label: '交谈' }, { id: 'raid', trigger: { eventType: 'area-enter', targetId: 'courtyard' } }], timeoutSeconds: 30 })
    expect(node('say')).toMatchObject({ lines: [{ id: 'say-l1', speakerId: 'envoy', durationSeconds: 2 }, { id: 'say-l2', durationSeconds: 1.5 }] })
    expect(steps).toEqual(['turn-1', 'turn-2'])
    expect(graph.edges.map((edge) => `${edge.from.nodeId}:${edge.from.port}>${edge.to}`)).toEqual([
      'start:out>meet', 'turn-1:out>turn-2', 'meet:talk>say', 'say:out>turn-1', 'turn-2:out>end', 'meet:raid>end', 'meet:timeout>end',
    ])
    expect(validateWorldScenario(storyline('x', graph, { areas: [{ id: 'courtyard', name: '庭院', shape: { kind: 'circle', x: 0, z: 0, radius: 3 } }] }), { entityIds: ['roland', 'envoy'], structureIds: ['outpost'] })).toEqual([])
  })

  it('refuses broken graphs at build time', () => {
    const duplicate = scenarioGraph()
    duplicate.start()
    expect(() => duplicate.start()).toThrow(/duplicate node id "start"/)

    const badPort = scenarioGraph()
    badPort.link(badPort.port(badPort.wait('w', { a: defeated('x') }), 'b'), badPort.delay('d', 1))
    expect(() => badPort.build()).toThrow(/no port "b"/)

    const toStart = scenarioGraph()
    toStart.link(toStart.delay('d', 1), toStart.start())
    expect(() => toStart.build()).toThrow(/start node/)

    const missing = scenarioGraph()
    missing.link(missing.start(), 'ghost')
    expect(() => missing.build()).toThrow(/missing node "ghost"/)
  })
})
