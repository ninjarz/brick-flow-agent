import { beforeAll, describe, expect, it } from 'vitest'
import { getAutoHiddenRoofBrickIds } from '../lib/brickArchitecture'
import { getBlockingBuildPlanIssues, getBrickBounds, validateBuildPlanBasics, validateBuildPlanStructural } from '../lib/planUtils'
import { prepareAnalysisGeometry } from '../lib/prepareAnalysisGeometry'
import { createSceneRouteValidator } from '../lib/sceneArchitectureRoutes'
import { createThirdPersonCollider, stepThirdPersonPhysics, THIRD_PERSON_WALK_SPEED } from '../lib/thirdPersonPhysics'
import { createWorldObstacleIndex, queryWorldObstacleBounds } from '../lib/worldObstacleIndex'
import { startWorldScenario } from '../lib/worldScenarioImport'
import type { PlacedBrick } from '../types/bricks'
import { brickById } from './basicBricks'
import { LONG_ROAD_ID } from './journeyWestLongRoad'
import { createJourneyWestScenario, JOURNEY_WEST_ENTITY_IDS as E } from './worldScenarioJourneyWest'
import { createDefaultWorldScenario } from './worldScenarios'

// Comparable, conservative walkable-area proxy: authored plate centres only,
// a two-stud-wide body with 5.5 studs of headroom, one plate per step,
// flood-filled from the actual assembly point. No void, water or roof tiles.
function accessibleFloor(pieces: PlacedBrick[], scene: PlacedBrick[]) {
  const index = createWorldObstacleIndex(scene)
  const floor = new Map<string, number>()
  for (const p of pieces) {
    if (!p.brickId.startsWith('plate-') || p.color === 'blue' || p.color === 'cyan') continue
    const box = getBrickBounds(p)!
    if (box.maxY > 2.001) continue
    for (let x = box.minX; x < box.maxX; x++) for (let z = box.minZ; z < box.maxZ; z++) {
      const key = x + ':' + z
      const blocked = queryWorldObstacleBounds(index, { minX: x - .5, maxX: x + 1.5, minZ: z - .5, maxZ: z + 1.5 })
        .some(q => q.minX < x + 1.5 && q.maxX > x - .5 && q.minZ < z + 1.5 && q.maxZ > z - .5 &&
          q.maxY > box.maxY + .401 && q.minY < box.maxY + 5.5)
      if (!blocked) floor.set(key, Math.max(floor.get(key) ?? 0, box.maxY))
    }
  }
  const queue = [[42, -26]]
  const visited = new Set(['42:-26'])
  for (const [x, z] of queue) {
    const y = floor.get(x + ':' + z)!
    for (const [a, b] of [[x - 1, z], [x + 1, z], [x, z - 1], [x, z + 1]]) {
      const key = a + ':' + b
      if (!visited.has(key) && floor.has(key) && Math.abs(floor.get(key)! - y) < .401) {
        queue.push([a, b])
        visited.add(key)
      }
    }
  }
  return visited.size
}

