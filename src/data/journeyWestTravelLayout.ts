import { appendColdRidgeKeel } from './journeyWestLongRoadRidge'
import { ArchitectureBuilder, ARCH_BRICK_H as H } from '../lib/brickArchitecture'
import type { SceneCheckpoint } from '../lib/sceneArchitectureRoutes'
import type { BuildPlan } from '../types/bricks'
import {
  LONG_ROAD_APPROACHES, LONG_ROAD_EXTENSION_APPROACHES, LONG_ROAD_ORIGINS,
  type LongRoadDistrict,
} from './journeyWestLongRoad'

export type TravelSlot = keyof typeof LONG_ROAD_ORIGINS
const cuts: Record<TravelSlot, [TravelSlot | null, number, number]> = {
  market: [null, 24, 0], refuge: [null, -32, 0], canal: ['market', 0, 24],
  scriptorium: ['market', 0, -32], stoneMarket: ['refuge', -40, 0], highPass: ['stoneMarket', -48, 0],
  courierGarden: ['market', 32, 0], pilgrimageWetland: ['canal', 0, 32], sunsetGorge: ['highPass', -40, 0],
  reedFerry: ['pilgrimageWetland', 0, 40], cloudPost: ['sunsetGorge', -48, 0],
  lanternForest: ['courierGarden', 40, 0], terminus: ['cloudPost', -48, 0],
}
// Distinct silhouettes and surfaces mark successive stretches from a walking
// camera. A kilometre post belongs to grouping/authoring, not a story trigger.
const roadNames: Record<TravelSlot, [string, string]> = {
  market: ['茶亭下的黄石路', 'Ochre Road below the Tea Pavilion'], refuge: ['山泉歇脚道', 'Spring Rest Road'],
  canal: ['晨钟集南堤', 'South Levee of Bell Market'], scriptorium: ['北院青石径', 'North Court Stone Lane'],
  stoneMarket: ['送行石西道', 'Farewell Stone Road'], highPass: ['鼓楼出关道', 'Drum Tower Pass Road'],
  courierGarden: ['驿园外古道', 'Old Courier Road'], pilgrimageWetland: ['河埠芦堤', 'Reed Levee'],
  sunsetGorge: ['云门西坡道', 'Cloud Gate West Slope'], reedFerry: ['芦浜堤顶', 'Reed Ferry Bank'],
  cloudPost: ['峡口上驿道', 'Gorge Post Road'], lanternForest: ['驿园逐灯径', 'Lantern Way'],
  terminus: ['归山长道', 'Homeward Road'],
}

