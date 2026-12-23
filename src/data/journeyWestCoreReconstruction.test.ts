import { describe, expect, it } from 'vitest'
import { getBrickBounds } from '../lib/planUtils'
import { createSceneRouteValidator } from '../lib/sceneArchitectureRoutes'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { LONG_ROAD_ID } from './journeyWestLongRoad'
import { createDefaultWorldScenario } from './worldScenarios'

describe('Long Road full-size rooms in the actual catalogue', () => {
  const asset = createDefaultWorldScenario('en-US', LONG_ROAD_ID)!
  const imported = startWorldScenario(asset)!
  const sourceMonk = asset.world.entities.find(p => p.id === 'xy-tang') ?? asset.world.entities[0]
  const monk = imported.world.entities.find(p => p.autonomy.decisionKey === sourceMonk.id)!
  const dx = monk.transform.x-sourceMonk.transform.x, dz = monk.transform.z-sourceMonk.transform.z
  const walk = createSceneRouteValidator(imported.plan.bricks)
  const groups = new Map(asset.plan.structures!.map(g => [g.id, g]))
  const parts = new Map(asset.plan.bricks.map(p => [p.id, p]))
  it.each([
    ['struct-xy-temple-hall',42,40.8], ['struct-xy-temple-gallery',18,23.2],
    ['struct-xy-temple-tea',42,29.2], ['struct-xy-atlas-script-library',24,39.2],
    ['struct-xy-atlas-market-bell',18,34.4],
  ] as const)('%s has authored depth and silhouette rather than scaled studs', (id, depth, height) => {
    const boxes = groups.get(id)!.brickIds.map(k => getBrickBounds(parts.get(k)!)!)
    expect(Math.max(...boxes.map(b=>b.maxZ))-Math.min(...boxes.map(b=>b.minZ))).toBeGreaterThanOrEqual(depth-.001)
    expect(Math.max(...boxes.map(b=>b.maxY))).toBeCloseTo(height, 1)
  })
  it.each([
    ['behind the altar into the tea court', [[68,-90],[68,-98],[110,-98],[110,-88]], .4],
    ['upper orchard path', [[114,-6],[118,-6],[118,19],[112,19]], .4],
  ] as const)('walks %s in both directions after import', (_name, path, y) => {
    for (const sequence of [path, [...path].reverse()]) {
      const stops = sequence.map(([x,z],i) => ({id:String(i), x:x+dx, z:z+dz,...(!i?{y}:{})}))
      const report = walk(stops, {width:2,height:5.5})
      expect(report.failure).toBeUndefined()
      expect(report.maxStepStuds).toBeLessThanOrEqual(.4)
    }
  })
})
