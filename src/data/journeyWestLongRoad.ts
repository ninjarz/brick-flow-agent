import { ArchitectureBuilder, ARCH_BRICK_H as H } from '../lib/brickArchitecture'
import type { SceneCheckpoint } from '../lib/sceneArchitectureRoutes'
import type { BrickStructure, BuildStep, PlacedBrick } from '../types/bricks'
import type { Locale } from '../types/locale'
import type { WorldScenarioAsset } from '../types/worldScenario'
import { buildLongRoadRidge, buildLongRoadSouthRidge } from './journeyWestLongRoadRidge'
import { createJourneyWestScenario } from './worldScenarioJourneyWest'

import { LONG_ROAD_ID } from './journeyWestTrailGuide'

export { LONG_ROAD_ID }

/** Local coordinates only. An optional tower can be built and tested without
 * loading its neighbours. IDs must be unique across the whole authored map. */
export type LongRoadDistrict = {
  bricks: readonly PlacedBrick[]
  structures: readonly BrickStructure[]
  steps: readonly BuildStep[]
  routes: readonly (readonly SceneCheckpoint[])[]
  anchors: readonly SceneCheckpoint[]
}

export const LONG_ROAD_ORIGINS = {
  market: { x: 132, z: -24 },
  refuge: { x: -48, z: -1 },
  canal: { x: 172, z: 4 },
  scriptorium: { x: 172, z: -52 },
  stoneMarket: { x: -144, z: -1 },
  highPass: { x: -232, z: -1 },
  courierGarden: { x: 212, z: -24 },
  pilgrimageWetland: { x: 172, z: 48 },
  sunsetGorge: { x: -328, z: -1 },
  reedFerry: { x: 172, z: 110 },
  cloudPost: { x: -422, z: -1 },
  lanternForest: { x: 296, z: -24 },
  terminus: { x: -518, z: -1 },
} as const
type Slot = keyof typeof LONG_ROAD_ORIGINS
export type DistrictBuilders = Partial<Record<Slot, (zh: boolean) => LongRoadDistrict>>

/** From an existing playable road, through the joint, onto the first paving
 * of the district. The tea pavilion is closed at the back: turn BEFORE it. */
export const LONG_ROAD_APPROACHES = {
  market: [
    { id: 'lotus-cross', x: 84, y: .8, z: -35 },
    { id: 'pine-turn', x: 115, y: .4, z: -35 },
    { id: 'south-of-tea', x: 115, y: .4, z: -24 },
    { id: 'market-seam', x: 132, y: .4, z: -24 },
    { id: 'market-entry', x: 134, y: .4, z: -24 },
  ],
  refuge: [
    { id: 'west-road', x: -34, y: .4, z: 0 },
    { id: 'west-turn', x: -34, y: .4, z: -1 },
    { id: 'refuge-seam', x: -48, y: .4, z: -1 },
    { id: 'refuge-entry', x: -50, y: .4, z: -1 },
  ],
} as const

