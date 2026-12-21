import { expect, it } from 'vitest'
import { issueWorldEntityCommand, parseStoredWorldState } from '../lib/worldEntity'
import { createScenarioGraphState, graphActiveDialogue, graphHasDialogueToken } from '../lib/worldScenarioGraph'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldScenarioDialogue, advanceWorldScenarios } from '../lib/worldScenarioRuntime'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import { getWorldStoryActions } from '../lib/worldStoryActions'
import { LONG_ROAD_ID } from './journeyWestLongRoad'
import { JOURNEY_WEST_ENTITY_IDS as E } from './worldScenarioJourneyWest'
import { createDefaultWorldScenario } from './worldScenarios'

it('walks to the sealed Banana Gate, earns the borrowed fan only after the handoff, and can still test it', () => {
  const asset = createDefaultWorldScenario('zh-CN', LONG_ROAD_ID)!
  let i = 0
  const { plan, world } = startWorldScenario(asset, prefix => `${prefix}-fan-${i++}`)!
  const dx = plan.bricks[0].pose.xStud - asset.plan.bricks[0].pose.xStud
  const dz = plan.bricks[0].pose.zStud - asset.plan.bricks[0].pose.zStud
  const [wukong, tang, ironFan, earthGod] = [E.wukong, E.tang, E.ironFan, E.earthGod].map(key =>
    world.entities.find(e => e.autonomy.decisionKey === key)!,
  )
  // Checkpoint before the second borrowing. The pearl is already earned;
  // the actual path to the gate and the wall of fire still needs to be walked.
  world.entities = [wukong, tang, ironFan, earthGod]
  wukong.transform = { ...wukong.transform, x: dx + 12, y: .4, z: dz + 9 }
  ironFan.transform = { ...ironFan.transform, x: dx + 12, y: .4, z: dz + 26 }
  for (const entity of world.entities) entity.autonomy.holdPositionWhenIdle = true
  const [main] = world.scenarios
  main.graphState = {
    ...createScenarioGraphState(main.graph, 0), nodeRunCounts: { 'xy-m8': 1 },
    tokens: [{ id: 'token-1', nodeId: 'xy-m9', status: 'waiting', activatedAtSeconds: 0 }],
  }
  world.scenarios = [main]
  world.narrative.cluesByEntityId[tang.id] = [{
    id: 'xy-clue-wind-pearl', holderId: tang.id, text: '定风丹', kind: 'fact', confidence: 1, tags: [], learnedAtSeconds: 0,
  }]
  const opts = { plan, enableAi: false }
  const engine = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false }
  let state = advanceWorldScenarios({ ...world, paused: false }, opts)
  const hero = () => state.entities.find(e => e.id === wukong.id)!
  const active = () => graphActiveDialogue(state, state.scenarios[0])
  const actions = () => getWorldStoryActions(state, plan.structures)
  const countFan = () => state.narrative.cluesByEntityId[tang.id]?.filter(c => c.id === 'xy-clue-false-fan').length ?? 0
  const gate = plan.structures![asset.plan.structures!.findIndex(s => s.id === 'struct-banana-gate')]
  const wall = plan.structures![asset.plan.structures!.findIndex(s => s.id === 'struct-fire-wall')]
  const sealed = (id: string) => !state.hiddenTargets.some(t => t.kind === 'structure' && t.id === id)
  const until = (label: string, ready: () => boolean) => {
    const deadline = state.elapsedSeconds + 35
    while (!ready() && state.elapsedSeconds < deadline) {
      if (graphHasDialogueToken(state.scenarios[0])) {
        state = advanceWorldScenarioDialogue(state, main.id, opts)
      }
      state = advanceWorldSimulationSteps(state, plan, 1, engine)
    }
    expect(ready(), `${label}: ${hero().navigation.status} ${JSON.stringify(hero().transform)}`).toBe(true)
  }
  const click = (label: string) => {
    const action = actions().find(a => a.label === label)
    expect(action, label).toBeDefined()
    const result = issueWorldEntityCommand(state, action!.actorId, action!.command,
      target => target.kind === 'waypoint' || plan.structures!.some(s => s.id === target.id), 'replace')
    expect(result.ok).toBe(true)
    state = result.world
  }

  expect(countFan()).toBe(0)
  expect(sealed(gate.id)).toBe(true)
  click('携定风丹再借')
  until('speaking at the closed gate', () => active()?.stageId === 'xy-m9-done')
  expect(hero().areaIds).toContain('xy-area-banana-gate-front')
  expect(hero().areaIds).not.toContain('xy-area-banana-inner')
  expect(active()?.generatedDialogue[0].text).toContain('从门缝递给你')
  expect(countFan()).toBe(0)
  expect(actions().some(a => a.label === '火焰墙前试扇')).toBe(false)
  state = parseStoredWorldState(JSON.parse(JSON.stringify(state)), state.planId)!
  expect(active()?.stageId).toBe('xy-m9-done')
  expect(countFan()).toBe(0)
  state = advanceWorldScenarioDialogue(state, main.id, opts)
  until('actually holding the fan', () => actions().some(a => a.label === '火焰墙前试扇'))
  expect(countFan()).toBe(1)
  expect(sealed(gate.id)).toBe(true)
  click('火焰墙前试扇')
  until('the fake fan fails', () => active()?.stageId === 'xy-m10-say')
  expect(countFan()).toBe(0)
  expect(hero().areaIds).toContain('xy-area-fire-front')
  expect(sealed(wall.id)).toBe(true)
  until('the original trail toward the Bull King opens', () =>
    state.narrative.cluesByEntityId[tang.id]?.some(c => c.id === 'xy-clue-seek-bull') ?? false)
}, 30_000)

