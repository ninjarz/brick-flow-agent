import { longRoadCoreX } from './journeyWestTravelLayout'
import { beforeAll, describe, expect, it } from 'vitest'
import { getAutoHiddenRoofBrickIds } from '../lib/brickArchitecture'
import { createBuildGraph } from '../lib/planUtils'
import { prepareAnalysisGeometry } from '../lib/prepareAnalysisGeometry'
import { createSceneRouteValidator } from '../lib/sceneArchitectureRoutes'
import { createThirdPersonCollider, stepThirdPersonPhysics, THIRD_PERSON_WALK_SPEED } from '../lib/thirdPersonPhysics'
import { createWorldObstacleIndex, queryWorldObstacleBounds } from '../lib/worldObstacleIndex'
import { brickById } from './basicBricks'
import { createDefaultWorldScenario } from './worldScenarios'

describe('Long Road: Mount Meru summit walk', () => {
  const { plan, world } = createDefaultWorldScenario('zh-CN', 'scenario-journey-west-long-road')!
  const ridge = plan.structures!.find(s => s.id === 'struct-xy-meru-ascent')!
  const shrine = plan.structures!.find(s => s.id === 'struct-xumi-mountain')!
  const mountain = plan.bricks.filter(b => b.id.startsWith('xy-xumi-') || b.id.startsWith('xy-meru-ascent-'))
  const ids = new Set(mountain.map(b => b.id))
  beforeAll(async () => {
    const moulds = new Set(mountain.map(b => b.brickId))
    await prepareAnalysisGeometry([...moulds].map(id => brickById.get(id)!), [])
  }, 30_000)

  it('keeps the lower wall and upper terraces supported, clear of neighbouring districts', () => {
    expect(ridge.brickIds.length).toBeLessThan(750)
    expect(createBuildGraph(mountain).groundedIds.size).toBe(mountain.length)
    const neighbours = createWorldObstacleIndex(plan.bricks.filter(b => !ids.has(b.id)))
    for (const a of createWorldObstacleIndex(mountain).bounds) {
      const overlap = queryWorldObstacleBounds(neighbours, a).find(b =>
        a.minX < b.maxX - .001 && a.maxX > b.minX + .001 &&
        a.minZ < b.maxZ - .001 && a.maxZ > b.minZ + .001 &&
        a.minY < b.maxY - .001 && a.maxY > b.minY + .001)
      expect(overlap, a.brickId).toBeUndefined()
    }
  })

  it('opens the two roofs independently', () => {
    const player = world.entities.find(e => e.controller === 'player')!
    const cutaway = (x: number, y: number, z: number) => getAutoHiddenRoofBrickIds(plan.structures, plan.bricks, {
      entities: [{ ...player, transform: { ...player.transform, x: longRoadCoreX(x), y, z } }], hiddenTargets: [],
    })
    expect(cutaway(-34, 6.8, -34)).toEqual(shrine.roofBrickIds)
    expect(cutaway(-42, 22, -78)).toEqual(ridge.roofBrickIds)
    expect(cutaway(-34, 15.2, -54)).toEqual([])
  })

  it('connects the original fan landing and altar to the bridge and summit loop both ways without jumping', () => {
    const trail = [
      [-34,-29,.4], [-34,-24,.4], [-28,-24,.4], [-28,-34,6.8],
      [-34,-34,6.8], [-28,-34,6.8], [-28,-40,6.8], [-28,-54,15],
      [-42,-54,14.8], [-42,-60,14.8], [-42,-73,22], [-42,-78,22],
      [-42,-82,22], [-49,-82,22], [-49,-73,22], [-42,-73,22],
    ].map(([x,z,y]) => ({ id: [x,z].join(','), x: longRoadCoreX(x), y, z }))
    const collider = createThirdPersonCollider(plan.bricks)
    const validate = createSceneRouteValidator(plan.bricks)
    for (const path of [trail, [...trail].reverse()]) {
      const report = validate(path)
      expect(report.failure).toBeUndefined()
      expect(report.minHeadroomStuds).toBeGreaterThanOrEqual(6.5)
      expect(report.maxStepStuds).toBeCloseTo(.8)
      for (const height of [4.8, 5.5]) {
        const [{ x, y, z }, ...stops] = path
        let body = { x, y, z, vy: 0, grounded: true, moving: false, rotationRadians: 0 }
        for (const stop of stops) {
          const dx = stop.x - body.x, dz = stop.z - body.z
          const move = {
            forward: true, backward: false, left: false, right: false, jump: false, sprint: false,
            cameraForwardX: Math.sign(dx), cameraForwardZ: Math.sign(dz),
          }
          for (let i = 0; i < 8 * (Math.abs(dx) + Math.abs(dz)); i++) {
            body = stepThirdPersonPhysics(body, move, collider, 1 / (8 * THIRD_PERSON_WALK_SPEED), height)
          }
          // At the foot of the stairs the last down-step is still settling.
          for (let i = 0; !body.grounded && i < 16; i++) {
            body = stepThirdPersonPhysics(body, { ...move, forward: false }, collider, 1 / 60, height)
          }
          expect(body, stop.id).toMatchObject({ x: stop.x, z: stop.z, grounded: true })
          expect(body.y, stop.id).toBeCloseTo(stop.y)
        }
      }
    }
  })
})
