import { expect, it } from 'vitest'
import { validateBuildPlanBasics } from '../lib/planUtils'
import { createSceneRouteValidator } from '../lib/sceneArchitectureRoutes'
import { createThirdPersonCollider, stepThirdPersonPhysics, THIRD_PERSON_WALK_SPEED } from '../lib/thirdPersonPhysics'
import { createHarryPotterScenario, HP_ENTITY_IDS } from './worldScenarioHarryPotter'
import { issueWorldEntityCommand } from '../lib/worldEntity'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldScenarioDialogue, advanceWorldScenarios } from '../lib/worldScenarioRuntime'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import { getWorldStoryActions } from '../lib/worldStoryActions'
import type { WorldEntityCommand, WorldState } from '../types/world'

it('offers six clear southern studs without moving house flags, stands or story waypoints', () => {
  const { plan, world } = createHarryPotterScenario('zh-CN')
  expect(validateBuildPlanBasics(plan)).toEqual([])
  const pitch = plan.structures!.find(s => s.id === 'struct-quidditch-pitch')!
  const groupIds = new Set(pitch.brickIds)
  const bricks = plan.bricks.filter(b => groupIds.has(b.id))
  const sample = (id: string) => bricks.find(p => p.id === 'hp-quid-' + id)
  expect(bricks).toHaveLength(164)
  expect(sample('31')).toMatchObject({ brickId: 'brick-2x2', pose: { xStud: -3, zStud: 32 } })
  expect(sample('36')).toMatchObject({ brickId: 'brick-2x2', pose: { xStud: 5, zStud: 32 } })
  expect(bricks.some(p => p.id.startsWith('hp-quid-stand-'))).toBe(true)
  expect(world.entities.find(e => e.id === 'hp-malfoy')?.transform).toMatchObject({ x: 2, z: 24 })
  const test = createSceneRouteValidator(plan.bricks)
  const mouth = [{ id: 'pitch', x: 2, y: .4, z: 29 }, { id: 'exit', x: 2, y: 0, z: 36 }]
  expect(test(mouth, { width: 6, height: 5.5 }).failure).toBeUndefined()
  expect(test([...mouth].reverse(), { width: 6, height: 5.5 }).failure).toBeUndefined()
  const collider = createThirdPersonCollider(plan.bricks)
  for (const x of [0, 2, 4]) for (const direction of [1, -1]) {
    const from = direction > 0 ? mouth[0] : mouth[1]
    const to = direction > 0 ? mouth[1] : mouth[0]
    const input = {
      forward: true, backward: false, left: false, right: false, sprint: false, jump: false,
      cameraForwardX: 0, cameraForwardZ: direction,
    }
    let body = { x, y: from.y, z: from.z, vy: 0, grounded: true, moving: false, rotationRadians: 0 }
    for (let i = 0; i < 8 * (Math.abs(to.z - from.z)); i++) {
      body = stepThirdPersonPhysics(body, input, collider, 1 / (8 * THIRD_PERSON_WALK_SPEED), 5.5)
    }
    for (let i = 0; !body.grounded && i < 20; i++) {
      body = stepThirdPersonPhysics(body, { ...input, forward: false }, collider, 1 / 60, 5.5)
    }
    expect(body, 'x=' + x).toMatchObject({ x, z: to.z, y: to.y, grounded: true })
  }
})

it('walks the imported Quidditch story button to the blue stand before granting the clue', () => {
  const asset = createHarryPotterScenario('zh-CN')
  let next = 1
  const { plan, world } = startWorldScenario(asset, prefix => `${prefix}-${next++}`)!
  const story = world.scenarios.find(s => s.graph.nodes.some(n => n.id === 'hp-quid-start'))!
  const harry = world.entities.find(e => e.autonomy.decisionKey === HP_ENTITY_IDS.harry)!
  const malfoy = world.entities.find(e => e.autonomy.decisionKey === HP_ENTITY_IDS.malfoy)!
  const onPitch = { ...harry, transform: { ...harry.transform, x: malfoy.transform.x, y: malfoy.transform.y, z: malfoy.transform.z + 1.8 } }
  // Isolate this storyline while preserving the authored pitch, both actors,
  // actual pathfinding and the same button commands as play mode.
  let state: WorldState = advanceWorldScenarios({
    ...world, paused: false, scenarios: [{ ...story, areas: world.scenarios.flatMap(s => s.areas ?? []) }], entities: [onPitch, malfoy],
  }, { plan })
  const actor = () => state.entities.find(e => e.id === harry.id)!
  const hasHex = () => state.narrative.cluesByEntityId[harry.id]?.some(clue => clue.id === 'hp-clue-quidditch-hex') ?? false
  const engine = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false, suspendAutomaticControllers: true }
  const tick = () => {
    state = advanceWorldSimulationSteps(state, plan, 1, engine)
    if (state.scenarios[0].graphState?.tokens.some(t => t.status === 'dialogue')) {
      state = advanceWorldScenarioDialogue(state, story.id, { enableAi: false, plan })
    }
  }
  const until = (ready: () => boolean) => {
    for (let i = 0; i < 1800 && !ready(); i += 1) tick()
    expect(ready(), JSON.stringify({ actor: actor().transform, elapsed: state.elapsedSeconds,
      command: actor().activeCommand, navigation: actor().navigation, tokens: state.scenarios[0].graphState?.tokens,
    })).toBe(true)
  }
  const action = (label: string) => getWorldStoryActions(state, plan.structures).find(item => item.label === label)
  const issue = (command: WorldEntityCommand) => {
    const ordered = issueWorldEntityCommand(state, harry.id, command,
      ref => ref.kind === 'entity' ? ref.id === malfoy.id : ref.kind === 'waypoint' && ref.id.startsWith('point:'), 'replace')
    expect(ordered.ok).toBe(true)
    state = ordered.world
  }
  const confront = action('在魁地奇球场对峙马尔福')!
  expect(confront.command.type).toBe('interact')
  issue(confront.command)
  const label = '追查魁地奇看台黑咒'
  until(() => !!action(label))
  expect(hasHex()).toBe(false)
  const from = actor().transform
  const inspect = action(label)!
  expect(inspect.command).toMatchObject({ type: 'move', target: { kind: 'waypoint' } })
  issue(inspect.command)
  expect(hasHex()).toBe(false)
  until(hasHex)
  expect(actor().areaIds).toContain('hp-area-quidditch-stands')
  expect(Math.hypot(from.x - actor().transform.x, from.z - actor().transform.z)).toBeGreaterThan(4)
}, 15_000)
