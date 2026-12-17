import { beforeAll, describe, expect, it } from 'vitest'
import { getAutoHiddenRoofBrickIds } from '../lib/brickArchitecture'
import { createBuildGraph } from '../lib/planUtils'
import { prepareAnalysisGeometry } from '../lib/prepareAnalysisGeometry'
import { validateSceneRoute } from '../lib/sceneArchitectureRoutes'
import { createThirdPersonCollider, stepThirdPersonPhysics, THIRD_PERSON_WALK_SPEED } from '../lib/thirdPersonPhysics'
import { brickById } from './basicBricks'
import { buildExpandedMeru, buildMeruFoothills } from './journeyWestMeru'
import { createJourneyWestScenario } from './worldScenarioJourneyWest'

describe('Little Mount Meru: snow ridge and cliff sanctuary', () => {
  const { plan, world } = createJourneyWestScenario()
  const { bricks, roofBrickIds } = buildExpandedMeru()
  const spur = buildMeruFoothills()
  const moulds = new Set(bricks.map(b => b.brickId))
  beforeAll(async () => {
    await prepareAnalysisGeometry([...moulds].map(id => brickById.get(id)!), [])
  }, 30_000)

  it('keeps the mountain and outer spur independently supported without new moulds', () => {
    expect(bricks.length + spur.length).toBeLessThanOrEqual(402)
    expect(spur.every(b => moulds.has(b.brickId))).toBe(true)
    expect(createBuildGraph(bricks).components).toHaveLength(1)
    expect(createBuildGraph(spur).components).toHaveLength(1)
    expect(Math.max(...bricks.map(b => b.pose.yStud + brickById.get(b.brickId)!.footprint.heightStuds))).toBeCloseTo(30.4)
  })

  it('keeps the outer pine off the quest footprint and lifts just the original roof inside the sanctuary', () => {
    const mountain = plan.structures!.find(s => s.id === 'struct-xumi-mountain')!
    const player = world.entities.find(e => e.controller === 'player')!
    const cutaway = (x: number, z: number) => getAutoHiddenRoofBrickIds(plan.structures, plan.bricks, {
      entities: [{ ...player, transform: { ...player.transform, x, z } }], hiddenTargets: [],
    })
    expect(mountain.brickIds).toEqual(bricks.map(b => b.id))
    expect(cutaway(-48, -29)).toEqual([])
    expect(cutaway(-34, -29)).toEqual([])
    expect(cutaway(-34, -34)).toEqual(roofBrickIds)
    expect(roofBrickIds).toHaveLength(23)
    expect(createBuildGraph(bricks.filter(b => roofBrickIds.includes(b.id))).components).toHaveLength(1)
  })

  it('walks from the fan landing to the shrine and back without jumping', () => {
    const trail = [
      { id: 'landing', x: -34, z: -29, y: .4 }, { id: 'pine', x: -34, z: -24, y: .4 },
      { id: 'foot', x: -28, z: -24, y: .4 }, { id: 'terrace', x: -28, z: -34, y: 6.8 },
      { id: 'altar', x: -34, z: -34, y: 6.8 },
    ]
    const collider = createThirdPersonCollider(plan.bricks)
    for (const path of [trail, [...trail].reverse()]) {
      const report = validateSceneRoute(plan.bricks, path)
      expect(report.failure).toBeUndefined()
      expect(report.minHeadroomStuds).toBeCloseTo(7.2)
      expect(report.maxStepStuds).toBeCloseTo(.8)
      const [{ x, y, z }, ...stops] = path
      let body = { x, y, z, vy: 0, grounded: true, moving: false, rotationRadians: 0 }
      for (const stop of stops) {
        const dx = stop.x - body.x, dz = stop.z - body.z
        const move = {
          forward: true, backward: false, left: false, right: false, jump: false, sprint: false,
          cameraForwardX: Math.sign(dx), cameraForwardZ: Math.sign(dz),
        }
        for (let i = 0; i < 8 * (Math.abs(dx) + Math.abs(dz)); i++) {
          body = stepThirdPersonPhysics(body, move, collider, 1 / (8 * THIRD_PERSON_WALK_SPEED), 5.5)
        }
        // At the foot of the stairs the last down-step is still settling.
        for (let i = 0; !body.grounded && i < 16; i++) {
          body = stepThirdPersonPhysics(body, { ...move, forward: false }, collider, 1 / 60, 5.5)
        }
        expect(body, stop.id).toMatchObject({ x: stop.x, z: stop.z, grounded: true })
        expect(body.y).toBeCloseTo(stop.y)
      }
    }
  })
})
