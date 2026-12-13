import { beforeAll, describe, expect, it } from 'vitest'
import { getAutoHiddenRoofBrickIds } from '../lib/brickArchitecture'
import { createBuildGraph } from '../lib/planUtils'
import { prepareAnalysisGeometry } from '../lib/prepareAnalysisGeometry'
import { createSceneRouteValidator } from '../lib/sceneArchitectureRoutes'
import { createThirdPersonCollider, stepThirdPersonPhysics, THIRD_PERSON_WALK_SPEED } from '../lib/thirdPersonPhysics'
import { stepWorldSimulation } from '../lib/worldSimulation'
import type { WorldState } from '../types/world'
import { brickById } from './basicBricks'
import {
  createJourneyWestScenario, JOURNEY_WEST_BAIHU_ROUTE as route, JOURNEY_WEST_ENTITY_IDS as E,
} from './worldScenarioJourneyWest'

describe('White Bone Ridge: through the wayside inn to the east cliff', () => {
  const { plan, world } = createJourneyWestScenario()
  const ridge = plan.structures!.find(s => s.id === 'struct-baihu-ridge')!
  const ids = new Set(ridge.brickIds)
  const parts = plan.bricks.filter(b => ids.has(b.id))

  beforeAll(async () => {
    const moulds = new Set(parts.map(p => p.brickId))
    await prepareAnalysisGeometry([...moulds].map(id => brickById.get(id)!), [])
  }, 30_000)

  it('lifts the slate roof and the wood shed as one, not when standing on the road or in the niche', () => {
    const roof = parts.filter(p => ridge.roofBrickIds!.includes(p.id))
    expect(createBuildGraph(roof).components).toHaveLength(1)
    const hero = world.entities.find(e => e.id === E.wukong)!
    for (const point of route) {
      const player = { ...hero, transform: { ...hero.transform, ...point } }
      const hidden = getAutoHiddenRoofBrickIds(plan.structures, plan.bricks, { ...world, entities: [player] })
      const inside = ['timber-porch', 'tea-room', 'side-door'].includes(point.id)
      expect(hidden, point.id).toEqual(inside ? ridge.roofBrickIds : [])
    }
  })

  it('walks both ways with the roof solid, retaining a broad level bypass past the disguises', () => {
    const walk = createSceneRouteValidator(plan.bricks)
    const bypass = [route[0], { id: 'orchard', x: 52, z: 0 }]
    expect(walk(bypass, { width: 4 })).toMatchObject({ valid: true, maxStepStuds: 0 })
    const collider = createThirdPersonCollider(plan.bricks)
    const dt = 1 / (8 * THIRD_PERSON_WALK_SPEED)
    for (const path of [route, [...route].reverse()]) {
      const report = walk(path)
      expect(report).toMatchObject({ valid: true, lengthStuds: 50, maxStepStuds: 0.4 })
      expect(report.minHeadroomStuds).toBeGreaterThanOrEqual(5.5)
      const { x, y, z } = report.checkpoints[0]
      let player = { x, y, z, vy: 0, grounded: true, moving: false, rotationRadians: 0 }
      for (const next of report.checkpoints.slice(1)) {
        const dx = next.x - player.x, dz = next.z - player.z
        const move = {
          forward: true, backward: false, left: false, right: false, sprint: false, jump: false,
          cameraForwardX: Math.sign(dx), cameraForwardZ: Math.sign(dz),
        }
        for (let i = 0; i < 8 * (Math.abs(dx) + Math.abs(dz)); i++) {
          player = stepThirdPersonPhysics(player, move, collider, dt, 5.5)
        }
        expect(player, next.id).toMatchObject({ x: next.x, z: next.z, grounded: true })
        expect(player.y, next.id).toBeCloseTo(next.y)
      }
    }
  })

  it('guides Tang from his temple spawn through both doors to the niche and back out to Black Pine', () => {
    const tang = world.entities.find(e => e.id === E.tang)!
    let state: WorldState = { ...world, paused: false, entities: [tang] }
    const fromTemple = route.filter(p => p.id === 'temple-lane' || p.id === 'ridge-fork')
    for (const point of [...fromTemple, ...route, ...route.slice(0, -1).reverse()]) {
      const target = { kind: 'waypoint' as const, id: `point:${point.x},${point.y},${point.z}` }
      state = { ...state, entities: [{ ...state.entities[0], activeCommand: { type: 'move', target } }] }
      for (let i = 0; i < 180 && state.entities[0].activeCommand; i++) {
        state = stepWorldSimulation(state, plan.bricks, 0.1, plan.structures, { suspendAutomaticControllers: true })
      }
      const { transform, navigation } = state.entities[0]
      expect(navigation.status, point.id).toBe('idle')
      expect(transform.y, point.id).toBeCloseTo(point.y)
      expect(Math.hypot(point.x - transform.x, point.z - transform.z), point.id).toBeLessThan(0.36)
    }
  }, 15_000)
})