it('ends Bajie’s pursuit and breach strike when Iron Fan returns to neutral after the first borrowing', () => {
  const { plan, world } = startWorldScenario(createDefaultWorldScenario('zh-CN', LONG_ROAD_ID)!)!
  const fan = world.entities.find(e => e.autonomy.decisionKey === E.ironFan)!
  const bajie = world.entities.find(e => e.autonomy.decisionKey === E.bajie)!
  const main = world.scenarios[0]
  main.graphState = {
    ...createScenarioGraphState(main.graph, 0),
    tokens: [{ id: 'token-1', nodeId: 'xy-m8-blow-2', status: 'running', activatedAtSeconds: 0 }],
  }
  fan.factionId = 'red'
  bajie.activeCommand = { type: 'attack', autonomous: true, target: { kind: 'entity', id: fan.id } }
  bajie.commandQueue = [bajie.activeCommand]
  bajie.combat.lastAttackerId = fan.id
  bajie.combat.attackTargetId = plan.bricks[0].id
  const point = { x: bajie.transform.x, y: bajie.transform.y, z: bajie.transform.z }
  bajie.physics = { vx: 0, vy: 0, vz: 0, combatJump: {
    startedAtSeconds: 0, from: point, landing: point, strike: { brickId: plan.bricks[0].id, point },
  } }
  const peace = main.graph.nodes.find(n => n.id === 'xy-m8-blow-2')
  if (peace?.kind !== 'action' || peace.action.type !== 'set-faction') throw Error('missing truce')
  expect(peace.action.ceasefire).toBe(true)
  const legacy = structuredClone(world)
  const oldNode = legacy.scenarios[0].graph.nodes.find(n => n.id === peace.id)
  if (oldNode?.kind !== 'action' || oldNode.action.type !== 'set-faction') throw Error('missing legacy action')
  delete oldNode.action.ceasefire
  const loaded = parseStoredWorldState(legacy, plan.id)!
  expect(loaded.scenarios[0].graph.nodes.find(n => n.id === peace.id)).toMatchObject({ action: { ceasefire: true } })
  const after = advanceWorldScenarios({ ...world, paused: false }, { plan, enableAi: false })
  const pig = after.entities.find(e => e.id === bajie.id)!
  expect(after.entities.find(e => e.id === fan.id)?.factionId).toBe('neutral')
  expect(pig.activeCommand).toBeUndefined()
  expect(pig.commandQueue).toEqual([])
  expect(pig.combat.attackTargetId).toBeUndefined()
  expect(pig.combat.lastAttackerId).toBeUndefined()
  expect(pig.physics?.combatJump?.strike).toBeUndefined()
  const settled = advanceWorldSimulationSteps(after, plan, 20, {
    enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false,
  })
  expect(settled.events.filter(e => e.actorId === bajie.id && e.type === 'brick-hit')).toEqual([])
})
