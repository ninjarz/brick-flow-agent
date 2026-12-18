import { expect, it } from 'vitest'
import { createSceneRouteValidator } from '../lib/sceneArchitectureRoutes'
import { createThirdPersonCollider, stepThirdPersonPhysics, THIRD_PERSON_WALK_SPEED } from '../lib/thirdPersonPhysics'
import { getBrickBounds } from '../lib/planUtils'
import { brickById } from './basicBricks'
import { buildArthurMapPlan } from './worldScenarioArthur'

it('walks the lakeside waiting bay in either direction without changing the jetty floor', () => {
  const plan = buildArthurMapPlan()
  const lake = plan.structures!.find(structure => structure.id === 'struct-lady-lake')!
  const bay = plan.bricks.filter(brick => brick.id.startsWith('ar-lake-waiting-'))
  expect(bay).toHaveLength(6)
  expect(bay.every(brick => lake.brickIds.includes(brick.id) && brickById.get(brick.brickId)?.colors.includes(brick.color))).toBe(true)
  const ordinaryMoulds = new Set(plan.bricks.filter(brick => !bay.includes(brick)).map(brick => brick.brickId))
  expect(bay.every(brick => ordinaryMoulds.has(brick.brickId))).toBe(true)

  const boxes = bay.map(brick => getBrickBounds(brick)!)
  const area = boxes.filter(b => b.minY === 0 && b.maxY === .4)
    .reduce((sum, b) => sum + (b.maxX - b.minX) * (b.maxZ - b.minZ), 0)
  expect(area).toBe(24)
  expect(Math.max(...boxes.map(b => b.maxY))).toBe(2)
  // Keep the three-stud lane entirely outside the seat's footprint.
  expect(boxes.filter(b => b.minY > 0).every(b => b.minX >= -23)).toBe(true)

  const validate = createSceneRouteValidator(plan.bricks)
  const collider = createThirdPersonCollider(plan.bricks)
  const local: [number, number][][] = [
    [[-24, 15], [-24, 18], [-28, 18]], // north road to Arthur's original landing
    [[-24, 15], [-24, 20], [-28, 20]], // north road to the Lady's original mark
  ]
  for (const stops of local) {
    const points = stops.map(([x, z], i) => ({ x, y: .4, z, id: String(i) }))
    for (const direction of [points, [...points].reverse()]) {
      const result = validate(direction, { width: 2, height: 5.5 })
      expect(result.failure).toBeUndefined()
      expect(result.maxStepStuds).toBe(0)
      expect(result.minHeadroomStuds).toBeNull()
      const { x, y, z } = direction[0]
      let actor = { x, y, z, vy: 0, grounded: true, moving: false, rotationRadians: 0 }
      for (const stop of direction.slice(1)) {
        const dx = stop.x - actor.x, dz = stop.z - actor.z
        const input = { forward: true, backward: false, left: false, right: false, sprint: false, jump: false,
          cameraForwardX: Math.sign(dx), cameraForwardZ: Math.sign(dz) }
        for (let tick = 0; tick < 8 * (Math.abs(dx) + Math.abs(dz)); tick++) {
          actor = stepThirdPersonPhysics(actor, input, collider, 1 / (8 * THIRD_PERSON_WALK_SPEED), 5.5)
        }
        expect(actor).toMatchObject({ x: stop.x, y: .4, z: stop.z, grounded: true })
      }
    }
  }
}, 10_000)
