import { expect, it } from 'vitest'
import { issueWorldEntityCommand, parseStoredWorldState } from '../lib/worldEntity'
import { createScenarioGraphState, graphActiveDialogue, graphHasDialogueToken } from '../lib/worldScenarioGraph'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldScenarioDialogue, advanceWorldScenarios } from '../lib/worldScenarioRuntime'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import { createSceneRouteValidator } from '../lib/sceneArchitectureRoutes'
import { getWorldStoryActions } from '../lib/worldStoryActions'
import { createArthurScenario } from './worldScenarioArthur'

it('walks into the actual sealed castle, fights Morgan, and hears her surrender before she escapes', () => {
  const asset = createArthurScenario()
  let id = 0
  const { plan, world } = startWorldScenario(asset, prefix => `${prefix}-ar-${id++}`)!
  const opts = { enableAi: false, plan }
  const engine = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false }
  const saved = world.scenarios.find(s => s.graph.nodes.some(node => node.id === 'ar-s5-3'))!
  const dx = plan.bricks[0].pose.xStud - asset.plan.bricks[0].pose.xStud
  const dz = plan.bricks[0].pose.zStud - asset.plan.bricks[0].pose.zStud
  const local = (x: number, z: number) => ({ x: x + dx, z: z + dz })
  const arthur = world.entities.find(e => e.autonomy.decisionKey === 'ar-arthur')!
  const morgan = world.entities.find(e => e.autonomy.decisionKey === 'ar-morgan')!
  // A save just after the theft: the spell has moved Morgan into her locked
  // castle and Arthur holds the sword, but neither gate nor fight is resolved.
  // From here on, this test never writes actor positions, health or events.
  arthur.definitionId = 'crowned-knight'
  arthur.maxHealth = arthur.health = 220
  arthur.transform = { ...arthur.transform, ...local(24, -20) }
  morgan.transform = { ...morgan.transform, ...local(38, -26) }
  morgan.autonomy.holdPositionWhenIdle = true
  world.narrative.cluesByEntityId[arthur.id] = [
    { id: 'ar-clue-excalibur', holderId: arthur.id, text: '王者之剑', kind: 'fact', confidence: 1, tags: [], learnedAtSeconds: 0 },
  ]
  saved.graphState = createScenarioGraphState(saved.graph, 0)
  saved.graphState.tokens[0] = { ...saved.graphState.tokens[0], nodeId: 'ar-s5-3', status: 'running' }
  let state = advanceWorldScenarios(parseStoredWorldState(JSON.parse(JSON.stringify({
    ...world, paused: false, scenarios: world.scenarios.map(s => s === saved ? s : { ...s, enabled: false }),
  })), world.planId)!, opts)
  const actor = (id: string) => state.entities.find(e => e.id === id)!
  const button = (label: string) => getWorldStoryActions(state, plan.structures).find(a => a.label === label)
  const chapter = () => state.scenarios.find(s => s.id === saved.id)!
  const clue = (id: string) => state.narrative.cluesByEntityId[arthur.id]?.some(c => c.id === id)

  const until = (label: string, ready: () => boolean, seconds = 40) => {
    const end = state.elapsedSeconds + seconds
    while (!ready() && state.elapsedSeconds < end) {
      const speaking = state.scenarios.find(graphHasDialogueToken)
      if (speaking) state = advanceWorldScenarioDialogue(state, speaking.id, opts)
      state = advanceWorldSimulationSteps({ ...state, paused: false }, plan, 1, engine)
    }
    expect(ready(), `${label} @ ${state.elapsedSeconds.toFixed(1)}s ${JSON.stringify(
      [arthur.id, morgan.id].map(id => [actor(id).transform, actor(id).health, actor(id).navigation.status, actor(id).areaIds]),
    )}`).toBe(true)
  }
  const click = (label: string) => {
    until(label, () => Boolean(button(label)))
    const { actorId, command } = button(label)!
    const issued = issueWorldEntityCommand(state, actorId, command,
      target => target.kind === 'waypoint' || state.entities.some(e => e.id === target.id), 'replace')
    expect(issued.ok, label).toBe(true)
    state = advanceWorldScenarios(issued.world, opts)
  }
  const visibleBricks = () => {
    const ids = new Set(state.hiddenTargets.filter(target => target.kind === 'structure').map(target => target.id))
    const bricks = new Set(plan.structures?.filter(structure => ids.has(structure.id)).flatMap(structure => structure.brickIds))
    return plan.bricks.filter(brick => !bricks.has(brick.id))
  }
  const route = [24, 36].map(x => ({ id: `castle-${x}`, ...local(x, -26) }))
  expect(createSceneRouteValidator(visibleBricks())(route).failure?.reason).toBe('blocked')
  click('斩破荆棘结界')
  until('the thorn barrier is gone', () => Boolean(button('闯入摩根大厅')))
  expect(createSceneRouteValidator(visibleBricks())(route).failure).toBeUndefined()
  click('闯入摩根大厅')
  click('重创摩根迫其逃遁')
  until('Morgan begins her surrender', () => graphActiveDialogue(state, chapter())?.stageId === 'ar-s5-5-fled-say')
  const atHall = local(38, -26)
  const atLake = local(-28, 18)
  expect(Math.hypot(actor(morgan.id).transform.x - atHall.x, actor(morgan.id).transform.z - atHall.z)).toBeLessThan(8)
  expect(actor(arthur.id).areaIds).toContain('ar-area-morgan-hall')
  expect(clue('ar-clue-mordred-plot')).not.toBe(true)
  expect(clue('ar-clue-scabbard')).not.toBe(true)
  const beforeReload = { ...actor(morgan.id).transform }
  state = parseStoredWorldState(JSON.parse(JSON.stringify(state)), state.planId)!
  expect(graphActiveDialogue(state, chapter())?.stageId).toBe('ar-s5-5-fled-say')
  expect(actor(morgan.id).transform).toEqual(beforeReload)
  expect(clue('ar-clue-scabbard')).not.toBe(true)
  expect(actor(morgan.id).factionId).toBe('neutral')
  expect(actor(morgan.id).health / actor(morgan.id).maxHealth).toBeLessThanOrEqual(0.3)
  until('Morgan’s retreat resolves', () => chapter().outcomeId === 'ar-morgan-fled')
  expect(clue('ar-clue-scabbard')).toBe(true)
  expect(clue('ar-clue-mordred-plot')).toBe(true)
  expect(Math.hypot(actor(morgan.id).transform.x - atLake.x, actor(morgan.id).transform.z - atLake.z)).toBeLessThan(1)
}, 30_000)
