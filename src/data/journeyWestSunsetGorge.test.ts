import { beforeAll, describe, expect, it } from 'vitest'
import { getAutoHiddenRoofBrickIds } from '../lib/brickArchitecture'
import { createBuildGraph, getBrickBounds } from '../lib/planUtils'
import { prepareAnalysisGeometry } from '../lib/prepareAnalysisGeometry'
import { createSceneRouteValidator } from '../lib/sceneArchitectureRoutes'
import { createThirdPersonCollider, stepThirdPersonPhysics, THIRD_PERSON_WALK_SPEED } from '../lib/thirdPersonPhysics'
import { brickById } from './basicBricks'
import { buildSunsetGorge } from './journeyWestSunsetGorge'
import { issueWorldEntityCommand } from '../lib/worldEntity'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import type { WorldState } from '../types/world'
import { createJourneyWestScenario, JOURNEY_WEST_ENTITY_IDS as E } from './worldScenarioJourneyWest'

describe('Sunset Gorge beyond High Pass', () => {
  const { bricks, structures, steps, anchors, routes } = buildSunsetGorge()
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
    expect(anchors[0]).toMatchObject({ id: 'xy-atlas-sunset-east', x: 0, y: .4, z: 0 })
    expect(new Set(anchors.map(p => p.id)).size).toBe(anchors.length)
    const base = new Set(plan.bricks.map(b => b.brickId))
    expect(moulds.filter(id => !base.has(id))).toEqual([])
    const bounds = bricks.map(b => getBrickBounds(b)!)
    expect(bounds.every(p => p.minX >= -94 && p.maxX <= 0 && p.minZ >= -43 && p.maxZ <= 43 && p.minY >= 0)).toBe(true)
    const en = buildSunsetGorge(false)
    expect(en.bricks).toEqual(bricks)
    expect(en.structures.map(s => s.id)).toEqual(structures.map(s => s.id))
    expect(en.structures.every((s, i) => s.name !== structures[i].name)).toBe(true)
  })

  it('grounds the chimes, rock ledges, bridge, stream and furnishings', () => {
    const graph = createBuildGraph(bricks)
    expect(bricks.filter(b => !graph.groundedIds.has(b.id))).toEqual([])
  })

  it('cuts away only the occupied room and keeps every roof in first/third person', () => {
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

  it('keeps separate timber and cliff silhouettes without changing the lodge schedule', () => {
    const near = structures.find(s => s.id.endsWith('-tea'))!
    const lodge = structures.find(s => s.id.endsWith('-hostel'))!
    expect(near.brickIds).toHaveLength(288)
    expect(lodge.brickIds).toHaveLength(343)
    // The tea update must not renumber references belonging to the lodge.
    expect(lodge.brickIds[0]).toBe('xy-atlas-sunset-969')
    const byId = new Map(bricks.map(b => [b.id, b]))
    const teaOnly = near.brickIds.map(id => byId.get(id)!)
    const lodgeOnly = lodge.brickIds.map(id => byId.get(id)!)
    // The low shelf does not obscure the loggia from the waterfall.
    const westFace = teaOnly.map(p => getBrickBounds(p)!).filter(p =>
      p.minX < -29 && p.maxX > -32 && p.minY < 5.5 && p.maxY > 5 && p.minZ < -23 && p.maxZ > -24)
    expect(westFace).toEqual([])
    expect(Math.max(...teaOnly.map(b => getBrickBounds(b)!.maxY))).toBeLessThan(
      Math.max(...lodgeOnly.map(b => getBrickBounds(b)!.maxY)),
    )
  })

  it('walks both crossings, both lodges, the weather station and the river paths without jumping', () => {
    const validate = createSceneRouteValidator(bricks)
    const collider = createThirdPersonCollider(bricks)
    const dt = 1 / (8 * THIRD_PERSON_WALK_SPEED)
    expect(routes).toHaveLength(7)
    for (const [index, path] of routes.entries()) {
      for (const route of [path, [...path].reverse()]) {
        const report = validate(route, { width: index === 0 ? 6 : 2, height: 5.5 })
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

  it('guides the slower escort from the east mouth over the creek to the western road', () => {
    const monk = world.entities.find(e => e.id === E.tang)!
    const options = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false }
    const { x, y, z } = anchors[0]
    let state: WorldState = {
      ...world, paused: false, scenarios: [],
      entities: [{ ...monk, transform: { ...monk.transform, x, y, z } }],
    }
    for (const key of ['tea-fork', 'ford', 'foot', 'stars', 'bridge', 'weather', 'tea-fork', 'ford', 'tea-fork', 'weather', 'tea-fork', 'ford', 'west']) {
      const dest = anchors.find(a => a.id === 'xy-atlas-sunset-' + key)!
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