// Keep the original approaches usable without any extensions installed.
// Each new spur starts at a real fork on its parent's through-route.
const spurs = {
  canal: {
    parent: 'market', exit: 'xy-atlas-market-south', fork: 'xy-atlas-market-crossing',
    x: 172, z: -24, description: ['从晨钟集南巷下到河埠。', 'The south lane of Bell Market leads down to the canal.'],
  },
  scriptorium: {
    parent: 'market', exit: 'xy-atlas-market-north', fork: 'xy-atlas-market-crossing',
    x: 172, z: -24, description: ['沿集市北巷去抄经院。', 'Take the north lane to the scriptorium.'],
  },
  stoneMarket: {
    parent: 'refuge', exit: 'xy-refuge-exit', fork: 'xy-refuge-western-fork',
    x: -118, z: -1, description: ['从送行石继续西行，过桥到石市。', 'Continue west from the farewell stone to the stone market.'],
  },
  highPass: {
    parent: 'stoneMarket', exit: 'xy-stone-exit', fork: 'xy-stone-gate',
    x: -223, z: -1, description: ['从石市鼓楼往西，走到云门山口。', 'Beyond Stone Market’s drum tower, follow the road to Cloud Gate Pass.'],
  },
  courierGarden: {
    parent: 'market', exit: 'xy-atlas-market-east', fork: 'xy-atlas-market-crossing',
    x: 172, z: -24, description: ['由晨钟集东行道可到驿园。', 'The east road from Bell Market leads to the courier gardens.'],
  },
  pilgrimageWetland: {
    parent: 'canal', exit: 'xy-atlas-canal-south', fork: 'xy-atlas-canal-south-bank',
    x: 172, z: 34, description: ['过济民廊桥，从南驿道下到湿地。', 'Cross Relief Bridge and take the south post road to the wetlands.'],
  },
  sunsetGorge: {
    parent: 'highPass', exit: 'xy-pass-exit', fork: 'xy-pass-west-fork',
    x: -308, z: -1, description: ['过云门山口，循西坡进入落霞峡。', 'Beyond Cloud Gate Pass, descend its west slope into Sunset Gorge.'],
  },
  reedFerry: {
    parent: 'pilgrimageWetland', exit: 'xy-atlas-wetland-south', fork: 'xy-atlas-wetland-steps',
    x: 172, z: 106, description: ['从湿地南堤过埠，去芦浜渡。', 'Follow the south bank of the wetland to Reed Ferry.'],
  },
  cloudPost: {
    parent: 'sunsetGorge', exit: 'xy-atlas-sunset-west', fork: 'xy-atlas-sunset-bend',
    x: -418, z: -1, description: ['出落霞峡西口，上白云驿。', 'The west ramp of Sunset Gorge leads up to White Cloud Post.'],
  },
  lanternForest: {
    parent: 'courierGarden', exit: 'xy-courier-exit', fork: 'xy-courier-rehearsal-turn',
    x: 276, z: -24, description: ['从驿园东门循溪声进灯林。', 'Follow the creek east of Courier Garden into Lantern Forest.'],
  },
  terminus: {
    parent: 'cloudPost', exit: 'xy-cloud-exit', fork: 'xy-cloud-west-fork',
    x: -494, z: -1, description: ['由白云驿西去，到长路尽头。', 'Beyond White Cloud Post, continue to the end of the long road.'],
  },
} as const
type Spur = keyof typeof spurs

function spurApproach(slot: Spur) {
  const fork = spurs[slot]
  const { x, z } = LONG_ROAD_ORIGINS[slot]
  return [
    { id: fork.fork, x: fork.x, y: .4, z: fork.z },
    { id: fork.exit, x, y: .4, z },
    { id: slot + '-entry', x: x + 2 * Math.sign(x - fork.x), y: .4, z: z + 2 * Math.sign(z - fork.z) },
  ] as const
}
export const LONG_ROAD_EXTENSION_APPROACHES = {
  canal: spurApproach('canal'),
  scriptorium: spurApproach('scriptorium'),
  stoneMarket: spurApproach('stoneMarket'),
  highPass: spurApproach('highPass'),
  courierGarden: spurApproach('courierGarden'),
  pilgrimageWetland: spurApproach('pilgrimageWetland'),
  sunsetGorge: spurApproach('sunsetGorge'),
  reedFerry: spurApproach('reedFerry'),
  cloudPost: spurApproach('cloudPost'),
  lanternForest: spurApproach('lanternForest'),
  terminus: spurApproach('terminus'),
} as const

// A matching bounding box is not a connection. Require a routed fork and
// exit on the parent, plus a route from the child's own entry at that exit.
// Walking clearance and continuous paving are verified against the built map
// by the route tests, not by building a second spatial index during loading.
function checkSpur(slot: Spur, mounted: Partial<Record<Slot, LongRoadDistrict>>, district: LongRoadDistrict) {
  const key = spurs[slot].parent
  const parent = mounted[key]
  const [fork, exit] = LONG_ROAD_EXTENSION_APPROACHES[slot]
  const at = (p: SceneCheckpoint, q: SceneCheckpoint) => p.x === q.x && p.z === q.z && p.y === q.y
  const matches = (q: SceneCheckpoint) => (p: SceneCheckpoint) => p.id === q.id && at(p, q)
  if (!parent || !parent.anchors.some(matches(exit)) || !parent.anchors.some(matches(fork)) ||
      !parent.routes.some(route => route.some((point, i) => matches(exit)(point) &&
        (route[i - 1] && matches(fork)(route[i - 1]) || route[i + 1] && matches(fork)(route[i + 1]))))) {
    throw new Error(`Long Road ${slot} requires ${key} with routed exit ${exit.id}`)
  }
  const entry = district.anchors.find(p => at(p, exit))
  if (!entry || !district.routes.some(route => route.length > 1 && route.some(matches(entry)))) {
    throw new Error(`Long Road ${slot} needs a routed entry`)
  }
}

/** This is authoring-space translation, not import-space translation.
 * startWorldScenario subsequently moves the entire plan and its actors. */
