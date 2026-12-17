import { describe, expect, it } from 'vitest'
import { ArchitectureBuilder } from '../lib/brickArchitecture'
import { validateBuildPlanBasics } from '../lib/planUtils'
import { createSceneRouteValidator } from '../lib/sceneArchitectureRoutes'
import { startWorldScenario } from '../lib/worldScenarioImport'
import {
  createJourneyWestLongRoadScenario, LONG_ROAD_EXTENSION_APPROACHES, placeLongRoadDistrict,
  type LongRoadDistrict,
} from './journeyWestLongRoad'
import { buildCanalDistrict } from './journeyWestCanalDistrict'
import { buildCourierGarden } from './journeyWestCourierGarden'
import { buildPilgrimageWetland } from './journeyWestPilgrimageWetland'
import { buildSunsetGorge } from './journeyWestSunsetGorge'
import { buildHighPass } from './journeyWestHighPass'
import { buildStoneMarket } from './journeyWestStoneMarket'
import { buildPilgrimMarket } from './journeyWestPilgrimMarket'
import { buildJourneyWestRefuge } from './journeyWestRefuge'

type FirstSpur = 'canal' | 'scriptorium' | 'stoneMarket'

// Independent test gates at the three sockets. Each gate carries a real roof
// and an apron; omission of a parent cannot be disguised by empty y=0 ground.
function gate(slot: FirstSpur): LongRoadDistrict {
  const b = new ArchitectureBuilder('gate-' + slot)
  const west = slot === 'stoneMarket'
  const x = -4
  const z = west ? -4 : slot === 'canal' ? 0 : -4
  b.place('plate-4x8', 'tan', x, 0, z, west ? 1 : 0)
  for (const offset of [0, 6]) b.pillar({
    x: x + (west ? 1 : offset), z: z + (west ? offset : 1), y0: .4, courses: 5, color: 'brown',
  })
  b.place('plate-2x8', 'gray', x + (west ? 1 : 0), 6.4, z + (west ? 0 : 1), west ? 1 : 0, { tag: 'roof' })
  const brickIds = b.bricks.map(piece => piece.id)
  const anchors = [
    { id: slot + '-seam', x: 0, y: .4, z: 0 },
    { id: slot + '-inside', x: west ? -2 : 0, y: .4, z: west ? 0 : slot === 'canal' ? 2 : -2 },
  ]
  return {
    bricks: b.bricks, anchors, routes: [anchors],
    structures: [{ id: slot, name: slot, description: slot, brickIds, roofBrickIds: b.getRoofBrickIds() }],
    steps: [{ id: 'step-' + slot, title: slot, description: slot, brickIds }],
  }
}

describe('Optional Long Road spurs', () => {
  const market = buildPilgrimMarket()
  const refuge = buildJourneyWestRefuge()
  const gates = { canal: gate('canal'), scriptorium: gate('scriptorium'), stoneMarket: gate('stoneMarket') }
  const slots = Object.keys(gates) as FirstSpur[]
  const parents = { market: () => market, refuge: () => refuge }

  it('rejects orphaned spurs, an unrouted parent exit and an unrouted landing', () => {
    for (const slot of slots) {
      expect(() => createJourneyWestLongRoadScenario('zh-CN', { [slot]: () => gates[slot] })).toThrow(/requires/)
    }
    expect(() => createJourneyWestLongRoadScenario('zh-CN', {
      market: () => ({ ...market, routes: market.routes.slice(0, 1) }), canal: () => gates.canal,
    })).toThrow(/market.*south/)
    expect(() => createJourneyWestLongRoadScenario('en-US', {
      ...parents, stoneMarket: () => ({ ...gates.stoneMarket, routes: [] }),
    })).toThrow(/routed entry/)
  })

  it('keeps the old pilot intact, remaps cutaways, and joins both sides on real stone', () => {
    const pilot = createJourneyWestLongRoadScenario('zh-CN', parents)
    const extended = createJourneyWestLongRoadScenario('zh-CN', {
      stoneMarket: () => gates.stoneMarket, scriptorium: () => gates.scriptorium, canal: () => gates.canal, ...parents,
    })
    expect(validateBuildPlanBasics(extended.plan)).toEqual([])
    expect(extended.plan.bricks.slice(0, pilot.plan.bricks.length)).toEqual(pilot.plan.bricks)
    const result = startWorldScenario(extended)!
    const { plan, importedBrickIds } = result
    const dx = plan.bricks[0].pose.xStud - extended.plan.bricks[0].pose.xStud
    const dz = plan.bricks[0].pose.zStud - extended.plan.bricks[0].pose.zStud
    const validate = createSceneRouteValidator(plan.bricks)
    const remap = new Map(extended.plan.bricks.map((brick, i) => [brick.id, importedBrickIds[i]]))
    for (const slot of slots) {
      const district = placeLongRoadDistrict(slot, gates[slot])
      const [entry, inside] = district.anchors
      const route = LONG_ROAD_EXTENSION_APPROACHES[slot]
      expect(entry).toMatchObject({ x: route[1].x, y: .4, z: route[1].z })
      expect(inside).toMatchObject({ x: route[2].x, y: .4, z: route[2].z })
      const path = route.map(p => ({ ...p, x: p.x + dx, z: p.z + dz }))
      for (const points of [path, [...path].reverse()]) {
        expect(validate(points)).toMatchObject({ valid: true, maxStepStuds: 0 })
      }
      const source = district.structures[0]
      const group = plan.structures!.find(s => s.name === source.name)!
      expect(group.id).not.toBe(source.id)
      expect(group.brickIds).toEqual(source.brickIds.map(id => remap.get(id)))
      expect(group.roofBrickIds).toEqual(source.roofBrickIds!.map(id => remap.get(id)))
      expect(plan.steps.find(s => s.title === slot)?.brickIds).toEqual(group.brickIds)
    }
  })
})

