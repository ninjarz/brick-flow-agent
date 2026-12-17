import { beforeAll, describe, expect, it } from 'vitest'
import { getAutoHiddenRoofBrickIds } from '../lib/brickArchitecture'
import { createBuildGraph, getBlockingBuildPlanIssues, getBrickBounds, validateBuildPlan } from '../lib/planUtils'
import { prepareAnalysisGeometry } from '../lib/prepareAnalysisGeometry'
import { createSceneRouteValidator } from '../lib/sceneArchitectureRoutes'
import { createThirdPersonCollider, stepThirdPersonPhysics, THIRD_PERSON_WALK_SPEED } from '../lib/thirdPersonPhysics'
import { brickById, colorOpacity } from './basicBricks'
import { buildJourneyWestRefuge } from './journeyWestRefuge'
import { stepWorldSimulation } from '../lib/worldSimulation'
import type { WorldState } from '../types/world'
import { createJourneyWestScenario, JOURNEY_WEST_ENTITY_IDS as E } from './worldScenarioJourneyWest'

describe('Western refuge beyond the Great Road', () => {
  const { plan, world } = createJourneyWestScenario()
  const { bricks, structures, steps, anchors, routes } = buildJourneyWestRefuge()
  const parts = new Set(bricks.map(b => b.brickId))
  beforeAll(async () => {
    await prepareAnalysisGeometry([...parts].map(id => brickById.get(id)!), [])
  }, 30_000)

  it('adds supported terrain and removable canopies without new models or conflicting IDs', () => {
    const oldMoulds = new Set(plan.bricks.map(b => b.brickId))
    expect([...parts].filter(id => !oldMoulds.has(id))).toEqual([])
    expect(bricks.length).toBeLessThanOrEqual(1400)
    // Transparent pieces fall out of the shared renderer into individual draws.
    expect(bricks.filter(b => colorOpacity[b.color] < 1)).toEqual([])
    const combined = [...plan.bricks, ...bricks]
    expect(new Set(combined.map(b => b.id)).size).toEqual(combined.length)
    expect(steps.flatMap(s => s.brickIds)).toEqual(bricks.map(b => b.id))
    expect(structures.flatMap(s => s.brickIds)).toEqual(bricks.map(b => b.id))
    expect(getBlockingBuildPlanIssues(validateBuildPlan({ ...plan, bricks, structures, steps }))).toEqual([])
    expect(createBuildGraph(bricks).groundedIds.size).toBe(bricks.length)
    for (const group of structures.filter(s => s.roofBrickIds)) {
      const roof = new Set(group.roofBrickIds)
      expect(createBuildGraph(bricks.filter(b => roof.has(b.id))).components).toHaveLength(1)
    }
    const en = buildJourneyWestRefuge(false)
    expect(en.bricks).toEqual(bricks)
    expect(en.structures.every((s, i) => s.name !== structures[i].name)).toBe(true)
  })

  it('mates with the existing highway without touching the Meru spur', () => {
    const boxes = bricks.map(b => getBrickBounds(b)!)
    expect(boxes.every(b => b.minX >= -96 && b.maxX <= 0 && b.minZ >= -46 && b.maxZ <= 46)).toBe(true)
    const mounted = bricks.map(b => ({
      ...b, pose: { ...b.pose, xStud: b.pose.xStud - 48, zStud: b.pose.zStud - 1 },
    }))
    const neighbours = plan.bricks.filter(b => getBrickBounds(b)!.minX < -48)
    for (const b of mounted) {
      const a = getBrickBounds(b)!
      expect(neighbours.some(n => {
        const other = getBrickBounds(n)!
        return a.minX < other.maxX && a.maxX > other.minX && a.minZ < other.maxZ && a.maxZ > other.minZ
      })).toBe(false)
    }
    const validate = createSceneRouteValidator([...plan.bricks, ...mounted])
    const seam = [{ id: 'road', x: -34, z: -1, y: .4 }, { id: 'bank', x: -74, z: -1, y: .4 }]
    for (const path of [seam, [...seam].reverse()]) expect(validate(path, { width: 4 }).failure).toBeUndefined()
  })

  it('keeps every narrative anchor on a two-way path: main span, stepped fields and sheltered market', () => {
    const validate = createSceneRouteValidator(bricks)
    const collider = createThirdPersonCollider(bricks)
    expect(anchors.every(a => routes.some(route => route.includes(a)))).toBe(true)
    for (const route of routes) for (const path of [route, [...route].reverse()]) {
      const report = validate(path, { width: 3, height: 5.5 })
      expect(report.failure).toBeUndefined()
      expect(report.maxStepStuds).toBeLessThanOrEqual(.4)
      if (report.minHeadroomStuds !== null) expect(report.minHeadroomStuds).toBeGreaterThanOrEqual(6)
      const [{ x, y, z }, ...stops] = report.checkpoints
      let body = { x, y, z, vy: 0, grounded: true, moving: false, rotationRadians: 0 }
      for (const next of stops) {
        const dx = next.x - body.x, dz = next.z - body.z
        const move = {
          forward: true, backward: false, left: false, right: false, jump: false, sprint: false,
          cameraForwardX: Math.sign(dx), cameraForwardZ: Math.sign(dz),
        }
        for (let i = 0; i < 8 * (Math.abs(dx) + Math.abs(dz)); i++) {
          body = stepThirdPersonPhysics(body, move, collider, 1 / (8 * THIRD_PERSON_WALK_SPEED), 5.5)
        }
        for (let i = 0; !body.grounded && i < 16; i++) {
          body = stepThirdPersonPhysics(body, { ...move, forward: false }, collider, 1 / 60, 5.5)
        }
        expect(body, next.id).toMatchObject({ x: next.x, z: next.z, grounded: true })
        expect(body.y, next.id).toBeCloseTo(next.y)
      }
    }
  })

  it('leads the pilgrim to water or shelter and back under normal waypoint navigation', () => {
    const tang = world.entities.find(e => e.id === E.tang)!
    for (const route of routes) {
      const start = route[0]
      let state: WorldState = {
        ...world, paused: false, entities: [{ ...tang,
          transform: { ...tang.transform, x: start.x, y: start.y, z: start.z },
        }],
      }
      for (const point of [...route.slice(1), ...route.slice(0, -1).reverse()]) {
        const target = { kind: 'waypoint' as const, id: `point:${point.x},${point.y},${point.z}` }
        state = { ...state, entities: [{ ...state.entities[0], activeCommand: { type: 'move', target } }] }
        for (let i = 0; i < 220 && state.entities[0].activeCommand; i++) {
          state = stepWorldSimulation(state, bricks, .1, structures, { suspendAutomaticControllers: true })
        }
        const { transform, navigation } = state.entities[0]
        expect(navigation.status, point.id).toBe('idle')
        expect(transform.y, point.id).toBeCloseTo(point.y)
        expect(Math.hypot(point.x - transform.x, point.z - transform.z), point.id).toBeLessThan(.36)
      }
    }
  }, 15_000)

  it('lifts only the occupied shelter in overhead view, leaving the bridge open to the sky', () => {
    const player = world.entities.find(e => e.controller === 'player')!
    for (const anchor of anchors) {
      const pose = { ...player.transform, x: anchor.x, z: anchor.z }
      const here = { entities: [{ ...player, transform: pose }], hiddenTargets: [] }
      const roof = anchor.id === 'xy-refuge-inn' ? 'tea' : anchor.id === 'xy-refuge-market' ? 'market' : ''
      const expected = structures.find(s => s.id === 'struct-xy-refuge-' + roof)?.roofBrickIds ?? []
      expect(getAutoHiddenRoofBrickIds(structures, bricks, here)).toEqual(expected)
      expect(getAutoHiddenRoofBrickIds(structures, bricks, here, player.id)).toEqual([])
    }
  })
})
