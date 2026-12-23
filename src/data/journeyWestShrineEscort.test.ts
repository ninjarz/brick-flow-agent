import { expect, it } from 'vitest'
import { issueWorldEntityCommand, joinWorldParty, parseStoredWorldState } from '../lib/worldEntity'
import { createScenarioGraphState } from '../lib/worldScenarioGraph'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldScenarios } from '../lib/worldScenarioRuntime'
import { getWorldStoryActions } from '../lib/worldStoryActions'
import { isWorldEntityGroundPointBlockedByBricks } from '../lib/worldSimulation'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import { LONG_ROAD_ID } from './journeyWestLongRoad'
import { longRoadCoreX } from './journeyWestTravelLayout'
import { JOURNEY_WEST_ENTITY_IDS as E } from './worldScenarioJourneyWest'
import { createDefaultWorldScenario } from './worldScenarios'

it('keeps Master physically at the Earth-God Shrine during the fan errand and releases him for the reunion', () => {
  const asset = createDefaultWorldScenario('zh-CN', LONG_ROAD_ID)!
  let seq = 0
  const { world, plan } = startWorldScenario(asset, p => p + (++seq))!
  const dx = plan.bricks[0].pose.xStud - asset.plan.bricks[0].pose.xStud
  const dz = plan.bricks[0].pose.zStud - asset.plan.bricks[0].pose.zStud
  const monk = world.entities.find(e => e.autonomy.decisionKey === E.tang)!
  const monkey = world.entities.find(e => e.autonomy.decisionKey === E.wukong)!
  const place = (x: number, z: number) => ({ x: dx + longRoadCoreX(x), z: dz + z, y: .4, rotationRadians: 0 })
  monk.transform = place(8, 0)
  monkey.transform = place(12, 0)
  world.entities = [monk, monkey]
  const [main] = world.scenarios
  const bull = world.scenarios.find(s => s.graph.nodes.some(n => n.id === 'xy-s5-4'))!
  const at = (s: typeof main, nodeId: string, waiting = false) => ({
    ...s, graphState: {
      ...createScenarioGraphState(s.graph, 0), tokens: [{ id: 'token-1', nodeId, status: waiting ? 'waiting' as const : 'running' as const, activatedAtSeconds: 0 }],
    }
  })
  world.scenarios = [at(main, 'xy-m7-check')]
  world.paused = false
  let s = advanceWorldScenarios(joinWorldParty(world, monk.id, monkey.id), { plan, enableAi: false })
  expect(s.scenarios[0].graphState!.tokens.some(t => t.nodeId === 'xy-m8')).toBe(true)
  const dest = place(16, 0)
  const order = issueWorldEntityCommand(s, monkey.id, { type: 'move', target: { kind: 'waypoint', id: `point:${dest.x},${dest.y},${dest.z}` } }, () => true)
  if (!order.ok) throw Error('move rejected')
  s = order.world
  const engine = { enableAi: false, directorSimulationStarted: false, directorPlaybackActive: false }
  for (let tick = 0; tick < 45; tick++) {
    s = advanceWorldSimulationSteps(s, plan, 1, engine)
    if (tick === 20) s = parseStoredWorldState(JSON.parse(JSON.stringify(s)), plan.id)!
  }
  expect(s.entities.find(e => e.id === monkey.id)!.transform.x).toBeGreaterThan(monkey.transform.x + 1)
  expect(s.entities.find(e => e.id === monk.id)!.transform).toEqual(monk.transform)
  expect(s.parties[0].members.find(m => m.entityId === monk.id)?.status).toBe('reserve')
  // Resume at the ambush's real entry port (no shortcuts in the shipped graph).
  const before = s.entities.find(e => e.id === monk.id)!.transform
  const s54 = bull.graph.nodes.find(n => n.id === 'xy-s5-4')!
  const edge = bull.graph.edges.find(e => e.from.nodeId === s54.id && e.from.port === 'ambush')!
  s = advanceWorldScenarios({ ...s, scenarios: [at(bull, edge.to)] }, { plan, enableAi: false })
  expect(s.entities.find(e => e.id === monk.id)!.transform).toEqual(before)
  expect(s.parties[0].members.find(m => m.entityId === monk.id)?.status).toBe('active')
}, 30000)

