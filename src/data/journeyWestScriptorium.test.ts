import { beforeAll, describe, expect, it } from 'vitest'
import { getAutoHiddenRoofBrickIds } from '../lib/brickArchitecture'
import { createBuildGraph, getBrickBounds } from '../lib/planUtils'
import { prepareAnalysisGeometry } from '../lib/prepareAnalysisGeometry'
import { createSceneRouteValidator } from '../lib/sceneArchitectureRoutes'
import { createThirdPersonCollider, stepThirdPersonPhysics, THIRD_PERSON_WALK_SPEED } from '../lib/thirdPersonPhysics'
import { brickById } from './basicBricks'
import { buildScriptorium } from './journeyWestScriptorium'
import { issueWorldEntityCommand } from '../lib/worldEntity'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import type { WorldState } from '../types/world'
import { createJourneyWestScenario, JOURNEY_WEST_ENTITY_IDS as E } from './worldScenarioJourneyWest'

describe('Book court north of Bell Market', () => {
  const { bricks, structures, steps, anchors, routes } = buildScriptorium()
  const { plan, world } = createJourneyWestScenario()
  const moulds = [...new Set(bricks.map(b => b.brickId))]
  beforeAll(async () => {
    await prepareAnalysisGeometry(moulds.map(id => brickById.get(id)!), [])
  }, 30_000)

  it('fits the plot, uses only loaded moulds and assigns each part exactly once in both locales', () => {
    const ids = bricks.map(b => b.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(structures.flatMap(s => s.brickIds)).toEqual(ids)
    expect(steps.flatMap(s => s.brickIds)).toEqual(ids)
    expect(anchors[0]).toMatchObject({ id: 'xy-atlas-script-south', x: 0, y: .4, z: 0 })
    expect(new Set(anchors.map(p => p.id)).size).toBe(anchors.length)
    const base = new Set(plan.bricks.map(b => b.brickId))
    expect(moulds.filter(id => !base.has(id))).toEqual([])
    const bounds = bricks.map(b => getBrickBounds(b)!)
    expect(bounds.every(p => p.minX >= -40 && p.maxX <= 40 && p.minZ >= -51 && p.maxZ <= 0 && p.minY >= 0)).toBe(true)
    const en = buildScriptorium(false)
    expect(en.bricks).toEqual(bricks)
    expect(en.structures.map(s => s.id)).toEqual(structures.map(s => s.id))
    expect(en.structures.every((s, i) => s.name !== structures[i].name)).toBe(true)
  })

  it('can walk from the old reading aisle to the new north stacks and back', () => {
    const check = createSceneRouteValidator(bricks)
    const aisle = [{ id: 'reading', x: 0, z: -35, y: 2.4 }, { id: 'stacks', x: 0, z: -45, y: 2.4 }]
    for (const path of [aisle, [...aisle].reverse()]) expect(check(path, { width: 3, height: 6 }).failure).toBeUndefined()
  })

  it('supports even the hanging pieces, desk furniture and ridge caps', () => {
    const graph = createBuildGraph(bricks)
    expect(bricks.filter(b => !graph.groundedIds.has(b.id))).toEqual([])
  })

  it('cuts away just the room entered, never the meeting court, and keeps roofs in first/third person', () => {
    const hero = world.entities.find(e => e.controller === 'player')!
    const byId = new Map(bricks.map(b => [b.id, b]))
    for (const room of structures.filter(s => s.roofBrickIds)) {
      const roof = room.roofBrickIds!.map(id => byId.get(id)!)
      expect(createBuildGraph(roof).components, room.id).toHaveLength(1)
    }
    for (const { id, x, z } of anchors) {
      const scene = { hiddenTargets: [], entities: [{ ...hero, transform: { ...hero.transform, x, z } }] }
      const expected = structures.find(s => s.id === 'struct-' + id)?.roofBrickIds ?? []
      expect(getAutoHiddenRoofBrickIds(structures, bricks, scene), id).toEqual(expected)
      expect(getAutoHiddenRoofBrickIds(structures, bricks, scene, hero.id)).toEqual([])
    }
  })

  it('walks both archive stair loops, side passages and delivery yards in both directions without jumping', () => {
    const validate = createSceneRouteValidator(bricks)
    const collider = createThirdPersonCollider(bricks)
    const dt = 1 / (8 * THIRD_PERSON_WALK_SPEED)
    expect(routes).toHaveLength(8)
    for (const [index, path] of routes.entries()) {
      for (const route of [path, [...path].reverse()]) {
        const report = validate(route, { width: index < 2 ? 6 : 2, height: 5.5 })
        expect(report.failure, route[0].id).toBeUndefined()
        expect(report.maxStepStuds).toBeLessThanOrEqual(.4)
        const [{ x, y, z }, ...stops] = report.checkpoints
        let body = { x, y, z, vy: 0, grounded: true, moving: false, rotationRadians: 0 }
        for (const stop of stops) {
          const dx = stop.x - body.x, dz = stop.z - body.z
          const input = {
            forward: true, backward: false, left: false, right: false, sprint: false, jump: false,
            cameraForwardX: Math.sign(dx), cameraForwardZ: Math.sign(dz),
          }
          const frames = 8 * (Math.abs(dx) + Math.abs(dz))
          for (let frame = 0; frame < frames; frame++) {
            body = stepThirdPersonPhysics(body, input, collider, dt, 5.5)
          }
          expect(body, stop.id).toMatchObject({ x: stop.x, z: stop.z, grounded: true })
          expect(body.y, stop.id).toBeCloseTo(stop.y)
        }
      }
    }
  })

  it('guides the slower escort to each story destination without resetting between legs', () => {
    const monk = world.entities.find(e => e.id === E.tang)!
    const options = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false }
    const { x, y, z } = anchors[0]
    let state: WorldState = {
      ...world, paused: false, scenarios: [],
      entities: [{ ...monk, transform: { ...monk.transform, x, y, z } }],
    }
    for (const key of ['ink', 'press', 'ink', 'stage', 'library', 'ink']) {
      const dest = anchors.find(a => a.id === 'xy-atlas-script-' + key)!
      const issued = issueWorldEntityCommand(state, monk.id, {
        type: 'move', target: { kind: 'waypoint', id: `point:${dest.x},${dest.y},${dest.z}` },
      }, () => true, 'replace')
      expect(issued.ok).toBe(true)
      state = advanceWorldSimulationSteps(issued.world, { bricks, structures }, 360, options)
      const pos = state.entities[0].transform
      expect(Math.hypot(pos.x - dest.x, pos.z - dest.z), key).toBeLessThan(.5)
      expect(pos.y, key).toBeCloseTo(dest.y)
      expect(state.teleportCue).toBeUndefined()
    }
  })
})
