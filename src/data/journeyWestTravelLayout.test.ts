import { expect, it } from 'vitest'
import { createSceneRouteValidator } from '../lib/sceneArchitectureRoutes'
import { LONG_ROAD_ID, LONG_ROAD_ORIGINS } from './journeyWestLongRoad'
import { travelApproach, type TravelSlot } from './journeyWestTravelLayout'
import { createDefaultWorldScenario } from './worldScenarios'

it('keeps all thirteen extended catalogue roads paved in both directions, at party width', () => {
  const plan = createDefaultWorldScenario('zh-CN', LONG_ROAD_ID)!.plan
  const validate = createSceneRouteValidator(plan.bricks)
  let length = 0
  for (const slot of Object.keys(LONG_ROAD_ORIGINS) as TravelSlot[]) {
    const route = travelApproach(slot), a = route[route.length - 3], b = route[route.length - 2]
    length += Math.abs(a.x - b.x) + Math.abs(a.z - b.z)
    // The whole path across the seam, including the landing inside each district.
    for (const points of [route.slice(-3), route.slice(-3).reverse()]) {
      const report = validate(points, { width: 3, height: 5.5 })
      expect(report.valid, slot + ': ' + JSON.stringify(report.failure)).toBe(true)
    }
  }
  expect(length).toBe(480)
  // Cross the new gaps, not just their bounding boxes. Imported action targets
  // and NPCs must remain in the moved cave rather than at the old coordinates.
  for (const [name, a, b] of [
    ['west road', [-12, 0], [28, 0]], ['pine glade', [-6, 16], [36, 16]],
    ['Bowl Cave path', [40, 14], [40, 52]], ['blue lamp path', [58, 38], [58, 74]],
    ['Cuiyun approach', [-20, 9], [-20, 39]],
  ] as const) {
    const path = [a, b].map(([x, z]) => ({ id: name, x, y: .4, z }))
    for (const points of [path, [...path].reverse()]) {
      const report = validate(points, { width: 3, height: 5.5 })
      expect(report.valid, name + ': ' + JSON.stringify(report.failure)).toBe(true)
    }
  }
  const source = createDefaultWorldScenario('zh-CN', LONG_ROAD_ID)!
  const resident = (id: string) => source.world.entities.find(e => e.id === id)!.transform
  expect(resident('xy-yellow-robe')).toMatchObject({ x: 40, z: 56 })
  expect(resident('xy-huaguo-monkey')).toMatchObject({ x: -26, z: -124 })
  const rescue = source.additionalScenarios!.find(s => s.graph.nodes.some(n => n.id === 'xy-return-start'))!.graph
  const flight = (id: string) => {
    const n = rescue.nodes.find(n => n.id === id)
    if (n?.kind !== 'action' || n.action.type !== 'teleport') throw Error('Missing return flight ' + id)
    return n.action
  }
  expect(flight('xy-s3-2-act-3').target).toEqual({ kind: 'waypoint', id: 'point:-10,0,0' })
  expect(flight('xy-s3-2-act-3-cave').target).toEqual({ kind: 'waypoint', id: 'point:40,0.4,40' })
  expect(flight('xy-s3-2-act-3-cave').animation).toEqual(flight('xy-s3-2-act-3').animation)
  for (const n of rescue.nodes.filter(n => n.id.endsWith('-cave') && n.id.startsWith('xy-s3-2'))) {
    const original = n.id.slice(0, -5)
    const dest = (id: string) => rescue.edges.filter(e => e.from.nodeId === id)
      .map(e => [e.from.port, e.to.replace(/-cave$/, '')])
    expect(dest(n.id), n.id).toEqual(dest(original))
  }

}, 30000)

it('does not bury road slabs under either neighbouring assembly', async () => {
  const { getBrickBounds } = await import('../lib/planUtils')
  const { createWorldObstacleIndex, queryWorldObstacleBounds } = await import('../lib/worldObstacleIndex')
  const plan = createDefaultWorldScenario('en-US', LONG_ROAD_ID)!.plan
  const idx = createWorldObstacleIndex(plan.bricks)
  const hits = new Set<string>()
  for (const b of plan.bricks) {
    if (!/^xy-(core-interval|road-interval|interval-divide)/.test(b.id)) continue
    const a = getBrickBounds(b)!
    for (const q of queryWorldObstacleBounds(idx, a)) if (q.brickId !== b.id
      && Math.min(q.maxX, a.maxX) - Math.max(q.minX, a.minX) > 0.001
      && Math.min(q.maxY, a.maxY) - Math.max(q.minY, a.minY) > 0.001
      && Math.min(q.maxZ, a.maxZ) - Math.max(q.minZ, a.minZ) > 0.001) hits.add(b.id + ' @ ' + q.brickId)
  }
  expect([...hits]).toEqual([])
}, 30000)
