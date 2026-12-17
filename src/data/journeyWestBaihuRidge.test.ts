import { beforeAll, describe, expect, it } from 'vitest'
import { Box3, Ray, Vector3 } from 'three'
import { getAutoHiddenRoofBrickIds } from '../lib/brickArchitecture'
import { createBuildGraph, getBrickBounds } from '../lib/planUtils'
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
  const packTrail = [
    { id: 'orchard', x: 52, y: .4, z: 0 },
    route.find(point => point.id === 'thread-turn')!,
    { id: 'packers-turn', x: 48, y: 1.6, z: 9 },
    { id: 'south-lane', x: 42, y: .4, z: 9 },
    { id: 'cave-road', x: 42, y: .4, z: 14 },
  ]

  beforeAll(async () => {
    const moulds = new Set(parts.map(p => p.brickId))
    await prepareAnalysisGeometry([...moulds].map(id => brickById.get(id)!), [])
  }, 30_000)

  it('keeps the elevated turn inside the existing story area with a grounded chalk spine', () => {
    const bounds = parts.map(brick => getBrickBounds(brick)!)
    expect([Math.min(...bounds.map(b => b.minX)), Math.max(...bounds.map(b => b.maxX)),
      Math.min(...bounds.map(b => b.minZ)), Math.max(...bounds.map(b => b.maxZ))]).toEqual([28, 52, -12, 12])
    expect(Math.max(...bounds.map(b => b.maxY))).toBeCloseTo(20.2) // includes the top studs
    // The disguise encounter needs its original, flat southeast apron.
    expect(bounds.filter(b => b.maxX > 44 && b.minX < 50 && b.minZ < 7 && b.maxZ > 3)
      .every(b => b.maxY <= 0.601)).toBe(true)
    expect(createBuildGraph(parts).groundedIds.size).toBe(parts.length)
    expect(parts.length).toBeLessThanOrEqual(372)
  })

  it('reads the cloth from the road before climbing without changing the landing or the recess', () => {
    const cloth = parts.find(p => p.id === 'xy-baihu-172')!
    expect(cloth).toMatchObject({
      brickId: 'brick-1x2', color: 'red', pose: { xStud: 44, yStud: .4, zStud: -4 },
    })
    expect(parts.find(p => p.id === 'xy-baihu-181')).toMatchObject({
      color: 'red', pose: { xStud: 48, yStud: 2.8, zStud: -10 },
    })
    const targets = new Set(['thread-turn', 'east-recess'])
    const leg = route.filter(p => targets.has(p.id))
    const walk = createSceneRouteValidator(plan.bricks)
    for (const path of [leg, [...leg].reverse()]) {
      expect(walk(path, { width: 3, height: 5.5 })).toMatchObject({ valid: true, maxStepStuds: .4 })
    }
    const body = new Vector3(45, 1, -3.001)
    // Camera-height line to the near face from each end of the main lane.
    const boxes = plan.bricks.flatMap(p => {
      if (p.id === cloth.id) return []
      const a = getBrickBounds(p)
      return a && a.minX < 54 && a.maxX > 40 && a.minZ < .1 && a.maxZ > -4
        ? [new Box3(new Vector3(a.minX, a.minY, a.minZ), new Vector3(a.maxX, a.maxY, a.maxZ))] : []
    })
    for (const x of [42, 52]) {
      const camera = new Vector3(x, 5, 0)
      const line = new Ray(camera, body.clone().sub(camera).normalize())
      const collision = new Vector3()
      const targetDistance = camera.distanceToSquared(body)
      expect(boxes.some(box => line.intersectBox(box, collision) && collision.distanceToSquared(camera) < targetDistance)).toBe(false)
    }
  })

  it('lifts the slate roof and the wood shed as one, not when standing on the road or in the niche', () => {
    const roof = parts.filter(p => ridge.roofBrickIds!.includes(p.id))
    expect(createBuildGraph(roof).components).toHaveLength(1)
    const hero = world.entities.find(e => e.id === E.wukong)!
    for (const point of [...route, ...packTrail]) {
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
    for (const path of [route, [...route].reverse(), packTrail, [...packTrail].reverse()]) {
      const report = walk(path)
      const viaDeck = path.some(point => point.id === 'packers-turn')
      expect(report).toMatchObject({ valid: true, lengthStuds: viaDeck ? 24 : 50, maxStepStuds: 0.4 })
      if (viaDeck) expect(report.minHeadroomStuds).toBeNull()
      else expect(report.minHeadroomStuds).toBeGreaterThanOrEqual(5.5)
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
