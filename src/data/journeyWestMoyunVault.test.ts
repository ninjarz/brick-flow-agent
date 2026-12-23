import { longRoadCoreX } from './journeyWestTravelLayout'
import { expect, it } from 'vitest'
import { createDefaultWorldScenario } from './worldScenarios'
import { createSceneRouteValidator } from '../lib/sceneArchitectureRoutes'
import { JOURNEY_WEST_MOYUN_ROUTE } from './journeyWestMoyunCave'
import { validateBuildPlanBasics } from '../lib/planUtils'
import { createThirdPersonCollider, stepThirdPersonPhysics, THIRD_PERSON_WALK_SPEED } from '../lib/thirdPersonPhysics'
import { LONG_ROAD_ID } from './journeyWestLongRoad'

it('keeps the audience walk and both sides of the jade basin accessible from the east postern', () => {
  const { plan } = createDefaultWorldScenario('zh-CN', LONG_ROAD_ID)!
  const collider = createThirdPersonCollider(plan.bricks)
  const walk = createSceneRouteValidator(plan.bricks)
  const vault = plan.bricks.filter(p => p.id.startsWith('xy-jade-vault-'))
  expect(vault.length).toBeGreaterThan(0)
  expect(vault.filter(p => p.color === 'red')).toEqual([])
  expect(validateBuildPlanBasics(plan).slice(0, 3)).toEqual([])
  for (const z of [-51, -45]) {
    const route = [
      ...JOURNEY_WEST_MOYUN_ROUTE.slice(0, 7),
      ...[[23, -17], [23, -43], [23, z], [6, z], [6, -48], [0, -48]].map(([x, z], i) => ({
        id: 'vault-' + i, x, z, y: x === 0 ? 0 : .4,
      })),
    ]
    const mounted = route.map(p => ({ ...p, x: longRoadCoreX(p.x) }))
    for (const path of [mounted, [...mounted].reverse()]) {
      const report = walk(path)
      expect(report.failure).toBeUndefined()
      const { x, y, z } = path[0]
      let state = { x, y, z, vy: 0, grounded: true, moving: false, rotationRadians: 0 }
      for (const point of path.slice(1)) {
        const dx = point.x - state.x, dz = point.z - state.z
        const input = {
          forward: true, backward: false, left: false, right: false, jump: false, sprint: false,
          cameraForwardX: Math.sign(dx), cameraForwardZ: Math.sign(dz),
        }
        for (let i = 0; i < Math.round(8 * (Math.abs(dx) + Math.abs(dz))); i++) {
          state = stepThirdPersonPhysics(state, input, collider, 1 / (8 * THIRD_PERSON_WALK_SPEED), 5.5, 1)
        }
        expect(state, point.id).toMatchObject({ x: point.x, y: point.y, z: point.z })
      }
      expect(report.maxStepStuds).toBeLessThanOrEqual(.4)
    }
  }
}, 30_000)