export function placeLongRoadDistrict(slot: Slot, local: LongRoadDistrict) {
  const offset = LONG_ROAD_ORIGINS[slot]
  const point = (p: SceneCheckpoint) => ({ ...p, x: p.x + offset.x, z: p.z + offset.z })
  return {
    bricks: local.bricks.map(b => ({
      ...b, pose: { ...b.pose, xStud: b.pose.xStud + offset.x, zStud: b.pose.zStud + offset.z },
    })),
    structures: local.structures,
    steps: local.steps,
    anchors: local.anchors.map(point),
    routes: local.routes.map(route => route.map(point)),
  }
}

function marketApproach(zh: boolean) {
  const path = new ArchitectureBuilder('xy-long-tea-turn')
  path.place('plate-2x8', 'tan', 112, 0, -28)
  for (const x of [116, 124]) {
    for (const z of [-26, -24]) path.place('plate-2x8', 'tan', x, 0, z)
  }
  const step: BuildStep = {
    id: 'step-xy-long-tea-turn',
    title: zh ? '铺设茶亭南径' : 'Lay the south tea path',
    description: zh ? '在茶亭前的石灯旁朝南拐，沿黄石板路进集市。' : 'Turn south at the stone lamp before the tea pavilion and follow the ochre path to market.',
    brickIds: path.bricks.map(b => b.id),
  }
  return { bricks: path.bricks, step }
}

// The ferry extends the authored south margin by 66 studs. Carry the
// permanent divide only as far as that land, not across the sandbox floor.
// The lower green ribs mark the wetland end of the same volcanic range.
function reedDivideTail(zh: boolean) {
  const b = new ArchitectureBuilder('xy-reed-divide')
  const start = LONG_ROAD_ORIGINS.reedFerry.z
  const ridge = [
    2, 2, 4, 5, 4, 3, 1, 0, 0, 1, 2,
    4, 3, 2, 1, 0, 0, 2, 4, 6, 5, 3,
    2, 1, 0, 1, 1, 3, 3, 2, 1, 0, 0,
  ] as const
  const end = start + 2 * ridge.length
  // Named tones allow part-specific aliases and a neutral fallback rather
  // than the first catalogue colour (often red on the smaller bricks).
  // A staggered footing bonds the crosswise stone courses.
  b.wallSegment({ axis: 'z', fixed: -10, from: start, to: end, y0: 0, courses: 1, color: 'dark-gray' })
  b.wallSegment({ axis: 'z', fixed: -8, from: start, to: end, y0: 0, courses: 2, color: 'black' })
  for (const [i, high] of ridge.entries()) {
    const z = start + 2 * i
    const east = i < 10 || i >= 19
    const shoulder = east ? -6 : -12
    const crest = east ? -8 : -10
    b.place('brick-2x2', 'dark-gray', -10, H, z)
    for (let level = 2; level < 6; level++) {
      if (high > 1 && level === 2) {
        b.place('brick-2x4', i < 5 ? 'brown' : 'dark-gray', east ? -8 : -12, level * H, z)
        b.place('brick-2x2', 'dark-gray', east ? -10 : -8, level * H, z)
      } else b.place('brick-2x4', level > 3 ? 'gray' : 'dark-gray', -10, level * H, z)
    }
    if (high > 1) {
      b.place('brick-2x2', 'black', shoulder, 0, z)
      b.place('brick-2x2', i < 14 ? 'brown' : 'dark-green', shoulder, H, z)
      b.place('slope-2x2', i < 14 ? 'gray' : 'green', shoulder, 3 * H, z, east ? 1 : 3)
    }
    for (let level = 0; level < high; level++) {
      b.place('brick-2x2', i < 6 && level === 0 ? 'red' : 'dark-gray', crest, (6 + level) * H, z)
    }
    b.place('slope-2x2', high > 2 ? 'black' : 'gray', crest, (6 + high) * H, z, east ? 1 : 3)
  }
  const id = 'struct-xy-reed-divide'
  const name = zh ? '青苔石脊' : 'Mossback Ridge'
  const description = zh ? '焦岩到了芦荡边渐渐转青，半截石脊仍看得出厚厚的灰层。'
    : 'Ash rock gives way to moss beside the reed beds, but layers of old ash still show through.'
  const brickIds = b.bricks.map(p => p.id)
  return {
    bricks: b.bricks,
    structure: { id, name, description, brickIds },
    step: { id: 'step-' + id, title: zh ? '搭建青苔石脊' : 'Build the Mossback Ridge', description, brickIds },
  }
}

