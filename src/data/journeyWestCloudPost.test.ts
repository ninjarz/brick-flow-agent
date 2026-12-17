import { beforeAll, describe, expect, it } from 'vitest'
import { getAutoHiddenRoofBrickIds } from '../lib/brickArchitecture'
import { createBuildGraph, getBlockingBuildPlanIssues, getBrickBounds, validateBuildPlan } from '../lib/planUtils'
import { prepareAnalysisGeometry } from '../lib/prepareAnalysisGeometry'
import { createSceneRouteValidator } from '../lib/sceneArchitectureRoutes'
import { createThirdPersonCollider, stepThirdPersonPhysics, THIRD_PERSON_WALK_SPEED } from '../lib/thirdPersonPhysics'
import { stepWorldSimulation } from '../lib/worldSimulation'
import type { WorldState } from '../types/world'
import { brickById, colorOpacity } from './basicBricks'
import { buildCloudPost } from './journeyWestCloudPost'
import { createJourneyWestScenario, JOURNEY_WEST_ENTITY_IDS as E } from './worldScenarioJourneyWest'

describe('White Cloud Post • two ways through the raised orchard', () => {
  const { bricks, structures, steps, routes, anchors } = buildCloudPost()
  const { plan, world } = createJourneyWestScenario()
  const parts = new Set(bricks.map(b => b.brickId))
  beforeAll(async () => {
    await prepareAnalysisGeometry([...parts].map(id => brickById.get(id)!), [])
  }, 30_000)

  it('uses stocked opaque moulds with grounded pieces, removable roofs and matching build steps', () => {
    const stock = new Set(plan.bricks.map(b => b.brickId))
    expect([...parts].filter(id => !stock.has(id))).toEqual([])
    expect(bricks.filter(b => colorOpacity[b.color] < 1)).toEqual([])
    expect(bricks.length).toBeLessThan(3000)
    expect(steps.flatMap(s => s.brickIds)).toEqual(bricks.map(b => b.id))
    expect(structures.flatMap(s => s.brickIds)).toEqual(bricks.map(b => b.id))
    const issues = getBlockingBuildPlanIssues(validateBuildPlan({ ...plan, bricks, structures, steps }))
    expect(issues.slice(0, 8)).toEqual([])
    expect(createBuildGraph(bricks).groundedIds.size).toBe(bricks.length)
    for (const s of structures.filter(s => s.roofBrickIds)) {
      const ids = new Set(s.roofBrickIds)
      expect(createBuildGraph(bricks.filter(b => ids.has(b.id))).components, s.name).toHaveLength(1)
    }
    const en = buildCloudPost(false)
    expect(en.bricks).toEqual(bricks)
    expect(en.structures.every((s, i) => s.name !== structures[i].name)).toBe(true)
  })

  it('keeps the road sockets level and separated from both neighbours', () => {
    expect(bricks.map(b => getBrickBounds(b)!).every(a =>
      a.minX >= -96 && a.maxX <= 0 && a.minZ >= -44 && a.maxZ <= 44)).toBe(true)
    const at = (id: string) => anchors.find(p => p.id === 'xy-cloud-' + id)
    expect(at('entry')).toMatchObject({ x: 0, y: .4, z: 0 })
    expect(at('exit')).toMatchObject({ x: -96, y: .4, z: 0 })
    expect(at('orchard')).toMatchObject({ x: -24, y: 4.4, z: -22 })
    expect(at('reading')).toMatchObject({ x: -36, y: 4.4, z: -30 })
    expect(at('rest')).toMatchObject({ x: -55, y: 4.4, z: -30 })
    expect(at('relay')).toMatchObject({ x: -67, y: .4, z: 16 })
    expect(at('shrine')).toMatchObject({ x: -72, y: 5.2, z: -32 })
    expect(anchors.every(a => routes.some(r => r.includes(a)))).toBe(true)
  })

  it('keeps a level lower road independent of the raised orchard and rooms', () => {
    const ground = structures.filter(s => ['road', 'gatehouse'].some(key => s.id === 'struct-xy-cloud-' + key))
    const ids = new Set(ground.flatMap(s => s.brickIds))
    const validate = createSceneRouteValidator(bricks.filter(b => ids.has(b.id)))
    for (const route of [routes[0], [...routes[0]].reverse()]) {
      const report = validate(route, { width: 3, height: 5.5 })
      expect(report.failure).toBeUndefined()
      expect(report.maxStepStuds).toBe(0)
      expect(report.minHeadroomStuds).toBeGreaterThanOrEqual(6.4)
    }
  })

  it('walks over every tread both ways without jumping or falling off the paving', () => {
    const validate = createSceneRouteValidator(bricks)
    const collider = createThirdPersonCollider(bricks)
    for (const route of routes) for (const path of [route, [...route].reverse()]) {
      const report = validate(path, { width: 3, height: 5.5 })
      expect(report.failure).toBeUndefined()
      expect(report.maxStepStuds).toBeLessThanOrEqual(.4)
      if (report.minHeadroomStuds !== null) expect(report.minHeadroomStuds).toBeGreaterThanOrEqual(6)
      const [{ x, y, z }, ...stops] = report.checkpoints
      for (const height of [4.8, 5.5]) {
        let body = { x, y, z, vy: 0, grounded: true, moving: false, rotationRadians: 0 }
        for (const next of stops) {
          const dx = next.x - body.x, dz = next.z - body.z
          const input = {
            forward: true, backward: false, left: false, right: false, jump: false, sprint: false,
            cameraForwardX: Math.sign(dx), cameraForwardZ: Math.sign(dz),
          }
          for (let i = 0; i < 8 * (Math.abs(dx) + Math.abs(dz)); i++) {
            body = stepThirdPersonPhysics(body, input, collider, 1 / (8 * THIRD_PERSON_WALK_SPEED), height)
            if (body.y < .399) throw new Error('Missing paving before ' + next.id)
          }
          for (let i = 0; !body.grounded && i < 16; i++) {
            body = stepThirdPersonPhysics(body, { ...input, forward: false }, collider, 1 / 60, height)
          }
          expect(body, next.id).toMatchObject({ x: next.x, z: next.z, grounded: true })
          expect(body.y, next.id).toBeCloseTo(next.y)
        }
      }
    }
  })

  it('navigates both routes and the shelter with the actual pilgrim controller, returning on foot', () => {
    const monk = world.entities.find(e => e.id === E.tang)!
    for (const [start, ...stops] of routes) {
      let state: WorldState = {
        ...world, paused: false, entities: [{ ...monk, transform: { ...monk.transform, x: start.x, y: start.y, z: start.z } }],
      }
      for (const p of [...stops, ...[start, ...stops.slice(0, -1)].reverse()]) {
        const target = { kind: 'waypoint' as const, id: 'point:' + [p.x, p.y, p.z].join(',') }
        state = { ...state, entities: [{ ...state.entities[0], activeCommand: { type: 'move', target } }] }
        for (let i = 0; i < 220 && state.entities[0].activeCommand; i++) {
          state = stepWorldSimulation(state, bricks, .1, structures, { suspendAutomaticControllers: true })
        }
        const { transform, navigation } = state.entities[0]
        expect(navigation.status, p.id).toBe('idle')
        expect(transform.y, p.id).toBeCloseTo(p.y)
        expect(Math.hypot(p.x - transform.x, p.z - transform.z), p.id).toBeLessThan(.36)
      }
    }
  }, 15_000)

  it('cuts away just the occupied roof from above, never in first person', () => {
    const player = world.entities.find(e => e.controller === 'player')!
    const roofs = new Map([['gate', 'gatehouse'], ['reading', 'reading-room'], ['rest', 'warming-room'], ['relay', 'relay-hall'], ['water', 'water-court']])
    for (const a of anchors) {
      const transform = { ...player.transform, x: a.x, y: a.y, z: a.z }
      const here = { entities: [{ ...player, transform }], hiddenTargets: [] }
      const key = roofs.get(a.id.slice('xy-cloud-'.length))
      const ids = structures.find(s => s.id === 'struct-xy-cloud-' + key)?.roofBrickIds ?? []
      expect(getAutoHiddenRoofBrickIds(structures, bricks, here), a.id).toEqual(ids)
      expect(getAutoHiddenRoofBrickIds(structures, bricks, here, player.id)).toEqual([])
    }
  })
})