export function districtTravelOffset(slot: TravelSlot): { x: number; z: number } {
  const [parent, dx, dz] = cuts[slot]
  const p = parent ? districtTravelOffset(parent) : { x: slot === 'refuge' ? -32 : 0, z: 0 }
  return { x: p.x + dx, z: p.z + dz }
}
function translate(p: SceneCheckpoint, d: { x: number; z: number }) {
  return { ...p, x: p.x + d.x, z: p.z + d.z }
}
export function placedTravelDistrict(slot: TravelSlot, local: LongRoadDistrict) {
  // Story builders need routes/anchors only; never copy thousands of
  // transformed brick poses merely to obtain a handful of points.
  const origin = LONG_ROAD_ORIGINS[slot], delta = districtTravelOffset(slot)
  const offset = { x: origin.x + delta.x, z: origin.z + delta.z }
  return {
    anchors: local.anchors.map(p => translate(p, offset)),
    routes: local.routes.map(route => route.map(p => translate(p, offset)))
  }

}
export function travelApproach(slot: TravelSlot) {
  const old: readonly SceneCheckpoint[] = slot === 'market' || slot === 'refuge' ? LONG_ROAD_APPROACHES[slot] : LONG_ROAD_EXTENSION_APPROACHES[slot]
  const [parent] = cuts[slot], before = parent ? districtTravelOffset(parent) : { x: slot === 'refuge' ? -32 : 0, z: 0 }, after = districtTravelOffset(slot)
  return [...old.slice(0, -1).map(p => translate(p, before)), translate({ ...old[old.length - 2], id: slot + '-far-seam' }, after), translate(old[old.length - 1], after)]
}
export function mountTravelIntervals(plan: BuildPlan, districts: Record<TravelSlot, LongRoadDistrict>, zh: boolean) {
  const offsets = new Map<string, { x: number; z: number }>()
  for (const slot of Object.keys(cuts) as TravelSlot[]) {
    const delta = districtTravelOffset(slot)
    for (const b of districts[slot].bricks) offsets.set(b.id, delta)
  }
  plan.bricks = plan.bricks.map(b => {
    const d = offsets.get(b.id)
    return d ? { ...b, pose: { ...b.pose, xStud: b.pose.xStud + d.x, zStud: b.pose.zStud + d.z } } : b
  })
  for (const slot of Object.keys(cuts) as TravelSlot[]) {
    const road = new ArchitectureBuilder('xy-road-interval-' + slot)
    const route = travelApproach(slot), a = route[route.length - 3], b = route[route.length - 2], alongX = a.x !== b.x
    const length = Math.abs(a.x - b.x) + Math.abs(a.z - b.z)
    for (let t = 0; t < length; t += 8) {
      const x = alongX ? Math.min(a.x, b.x) + t : a.x - 3, z = alongX ? a.z - 3 : Math.min(a.z, b.z) + t
      if (t % 24 === 8) {
        road.place('plate-6x8', 'gray', x, 0, z, alongX ? 0 : 1)
      } else {
        // Ochre center course; two narrow verge courses break up the plane.
        for (let band = 0; band < 3; band++) road.place('plate-2x8',
          band === 1 ? 'tan' : t % 16 === 0 ? 'gray' : 'tan', x + (alongX ? 0 : band * 2), 0, z + (alongX ? band * 2 : 0), alongX ? 0 : 1)
      }
      if (t % 24 === 8) {
        const mx = alongX ? x + 2 : x - 3, mz = alongX ? z - 3 : z + 2
        road.place('brick-2x2', 'gray', mx, 0, mz)
        road.place('plate-2x2', 'tan', mx, H, mz)
        road.place('slope-2x2', 'dark-gray', mx, H + .4, mz, alongX ? 0 : 1)
      }
    }
    const id = 'struct-xy-road-interval-' + slot, name = roadNames[slot][zh ? 0 : 1], brickIds = road.bricks.map(b => b.id)
    plan.bricks.push(...road.bricks); (plan.structures ??= []).push({ id, name, description: name, brickIds })
    plan.steps.push({ id: 'step-' + id, title: name, description: zh ? '铺设区间路面并放置路标。' : 'Lay the road and its waystones.', brickIds })
  }
  const ridge = new ArchitectureBuilder('xy-interval-divide')
  let northEdge = Infinity, ridgeSeam = Infinity
  for (const part of plan.bricks) {
    northEdge = Math.min(northEdge, part.pose.zStud)
    if (part.id.startsWith('xy-north-divide-')) ridgeSeam = Math.min(ridgeSeam, part.pose.zStud)
  }
  if (!Number.isFinite(ridgeSeam)) throw new Error('Expanded Long Road is missing its north divide')
  appendColdRidgeKeel(ridge, longRoadCoreX(-10), northEdge, ridgeSeam)
  for (let z = 176; z < 272; z += 4) for (let n = 0; n < 6; n++) ridge.place('brick-2x4', n < 3 ? 'black' : 'dark-gray', -41, n * H, z, 1)
  const id = 'struct-xy-interval-divide', name = zh ? '远道山脊' : 'Far-road divide', brickIds = ridge.bricks.map(b => b.id)
  plan.bricks.push(...ridge.bricks); (plan.structures ??= []).push({ id, name, description: name, brickIds })
  plan.steps.push({ id: 'step-' + id, title: name, description: name, brickIds })
}

/** Only the expanded catalogue cuts this line. The compact fixtures keep their coordinates. */
export const longRoadCoreX = (x: number) => x < 28 ? x - 32 : x
