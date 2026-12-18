import { expect, it } from 'vitest'
import { prepareAnalysisGeometry } from '../lib/prepareAnalysisGeometry'
import { createSceneRouteValidator } from '../lib/sceneArchitectureRoutes'
import { createThirdPersonCollider, stepThirdPersonPhysics, THIRD_PERSON_WALK_SPEED } from '../lib/thirdPersonPhysics'
import { issueWorldEntityCommand } from '../lib/worldEntity'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import { brickById } from './basicBricks'
import { createHarryPotterScenario, HP_ENTITY_IDS } from './worldScenarioHarryPotter'

it('turns the paving east at the library exit without opening the north wall; the old gates still reach Snape', async () => {
  const { plan, world } = createHarryPotterScenario()
  const southWalk = plan.bricks.filter(b => b.id.startsWith('hp-road-') && b.pose.xStud === -28
    && b.pose.zStud >= -15 && b.pose.zStud <= -9)
  expect(southWalk.map(b => b.id)).toEqual(['hp-road-17', 'hp-road-18', 'hp-road-19', 'hp-road-20'])
  expect(southWalk.map(b => ({ brick: b.brickId, pose: b.pose, color: b.color }))).toEqual(
    [-15, -13, -11, -9].map((z, i) => ({
      brick: 'plate-2x4', pose: { xStud: -28, zStud: z, yStud: 0, rotationQuarterTurns: 0, verticalQuarterTurns: 0 },
      color: i < 2 ? 'tan' : 'green',
    })),
  )
  expect(plan.bricks.find(b => b.id.startsWith('hp-road-') && b.pose.xStud === -24 && b.pose.zStud === -15)?.color).toBe('tan')
  const used = new Set(plan.bricks.map(b => b.brickId))
  await prepareAnalysisGeometry([...used].map(id => brickById.get(id)!), [])
  const validate = createSceneRouteValidator(plan.bricks)
  const physics = createThirdPersonCollider(plan.bricks)
  const path = (spots: [number, number][]) => spots.map(([x, z], i) => ({ id: String(i), x, z, y: .4 }))
  const wrongWay = validate(path([[-26, -13], [-26, -4]]), { width: 2, height: 5.5 })
  expect(wrongWay.valid).toBe(false)
  expect(wrongWay.failure?.brickId).toMatch(/^hp-potions-/)

  const approach = path([[-26, -16], [-26, -13], [-16, -13], [-16, 0], [-29, 0]])
  const southGate = path([[-32, 0], [-32, 14], [-25, 14], [-25, 22]])
  const walk = (route: typeof approach) => {
    const report = validate(route, { width: 2, height: 5.5 })
    expect(report.failure).toBeUndefined()
    expect(report.maxStepStuds).toBe(0)
    expect(report.minHeadroomStuds).toBeGreaterThanOrEqual(6.8)
    const { x, y, z } = route[0]
    let actor = { x, y, z, rotationRadians: 0, vy: 0, grounded: true, moving: false }
    for (const stop of route.slice(1)) {
      const dx = stop.x - actor.x, dz = stop.z - actor.z
      const input = {
        forward: true, backward: false, left: false, right: false, sprint: false, jump: false,
        cameraForwardX: Math.sign(dx), cameraForwardZ: Math.sign(dz),
      }
      for (let i = 0; i < 8 * Math.hypot(dx, dz); i++) {
        actor = stepThirdPersonPhysics(actor, input, physics, 1 / (8 * THIRD_PERSON_WALK_SPEED), 5.5)
      }
      expect(actor).toMatchObject({ x: stop.x, y: stop.y, z: stop.z, grounded: true })
    }
    return actor
  }
  const nearSnape = walk(approach)
  walk([...approach].reverse())
  walk(southGate)
  walk([...southGate].reverse())

  const harry = world.entities.find(e => e.id === HP_ENTITY_IDS.harry)!
  const snape = world.entities.find(e => e.id === HP_ENTITY_IDS.snape)!
  const initiated = issueWorldEntityCommand({
    ...world, paused: false, scenarios: [],
    entities: [{ ...harry, transform: { ...harry.transform, x: nearSnape.x, y: nearSnape.y, z: nearSnape.z, rotationRadians: nearSnape.rotationRadians } }, snape],
  }, harry.id, { type: 'interact', target: { kind: 'entity', id: snape.id } }, ref => ref.id === snape.id, 'replace')
  expect(initiated.ok).toBe(true)
  const interacted = advanceWorldSimulationSteps(initiated.world, plan, 15, {
    enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false, suspendAutomaticControllers: true,
  })
  expect(interacted.events).toContainEqual(expect.objectContaining({ type: 'interaction', actorId: harry.id, targetId: snape.id }))
}, 20_000)
