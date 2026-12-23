import { beforeAll, describe, expect, it } from 'vitest'
import { getAutoHiddenRoofBrickIds } from '../lib/brickArchitecture'
import { createBuildGraph, getBlockingBuildPlanIssues, getBrickBounds, validateBuildPlan } from '../lib/planUtils'
import { prepareAnalysisGeometry } from '../lib/prepareAnalysisGeometry'
import { createSceneRouteValidator } from '../lib/sceneArchitectureRoutes'
import { createThirdPersonCollider, stepThirdPersonPhysics, THIRD_PERSON_WALK_SPEED } from '../lib/thirdPersonPhysics'
import { stepWorldSimulation } from '../lib/worldSimulation'
import type { WorldState } from '../types/world'
import { brickById, colorOpacity } from './basicBricks'
import { buildLanternForest } from './journeyWestLanternForest'
import { createJourneyWestScenario, JOURNEY_WEST_ENTITY_IDS } from './worldScenarioJourneyWest'

describe('Pine Lantern Trail east of Courier Garden', () => {
  const { bricks, structures, steps, routes, anchors } = buildLanternForest()
  const { plan, world } = createJourneyWestScenario()
  const moulds = [...new Set(bricks.map(b => b.brickId))]
  beforeAll(async () => {
    await prepareAnalysisGeometry(moulds.map(id => brickById.get(id)!), [])
  }, 30_000)

  it('stays on its side of the seam, reuses opaque parts and grounds the complete plan', () => {
    const ids = bricks.map(b => b.id)
    const base = new Set(plan.bricks.map(b => b.brickId))
    expect(moulds.filter(id => !base.has(id))).toEqual([])
    expect(bricks.filter(b => colorOpacity[b.color] < 1)).toEqual([])
    expect(bricks.length).toBeLessThan(3000)
    expect(new Set(ids).size).toBe(bricks.length)
    expect(steps.flatMap(s => s.brickIds)).toEqual(ids)
    expect(structures.flatMap(s => s.brickIds)).toEqual(ids)
    const outside = bricks.filter(b => {
      const box = getBrickBounds(b)!
      return box.minX < 0 || box.maxX > 90 || box.minZ < -42 || box.maxZ > 42 || box.minY < 0
    })
    expect(outside).toEqual([])
    expect(getBlockingBuildPlanIssues(validateBuildPlan({ ...plan, bricks, steps, structures }))).toEqual([])
    expect(createBuildGraph(bricks).groundedIds.size).toBe(bricks.length)
    const en = buildLanternForest(false)
    expect(en.bricks).toEqual(bricks)
    expect(en.structures.every((s, i) => s.id === structures[i].id && s.name !== structures[i].name)).toBe(true)
  })

  it('lifts each roof as one piece, never hiding the crossing deck or a neighbouring house', () => {
    const roofs = structures.filter(s => s.roofBrickIds)
    expect(roofs).toHaveLength(5)
    for (const s of roofs) {
      const roof = bricks.filter(b => s.roofBrickIds!.includes(b.id))
      expect(createBuildGraph(roof).components).toHaveLength(1)
      expect(roof.every(b => b.pose.yStud >= 6)).toBe(true)
    }
    const player = world.entities.find(e => e.controller === 'player')!
    for (const { id, x, y, z } of anchors) {
      const here = { hiddenTargets: [], entities: [{ ...player, transform: { ...player.transform, x, y, z } }] }
      const cap = roofs.find(s => s.id === 'struct-' + id)?.roofBrickIds ?? []
      expect(getAutoHiddenRoofBrickIds(structures, bricks, here), id).toEqual(cap)
      expect(getAutoHiddenRoofBrickIds(structures, bricks, here, player.id)).toEqual([])
    }
  })

  it('uses supported slate and timber on the raised rain vent, not a scarlet stripe', () => {
    const lid = new Set(structures.find(s => s.id === 'struct-xy-atlas-lantern-shelter')!.roofBrickIds)
    const roof = bricks.filter(b => lid.has(b.id) && b.pose.yStud >= 19.6)
    expect(roof).not.toHaveLength(0)
    expect(roof.every(b => ['gray', 'lego-72', 'brown', 'black'].includes(b.color))).toBe(true)
    expect(roof.every(b => brickById.get(b.brickId)!.colors.includes(b.color))).toBe(true)
    expect(roof.filter(b => b.pose.yStud === 21.6).every(b => b.color === 'brown')).toBe(true)
  })

  it('walks both branches, the lodges and the stone lookout in either direction without jumping', () => {
    expect(routes).toHaveLength(6)
    expect(routes[0][0]).toMatchObject({ x: 0, y: .4, z: 0 })
    expect(routes[0].at(-1)).toMatchObject({ x: 90, y: .4, z: 0 })
    expect(anchors.every(a => routes.some(path => path.includes(a)))).toBe(true)
    const check = createSceneRouteValidator(bricks)
    const collider = createThirdPersonCollider(bricks)
    for (const [i, path] of routes.entries()) for (const route of [path, [...path].reverse()]) {
      const report = check(route, { width: i < 2 ? 4 : 3, height: 5.5 })
      expect(report.failure).toBeUndefined()
      expect(report.maxStepStuds).toBeLessThanOrEqual(.4)
      if (report.minHeadroomStuds !== null) expect(report.minHeadroomStuds).toBeGreaterThanOrEqual(6)
      const [{ x, y, z }, ...stops] = report.checkpoints
      let body = { x, y, z, grounded: true, vy: 0, moving: false, rotationRadians: 0 }
      for (const stop of stops) {
        const dx = stop.x - body.x, dz = stop.z - body.z
        const input = {
          forward: true, backward: false, left: false, right: false, jump: false, sprint: false,
          cameraForwardX: Math.sign(dx), cameraForwardZ: Math.sign(dz),
        }
        const frames = 8 * (Math.abs(dx) + Math.abs(dz))
        for (let n = 0; n < frames; n++) body = stepThirdPersonPhysics(body, input, collider, 1 / (8 * THIRD_PERSON_WALK_SPEED), 5.5)
        expect(body, stop.id).toMatchObject({ x: stop.x, z: stop.z, grounded: true })
        expect(body.y, stop.id).toBeCloseTo(stop.y)
      }
    }
  })

  it('leads a pilgrim over the high bridge, ford and cliff stair in either direction', () => {
    const tang = world.entities.find(e => e.id === JOURNEY_WEST_ENTITY_IDS.tang)!
    for (const route of routes) {
      const [start, ...outbound] = route
      let state: WorldState = { ...world, paused: false, entities: [{ ...tang,
        transform: { ...tang.transform, x: start.x, y: start.y, z: start.z },
      }] }
      for (const p of [...outbound, ...route.slice(0, -1).reverse()]) {
        const target = { kind: 'waypoint' as const, id: `point:${p.x},${p.y},${p.z}` }
        state = { ...state, entities: [{ ...state.entities[0], activeCommand: { type: 'move', target } }] }
        for (let n = 0; n < 230 && state.entities[0].activeCommand; n++) {
          state = stepWorldSimulation(state, bricks, .1, structures, { suspendAutomaticControllers: true })
        }
        const { transform, navigation } = state.entities[0]
        expect(navigation.status, p.id).toBe('idle')
        expect(transform.y, p.id).toBeCloseTo(p.y)
        expect(Math.hypot(transform.x - p.x, transform.z - p.z), p.id).toBeLessThan(.36)
      }
    }
  }, 15_000)
})