/** Compose a new campaign from the authored base; never append regions to a saved world. */
export function createJourneyWestLongRoadScenario(locale: Locale, builders: DistrictBuilders): WorldScenarioAsset {
  const zh = locale === 'zh-CN'
  const base = createJourneyWestScenario(locale, 'expanded', 'expanded', { rainCourt: true, stageRidgeIntroductions: true, shrineEscortPost: true })
  const title = zh ? '西游记：长路西行' : 'Journey to the West: The Long Road'
  const plan = { ...base.plan, id: LONG_ROAD_ID + '-plan', title, structures: base.plan.structures ?? [] }
  const descriptions: string[] = []
  const mounted: Partial<Record<Slot, LongRoadDistrict>> = {}
  for (const slot of Object.keys(LONG_ROAD_ORIGINS) as Slot[]) {
    const build = builders[slot]
    if (!build) continue
    const district = placeLongRoadDistrict(slot, build(zh))
    if (!district.bricks.length || !district.structures.length || !district.steps.length ||
      !district.anchors.some(a => a.x === LONG_ROAD_ORIGINS[slot].x && a.z === LONG_ROAD_ORIGINS[slot].z && a.y === .4)) {
      throw new Error(`Incomplete Long Road district: ${slot}`)
    }
    if (slot === 'market') {
      const path = marketApproach(zh)
      plan.bricks.push(...path.bricks)
      plan.steps.push(path.step)
      descriptions.push(zh ? '从莲桥往东，在茶亭前南拐，去晨钟集听钟。' : 'East of Lotus Bridge, turn south before the tea pavilion to reach Bell Market.')
    } else if (slot === 'refuge') {
      descriptions.push(zh ? '过火焰山后，沿大道西行，去山泉边歇脚。' : 'Beyond Flaming Mountain, take the west road to the spring.')
    } else {
      checkSpur(slot, mounted, district)
      descriptions.push(spurs[slot].description[zh ? 0 : 1])
    }
    mounted[slot] = district
    plan.bricks.push(...district.bricks)
    plan.steps.push(...district.steps)
    plan.structures.push(...district.structures)
  }
  const ridges = [mounted.scriptorium ? buildLongRoadRidge(zh, plan.bricks.reduce((minZ, p) => Math.min(minZ, p.pose.zStud), -96)) : undefined,
    mounted.pilgrimageWetland ? buildLongRoadSouthRidge(zh) : undefined,
    mounted.reedFerry ? reedDivideTail(zh) : undefined]
  for (const ridge of ridges) {
    if (!ridge) continue
    plan.bricks.push(...ridge.bricks)
    plan.steps.push(ridge.step)
    plan.structures.push(ridge.structure)
  }
  if (!descriptions.length) throw new Error('The Long Road needs at least one district')
  const description = descriptions.join(zh ? '' : ' ')
  const additionalScenarios = base.additionalScenarios?.map(scenario => {
    const next = { ...scenario, assetId: LONG_ROAD_ID }
    if (scenario.id !== 'xy-side-monkey-return') return next
    const flightId = 'xy-s3-1-tp'
    const arrivalId = 'xy-s3-1-flight-arrival'
    const flight = scenario.graph.nodes.find(node => node.id === flightId)
    const exit = scenario.graph.edges.find(edge => edge.from.nodeId === flightId && edge.from.port === 'out')
    if (flight?.kind !== 'action' || flight.action.type !== 'teleport' || !flight.action.animation || !exit) return next
    const animation = { ...flight.action.animation, durationSeconds: 6 }
    // Leave the next interaction unavailable until this story flight is over.
    return { ...next, graph: {
      ...scenario.graph,
      nodes: [
        ...scenario.graph.nodes.map(node => node.id === flightId
          ? { ...flight, action: { ...flight.action, animation, focusCamera: true } } : node),
        { id: arrivalId, kind: 'delay' as const, seconds: animation.durationSeconds },
      ],
      edges: [
        ...scenario.graph.edges.map(edge => edge.id === exit.id ? { ...edge, to: arrivalId } : edge),
        { id: `${arrivalId}-out`, from: { nodeId: arrivalId, port: 'out' }, to: exit.to },
      ],
    } }
  })
  return {
    ...base,
    id: LONG_ROAD_ID, title, description,
    plan: { ...plan, prompt: title + (zh ? '。' : '. ') + description },
    world: { ...base.world, planId: plan.id },
    scenario: { ...base.scenario!, assetId: LONG_ROAD_ID },
    additionalScenarios,
  }
}