// Fake only the new district. The socket, branch direction and paving on
// the upstream side come from the actual, existing authored routes.
function extensionFloor(slot: Exclude<keyof typeof LONG_ROAD_EXTENSION_APPROACHES, FirstSpur>): LongRoadDistrict {
  const b = new ArchitectureBuilder('test-entry-' + slot)
  const [, socket, landing] = LONG_ROAD_EXTENSION_APPROACHES[slot]
  const dx = landing.x - socket.x
  const dz = landing.z - socket.z
  b.place('plate-4x4', 'gray', dx < 0 ? -4 : dx > 0 ? 0 : -2, 0, dz > 0 ? 0 : -2)
  const anchors = [
    { id: slot + '-test-edge', x: 0, y: .4, z: 0 },
    { id: slot + '-test-lane', x: dx, y: .4, z: dz },
  ]
  const name = slot + ' entry'
  const brickIds = b.bricks.map(p => p.id)
  return {
    bricks: b.bricks, anchors, routes: [anchors],
    structures: [{ id: slot, name, description: name, brickIds }],
    steps: [{ id: 'step-' + slot, title: name, description: name, brickIds }],
  }
}

// Only this checkpoint's Cloud Post endpoint has a fixture parent. The
// west apron and last two actual authored IDs are mirrored here so tests
// can run before the Cloud Post builder lands.
function cloudPostApron(): LongRoadDistrict {
  const stub = extensionFloor('cloudPost')
  const b = new ArchitectureBuilder('test-cloud-west-apron')
  b.plateFloor(-96, -70, -2, 2, 0, 'gray')
  const anchors = [
    { id: 'xy-cloud-west-fork', x: -72, y: .4, z: 0 },
    { id: 'xy-cloud-exit', x: -96, y: .4, z: 0 },
  ]
  const brickIds = b.bricks.map(p => p.id)
  return { ...stub, bricks: [...stub.bricks, ...b.bricks], anchors: [...stub.anchors, ...anchors],
    routes: [...stub.routes, anchors],
    structures: [...stub.structures, { id: 'test-cloud-west-apron', name: 'Cloud west', description: 'Cloud west', brickIds }],
    steps: [...stub.steps, { id: 'test-cloud-west-step', title: 'Cloud west', description: 'Cloud west', brickIds }],
  }
}

describe('Long Road chained sockets', () => {
  const upstream = { market: buildPilgrimMarket, refuge: buildJourneyWestRefuge, canal: buildCanalDistrict,
    stoneMarket: buildStoneMarket, highPass: buildHighPass }
  it.each([
    ['highPass', 'stoneMarket'], ['courierGarden', 'market'], ['pilgrimageWetland', 'canal'], ['sunsetGorge', 'highPass'],
    ['reedFerry', 'pilgrimageWetland'], ['cloudPost', 'sunsetGorge'], ['lanternForest', 'courierGarden'], ['terminus', 'cloudPost'],
  ] as const)('mounts %s only at the routed %s exit', (slot, parent) => {
    const local = extensionFloor(slot)
    expect(() => createJourneyWestLongRoadScenario('zh-CN', { [slot]: () => local }))
      .toThrow(new RegExp('requires ' + parent))
    // Mount only the needed parent chains: replacing Courier with a small
    // fixture must never make unrelated later fixtures think its exit exists.
    const compatibleParents = slot === 'reedFerry' ? { pilgrimageWetland: buildPilgrimageWetland } :
      slot === 'cloudPost' ? { sunsetGorge: buildSunsetGorge } :
      slot === 'lanternForest' ? { courierGarden: buildCourierGarden } :
      slot === 'terminus' ? { sunsetGorge: buildSunsetGorge, cloudPost: cloudPostApron } : {}
    const { plan } = startWorldScenario(createJourneyWestLongRoadScenario('zh-CN', {
      ...upstream, ...compatibleParents, [slot]: () => local,
    }))!
    const [piece] = plan.structures!.find(s => s.name === local.structures[0].name)!.brickIds
    const imported = plan.bricks.find(p => p.id === piece)!
    const mounted = placeLongRoadDistrict(slot, local)
    const dx = imported.pose.xStud - mounted.bricks[0].pose.xStud
    const dz = imported.pose.zStud - mounted.bricks[0].pose.zStud
    const route = LONG_ROAD_EXTENSION_APPROACHES[slot].map(p => ({ ...p, x: p.x + dx, z: p.z + dz }))
    const walk = createSceneRouteValidator(plan.bricks)
    expect(walk(route)).toMatchObject({ valid: true, maxStepStuds: 0 })
    expect(walk([...route].reverse())).toMatchObject({ valid: true, maxStepStuds: 0 })
  })
})