describe('Long Road: ancient temple gate, main hall and eastern cloister', () => {
  const source = createDefaultWorldScenario('zh-CN', LONG_ROAD_ID)!
  const pieces = source.plan.bricks.filter(p => p.id.startsWith('xy-precinct-'))
  const indexed = new Set(pieces.map(p => p.id))
  const { plan, world } = startWorldScenario(source)!
  const monk = world.entities.find(p => p.autonomy.decisionKey === E.tang)!
  const dx = monk.transform.x - 42, dz = monk.transform.z + 24

  beforeAll(async () => {
    await prepareAnalysisGeometry([...new Set(pieces.map(p => p.brickId))].map(id => brickById.get(id)!), [])
  }, 30_000)

  it('leaves the original temple boundary, cast, and routes intact and expands usable ground with a bounded part budget', () => {
    const base = createJourneyWestScenario('zh-CN')
    const gate = 'struct-ancient-temple'
    const oldIds = new Set(base.plan.structures!.find(s => s.id === gate)!.brickIds)
    const old = base.plan.bricks.filter(p => oldIds.has(p.id))
    const extents = (bricks: PlacedBrick[]) => {
      const boxes = bricks.map(p => getBrickBounds(p)!)
      return [Math.min(...boxes.map(b => b.minX)), Math.max(...boxes.map(b => b.maxX)),
        Math.min(...boxes.map(b => b.minZ)), Math.max(...boxes.map(b => b.maxZ))]
    }
    const gateIds = new Set(source.plan.structures!.find(s => s.id === gate)!.brickIds)
    expect(extents(pieces.filter(p => gateIds.has(p.id)))).toEqual(extents(old))
    for (const role of base.world.entities.slice(0, 5)) {
      expect(source.world.entities.find(e => e.id === role.id)?.transform).toEqual(role.transform)
    }
    const before = accessibleFloor(old, base.plan.bricks)
    const after = accessibleFloor(pieces, source.plan.bricks)
    expect(before).toBeGreaterThan(600)
    expect(after).toBeGreaterThanOrEqual(before * 3.9)
    expect(pieces.length).toBeLessThan(old.length * 1.46)
    expect(validateBuildPlanBasics(source.plan)).toEqual([])
    const surroundings = source.plan.bricks.filter(p => indexed.has(p.id) || p.id.startsWith('xy-garden-'))
    expect(getBlockingBuildPlanIssues(validateBuildPlanStructural({ ...source.plan, bricks: surroundings }))).toEqual([])
  }, 15_000)

  it('walks the stair, old shortcut, east portal and cloister loop in both directions after import', () => {
    const check = createSceneRouteValidator(plan.bricks)
    const collider = createThirdPersonCollider(plan.bricks)
    const routes = [
      [[42, -12], [42, -26], [42, -35], [46, -35], [46, -88]],
      [[42, -35], [67, -35]],
      [[46, -81], [68, -81], [68, -91], [110, -91], [110, -68], [46, -68], [46, -81]],
    ]
    for (const path of routes) for (const route of [path, [...path].reverse()]) {
      const walk = check(route.map(([x, z], i) => ({ id: 'stop-' + i, x: x + dx, z: z + dz, y: z === -88 ? 1.6 : .4 })))
      expect(walk.failure).toBeUndefined()
      expect(walk.maxStepStuds).toBeLessThanOrEqual(.4)
      const [{ x, y, z }, ...stops] = walk.checkpoints
      for (const height of [4.8, 5.5]) {
        let body = { x, y, z, vy: 0, grounded: true, moving: false, rotationRadians: 0 }
        for (const stop of stops) {
          const input = {
            forward: true, backward: false, left: false, right: false, jump: false, sprint: false,
            cameraForwardX: Math.sign(stop.x - body.x), cameraForwardZ: Math.sign(stop.z - body.z),
          }
          const limit = 8 * (Math.abs(stop.x - body.x) + Math.abs(stop.z - body.z)) + 12
          for (let i = 0; i < limit && (stop.x !== body.x || stop.z !== body.z); i++) {
            body = stepThirdPersonPhysics(body, input, collider, 1 / (8 * THIRD_PERSON_WALK_SPEED), height)
            expect(body.y).toBeGreaterThan(.399)
          }
          expect(body, stop.id).toMatchObject({ x: stop.x, z: stop.z, grounded: true })
          expect(body.y).toBeCloseTo(stop.y)
        }
      }
    }
  }, 15_000)

  it('only peels the roof above the player, never the neighbouring gallery or the open bridge', () => {
    const actor = source.world.entities.find(e => e.id === E.wukong)!
    const roofAt = (x: number, z: number, firstPerson?: string) => getAutoHiddenRoofBrickIds(
      source.plan.structures, source.plan.bricks,
      { hiddenTargets: [], entities: [{ ...actor, transform: { ...actor.transform, x, z } }] }, firstPerson)
    expect(roofAt(46, -57)).toEqual([])
    for (const [x, z, id] of [[42, -24, 'struct-ancient-temple'], [46, -80, 'struct-xy-temple-hall'],
      [85, -91, 'struct-xy-temple-gallery'], [110, -83, 'struct-xy-temple-tea']] as const) {
      const roof = source.plan.structures!.find(s => s.id === id)!.roofBrickIds!
      expect(roof.length).toBeGreaterThan(20)
      expect(roofAt(x, z)).toEqual(roof)
      expect(roofAt(x, z, actor.id)).toEqual([])
    }
  })
})
