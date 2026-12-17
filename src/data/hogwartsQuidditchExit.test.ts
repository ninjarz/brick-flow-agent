import { expect, it } from 'vitest'
import { validateBuildPlanBasics } from '../lib/planUtils'
import { createSceneRouteValidator } from '../lib/sceneArchitectureRoutes'
import { createThirdPersonCollider, stepThirdPersonPhysics, THIRD_PERSON_WALK_SPEED } from '../lib/thirdPersonPhysics'
import { createHarryPotterScenario } from './worldScenarioHarryPotter'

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
