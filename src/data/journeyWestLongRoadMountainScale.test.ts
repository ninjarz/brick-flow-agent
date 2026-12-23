import { JOURNEY_WEST_BAIHU_ROUTE } from './journeyWestBaihuRidge'
import { JOURNEY_WEST_HUAGUO_GALLERY } from './journeyWestHuaguo'
import { JOURNEY_WEST_FIRE_ROUTE } from './journeyWestFirePass'
import { longRoadCoreX } from './journeyWestTravelLayout'
import { createSceneRouteValidator } from '../lib/sceneArchitectureRoutes'
import { describe, expect, it } from 'vitest'
import { getBrickBounds } from '../lib/planUtils'
import { createDefaultWorldScenario } from './worldScenarios'
import { createWorldObstacleIndex, queryWorldObstacleBounds } from '../lib/worldObstacleIndex'
import { LONG_ROAD_ID } from './journeyWestLongRoad'

describe('mountains at player scale on the mounted Long Road', () => {
  const { plan } = createDefaultWorldScenario('zh-CN', LONG_ROAD_ID)!
  const byId = new Map(plan.bricks.map(p => [p.id, p]))
  function measure(id: string) {
    const g = plan.structures!.find(x => x.id === id)!
    const boxes = g.brickIds.map(i => getBrickBounds(byId.get(i)!)!)
    return {
      height: Math.max(...boxes.map(b=>b.maxY))-Math.min(...boxes.map(b=>b.minY)),
      depth: Math.max(...boxes.map(b=>b.maxZ))-Math.min(...boxes.map(b=>b.minZ)),
    }
  }
  it('keeps new masonry clear of the old plan and surrounding structures', () => {
    const index = createWorldObstacleIndex(plan.bricks)
    const fresh = /^(xy-long-road-struct-|xy-moyun-clerestory-|xy-moyun-mouth-|xy-jade-rib-extension-|xy-rain-expanded-|xy-meru-ascent-expanded-)/
    const near = index.bounds.filter(b => fresh.test(b.brickId ?? ''))
    const mouthAndGarden = plan.bricks.filter(b => /^(xy-moyun-mouth-|xy-rain-expanded-)/.test(b.id))
    expect(mouthAndGarden.filter(p => p.color === 'red').map(p=>p.id)).toEqual([])
    expect(near.length).toBeGreaterThan(250)
    const bad: string[] = []
    for (const a of near) {
      const other = queryWorldObstacleBounds(index,a).find(b => b.brickId !== a.brickId &&
        a.minX < b.maxX-.001 && a.maxX > b.minX+.001 && a.minZ < b.maxZ-.001 && a.maxZ > b.minZ+.001 &&
        a.minY < b.maxY-.001 && a.maxY > b.minY+.001)
      if (other && bad.length < 8) bad.push(a.brickId + ':' + other.brickId)
    }
    expect(bad).toEqual([])
  })
  it('keeps the inn, grotto and gated fire pass traversable at their final placed coordinates', () => {
    const route = (points: readonly { x:number; y:number; z:number; id:string }[], dz=0) =>
      points.map(p=>({...p,x:longRoadCoreX(p.x),z:p.z+dz}))
    const walk = createSceneRouteValidator(plan.bricks)
    const wall = new Set(plan.structures!.find(s=>s.id==='struct-fire-wall')!.brickIds)
    const open = createSceneRouteValidator(plan.bricks.filter(p=>!wall.has(p.id)))
    for (const [validate,points] of [
      [walk,route(JOURNEY_WEST_BAIHU_ROUTE)],
      [walk,route(JOURNEY_WEST_HUAGUO_GALLERY,-96)],
      [open,route(JOURNEY_WEST_FIRE_ROUTE)],
    ] as const) for (const direction of [points,[...points].reverse()]) {
      const result = validate(direction, { height:5.5 })
      expect(result.failure, JSON.stringify(result.failure)).toBeUndefined()
    }
    expect(wall.has(walk(route(JOURNEY_WEST_FIRE_ROUTE)).failure?.brickId ?? '')).toBe(true)
  })
  it('gives traversable interiors and landscape separate scales', () => {
    for (const [id, high] of [
      ['struct-baihu-ridge',20], ['struct-huaguo-mountain',39], ['struct-moyun-cave',25],
      ['struct-xy-meru-ascent',80], ['struct-xy-jade-vault',31],
      ['struct-flaming-mountain-north',34], ['struct-flaming-mountain-south',35],
    ] as const) expect(measure(id).height, id).toBeGreaterThan(high)
    expect(measure('struct-xy-cuiyun-rain-court').depth).toBeCloseTo(34)
  })
})