it.each([[20, -10], [20, -6]])('resumes the post-fan save at Moyun (%i, %i) by walking, without resetting or teleporting', (x, z) => {
  const asset = createDefaultWorldScenario('zh-CN', LONG_ROAD_ID)!
  let seq = 0
  const { world, plan } = startWorldScenario(asset, p => p + (++seq))!
  const [main] = world.scenarios
  const bull = world.scenarios.find(s => s.graph.nodes.some(n => n.id === 'xy-s5-4'))!
  const monk = world.entities.find(e => e.autonomy.decisionKey === E.tang)!
  const monkey = world.entities.find(e => e.autonomy.decisionKey === E.wukong)!
  const dx = plan.bricks[0].pose.xStud - asset.plan.bricks[0].pose.xStud
  const dz = plan.bricks[0].pose.zStud - asset.plan.bricks[0].pose.zStud
  const place = (x: number, z: number) => ({ x: dx + longRoadCoreX(x), z: dz + z, y: .4, rotationRadians: 0 })
  // Restore exactly the old stock graph shape before serializing.
  for (const [s, id, wait] of [[main, 'xy-m7-wait-at-shrine', 'xy-m12'], [bull, 'xy-s5-4-rejoin-master', 'xy-s5-4']] as const) {
    const next = s.graph.edges.find(edge => edge.from.nodeId === id)!.to
    s.graph.edges.find(edge => edge.to === id)!.to = s === main ? 'xy-m8' : next
    s.graph.edges = s.graph.edges.filter(edge => edge.from.nodeId !== id && !edge.from.nodeId.startsWith('xy-m7-escort-master') && !edge.to.startsWith('xy-m7-escort-master'))
    s.graph.nodes = s.graph.nodes.filter(n => n.id !== id && !n.id.startsWith('xy-m7-escort-master'))
    s.graphState = {
      ...createScenarioGraphState(s.graph, 0), nodeRunCounts: wait === 'xy-m12' ? { 'xy-m11': 1 } : {},
      tokens: [{ id: 'preserve-token', nodeId: wait, status: 'waiting', activatedAtSeconds: 0 }],
    }
  }
  const wait = bull.graph.nodes.find(n => n.id === 'xy-s5-4')!
  if (wait.kind !== 'wait') throw Error('missing wait')
  delete wait.cases[0].trigger.readyWhen
  delete wait.cases[0].trigger.cancelWhen
  for (const t of wait.cases[0].trigger.alternatives!) t.conditions!.conditions = t.conditions!.conditions.filter(c => c.type !== 'in-area')
  monk.transform = place(x, z)
  expect(isWorldEntityGroundPointBlockedByBricks(monk, monk.transform, plan.bricks)).toBe(false)
  monkey.transform = place(20, -14)
  expect(isWorldEntityGroundPointBlockedByBricks(monkey, monkey.transform, plan.bricks)).toBe(false)
  monkey.controller = 'player'
  monk.activeCommand = { type: 'follow', target: { kind: 'entity', id: monkey.id }, autonomous: true }
  world.narrative.cluesByEntityId[monk.id] = [{
    id: 'xy-clue-true-fan', holderId: monk.id, text: '真扇',
    kind: 'fact', confidence: 1, tags: [], learnedAtSeconds: 0
  }]
  const save = joinWorldParty({ ...world, elapsedSeconds: 100, paused: false, scenarios: [main, bull] }, monk.id, monkey.id)
  const reload = (s: typeof world) => parseStoredWorldState(JSON.parse(JSON.stringify(s)), plan.id)!
  const custom = reload({ ...save, scenarioSource: 'file' })
  expect(custom.entities.find(e => e.id === monk.id)!.commandQueue).toHaveLength(0)
  const orderedElsewhere = issueWorldEntityCommand(save, monk.id, { type: 'follow', target: { kind: 'entity', id: monkey.id } }, () => true, 'replace')
  if (!orderedElsewhere.ok) throw Error('manual order rejected')
  expect(reload(orderedElsewhere.world).entities.find(e => e.id === monk.id)?.commandQueue[0]?.type).toBe('follow')
  let s = reload(save)
  // A fast player can enter ahead of the walking monk. This focused
  // graph-level check feeds area observations; the real move/arrival
  // path below is exercised separately against the complete scene.
  if (z === -6) {
    const area = 'xy-area-earth-god-temple'
    const observe = (w: typeof s, heroInside: boolean, masterInside: boolean, enter: boolean) => {
      const now = w.elapsedSeconds + .1
      return advanceWorldScenarios({ ...w, elapsedSeconds: now,
        entities: w.entities.map(e => e.id === monkey.id || e.id === monk.id
          ? { ...e, areaIds: (e.id === monkey.id ? heroInside : masterInside) ? [area] : [] } : e),
        events: enter ? [...w.events, { id: 'early-return-' + now, timeSeconds: now, type: 'area-enter' as const,
          actorId: monkey.id, targetId: area }] : w.events,
      }, { plan, enableAi: false })
    }
    const early = observe(s, true, false, true)
    expect(early.scenarios[1].graphState!.tokens[0].queuedCaseId).toBe('ambush')
    const left = observe(early, false, false, false)
    expect(left.scenarios[1].graphState!.tokens[0].queuedCaseId).toBeUndefined()
    const masterAlone = observe(left, false, true, false)
    expect(masterAlone.scenarios[1].graphState!.nodeRunCounts['xy-s5-4-rejoin-master']).toBeUndefined()
  }
  const actor = () => s.entities.find(e => e.id === monk.id)!
  expect(actor().transform).toEqual(monk.transform)
  expect(actor().commandQueue[0]?.type).toBe('move')
  expect(actor().commandQueue.at(-1)?.type).toBe('guard')
  expect(s.elapsedSeconds).toBe(100)
  expect(s.scenarios.flatMap(x => x.graphState!.tokens)).toEqual(save.scenarios.flatMap(x => x.graphState!.tokens))
  expect(s.narrative.cluesByEntityId[monk.id]).toEqual(save.narrative.cluesByEntityId[monk.id])
  let last = actor().transform
  for (let n = 0; n < 150; n++) {
    s = advanceWorldSimulationSteps(s, plan, 1, { enableAi: false, directorSimulationStarted: false, directorPlaybackActive: false })
    const t = actor().transform
    expect(Math.hypot(t.x - last.x, t.z - last.z)).toBeLessThan(1.05)
    last = t
    if (n === 10) s = reload(s)
  }
  expect(actor().areaIds).toContain('xy-area-earth-god-temple')
  // Arrival is capped at 15s above. Allow time to clear the entrance and
  // finish the last steps to the actual post inside the shrine.
  for (let i = 0; i < 70 && actor().behaviorState !== 'guarding'; i++) {
    s = advanceWorldSimulationSteps(s, plan, 1, { enableAi: false, directorSimulationStarted: false, directorPlaybackActive: false })
  }
  expect(actor().behaviorState).toBe('guarding')
  const settled = actor().transform
  s = advanceWorldSimulationSteps(s, plan, 15, { enableAi: false, directorSimulationStarted: false, directorPlaybackActive: false })
  expect(actor().transform).toEqual(settled)
  const action = getWorldStoryActions(s, plan.structures).find(a => a.label === '携扇回土地庙会合')
  expect(action?.actorId).toBe(monkey.id)
  const ordered = issueWorldEntityCommand(s, monkey.id, action!.command, () => true, 'replace')
  if (!ordered.ok) throw Error('reunion command rejected')
  s = ordered.world
  for (let n = 0; n < 180 && !s.scenarios[1].graphState!.nodeRunCounts['xy-s5-4-rejoin-master']; n++) {
    s = advanceWorldSimulationSteps(s, plan, 1, { enableAi: false, directorSimulationStarted: false, directorPlaybackActive: false })
  }
  expect(s.scenarios[1].graphState!.nodeRunCounts['xy-s5-4-rejoin-master']).toBe(1)
  expect(s.scenarios[1].graph.nodes.filter(n => n.id === 'xy-s5-4-rejoin-master')).toHaveLength(1)
}, 30000)
