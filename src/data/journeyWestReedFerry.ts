import { ArchitectureBuilder, ARCH_BRICK_H as H, ARCH_PLATE_H as P } from '../lib/brickArchitecture'
import type { LongRoadDistrict } from './journeyWestLongRoad'
import type { BrickColor, BrickStructure, BuildStep } from '../types/bricks'
import type { SceneCheckpoint } from '../lib/sceneArchitectureRoutes'

/** Reed Ferry. No new object renderer nor moving boat: the late crossing
 * is a dry boarded walk while the loaded ferry lies against its mooring. */
const roof = { tag: 'roof' } as const
const tag = 'xy-reed'
const point = (key: string, x: number, z: number, nameZh: string, nameEn: string, y = P) =>
  ({ id: tag + '-' + key, x, y, z, nameZh, nameEn })
const north = point('north', 0, 0, '北渡口', 'North ferry lane')
const customs = point('north-cross', 0, 8, '验货路口', 'Customs junction')
const northBridge = point('north-bridge', 0, 22, '鱼梁渡桥', 'Fishweir bridge', 2.4)
const island = point('island', 0, 34, '柳湾中洲', 'Willow island')
const southBridge = point('south-bridge', 0, 46, '双桩桥', 'Twin-pile bridge', 2.4)
const lower = point('south-cross', 0, 58, '南埠', 'South quay')
const south = point('south', 0, 66, '南去官道', 'South post road')
const slip = point('ferry-turn', -18, 58, '系舟巷', 'Mooring lane')
const mooring = point('mooring', -18, 51, '缆桩', 'Mooring post', .8)
const ferry = point('ferry', -18, 46, '鱼篓船', 'Fish creel boat', .8)
const fishGate = point('west-lane', -29, 8, '鱼栈后巷', 'Fish quay back lane')
const fish = point('fish', -20, 8, '干鱼栈', 'Dried fish hall')
const toll = point('toll', 20, 8, '签筹房', 'Tally house')
const westBridge = point('west-bridge', -29, 22, '西汊木桥', 'West branch crossing', 2.4)
const eastBridge = point('east-bridge', 30, 46, '东滩栈桥', 'East bank crossing', 2.4)
const frame = point('fish-racks', -17, 34, '晒鱼架', 'Fish racks')
const shrine = point('shrine', 19, 34, '柳水祠', 'Willow-water shrine', 2)
const tea = point('tea', 18, 58, '渡客茶棚', 'Ferry tea house')
const lodge = point('lodge', -28, 106, '背篓草舍', 'Carriers’ shelter')
const leveeTurn = point('levee-turn', -18, 106, '南堤折柳', 'South levee bend')
const islandWest = point('island-west', -29, 34, '西堤', 'Western levee')
const islandEast = point('island-east', 30, 34, '东堤', 'Eastern levee')
const lowerEast = point('east-quay', 30, 58, '东仓埠', 'East warehouse quay')
const routes: readonly (readonly SceneCheckpoint[])[] = [
  [north, customs, northBridge, island, southBridge, lower, south],
  [customs, fish, fishGate, westBridge, islandWest, frame, island],
  [island, shrine, islandEast, eastBridge, lowerEast, tea, lower],
  [lower, slip, mooring, ferry], [slip, leveeTurn, lodge], [customs, toll],
]
const anchors = [...new Set(routes.flat())]

function marshbed(b: ArchitectureBuilder) {
  for (const [z0, z1] of [[0, 18], [26, 42], [50, 66]]) {
    for (const [x0, x1] of [[-42, -36], [-36, -28], [-28, -4], [-4, 4], [4, 28], [28, 36], [36, 42]]) {
      for (let z = z0; z < z1; z += 4) {
        const color = x0 === -4 ? 'tan' : x0 === -42 || x0 === 36 ? 'dark-green' :
          z >= z1 - 4 || z === z0 && z0 > 0 ? 'light-gray' : x0 === -36 || x0 === 28 ? 'gray' : 'tan'
        b.plateFloor(x0, x1, z, Math.min(z + 4, z1), 0, color)
      }
    }
  }
  for (const z0 of [18, 42]) {
    for (const [x0, x1] of [[-42,-32],[-32,-22],[-22,-12],[-12,-2],[-2,8],[8,18],[18,28],[28,38],[38,42]]) {
      b.plateFloor(x0, x1, z0, z0 + 4, 0, x0 === -42 || x0 === 38 ? 'cyan' : 'blue')
      b.plateFloor(x0, x1, z0 + 4, z0 + 8, 0, x0 === -12 || x0 === 8 ? 'cyan' : 'blue')
    }
  }
}

type Crossing = 'fishweir' | 'fish-lane' | 'mooring' | 'shrine-bank'

function crossingRail(b: ArchitectureBuilder, x: number, z: number, cap: BrickColor, middlePost = true) {
  for (const offset of middlePost ? [0, 3, 6] : [0, 6]) b.place('brick-1x1', 'brown', x, 2.4, z + offset)
  for (const offset of [0, 4]) b.place('plate-1x4', cap, x, 3.6, z + offset, 1)
}

function crossingFittings(b: ArchitectureBuilder, x: number, z: number, crossing: Crossing) {
  switch (crossing) {
    case 'fishweir':
      // Lean against the working side of the weir, not over the path.
      // The longer head beam is for lifting fish baskets from the channel.
      crossingRail(b, x + 3, z, 'brown')
      for (const dz of [0, 5]) {
        b.place('brick-1x1', 'brown', x - 4, 2.4, z + dz)
        b.place('brick-1x1', 'lego-28', x - 4, 3.6, z + dz)
      }
      b.place('brick-1x6', 'brown', x - 4, 4.8, z, 1)
      break
    case 'mooring':
      // Two broad mooring heads, not a second weir. They sit near the middle of the
      // deck, outside the four-stud central lane.
      for (const [x0, railX] of [[x - 4, x - 4], [x + 2, x + 3]]) {
        b.place('brick-2x2', 'brown', x0, 2.4, z + 3)
        b.place('brick-round-2x2-axle', 'brown', x0, 3.6, z + 3)
        b.place('slope-cheese-1x1', 'tan', x0 + 1, 4.8, z + 4, 2)
        for (const dz of [0, 6]) b.place('slope-1x2', 'tan', railX, 2.4, z + dz, 1)
      }
      break
    case 'fish-lane':
      // Ochre fins rise above the older timber rail at both entrances.
      crossingRail(b, x + 3, z, 'tan', false)
      for (const dz of [0, 7]) {
        b.place('brick-1x1', 'brown', x - 4, 2.4, z + dz)
        b.place('brick-1x1', 'lego-320', x - 4, 3.6, z + dz)
        b.place('slope-cheese-1x1', 'tan', x - 4, 4.8, z + dz, dz ? 2 : 0)
      }
      break
    case 'shrine-bank':
      // The shrine bank uses a low dressed stone kerb and white capped
      // blue beacons, recognisable from either bank.
      for (const dz of [0, 4]) b.place('brick-1x4', 'gray', x + 3, 2.4, z + dz, 1)
      for (const dz of [0, 7]) {
        b.place('brick-1x1', 'gray', x - 4, 2.4, z + dz)
        b.place('brick-1x1', 'blue', x - 4, 3.6, z + dz)
        b.place('plate-1x1', 'white', x - 4, 4.8, z + dz)
      }
      for (const dz of [1, 5]) b.place('slope-1x2', 'lego-28', x - 4, 2.4, z + dz, 1)
      break
  }
}

function timberCrossing(b: ArchitectureBuilder, x: number, z: number, crossing: Crossing) {
  // Four visible piles carry a double deck with crossed seams. Landings are
  // stepped before the water: neither direction asks the physics to jump.
  const pale = crossing === 'fishweir' || crossing === 'mooring'
  for (const z0 of [z, z + 6]) for (const dx of [-4, -2, 0, 2]) {
    b.place('brick-2x2', dx % 4 === 0 ? 'gray' : 'brown', x + dx, P, z0)
  }
  b.spanningDeck(x - 4, x + 4, z, z + 8, 1.6, pale ? 'tan' : 'brown', { tag: 'floor' })
  crossingFittings(b, x, z, crossing)
  b.stairs({ x0: x - 4, z0: z - 5, width: 8, steps: 5, y0: P,
    color: pale ? 'tan' : 'brown', stepTrimColor: 'gray', climbDirection: '+z' })
  b.stairs({ x0: x - 4, z0: z + 8, width: 8, steps: 5, y0: P,
    color: pale ? 'tan' : 'brown', stepTrimColor: 'gray', climbDirection: '-z' })
}

type Hall = {
  x: number; z: number; width: number; depth: number; y?: number; tall: boolean;
  plaster: BrickColor; cap: BrickColor; trim: BrickColor; loftCourses?: number;
}

/** Corners and dressed beam lines are tied to a double plate cap. Sleeves,
 * tassels and sill details are authored in the two off-route bays. */
function ferryHall(b: ArchitectureBuilder, h: Hall) {
  const { x, z, width, depth, plaster, cap, trim, tall } = h
  const y = h.y ?? P
  const x0 = x - width / 2, x1 = x + width / 2
  const z0 = z - depth / 2, z1 = z + depth / 2
  const courses = tall ? 7 : 6
  const spring = y + H * (courses + (h.loftCourses ?? 0))
  const door = { from: z - 2, to: z + 2, yStart: y, yEnd: y + H * 5 } as const
  const siding = (_pos: number, k: number) => k === 0 || k === courses - 1 ? 'brown' : k === 3 ? trim : plaster
  for (const fixed of [x0, x1 - 1]) {
    b.wallSegment({ axis: 'z', from: z0, to: z1, fixed, y0: y, thickness: 1,
      courses, color: siding, openings: [door] })
  }
  for (const fixed of [z0, z1 - 1]) {
    b.wallSegment({ axis: 'x', from: x0 + 1, to: x1 - 1, fixed, y0: y, thickness: 1,
      courses, color: siding, openings: [{ from: x - 2, to: x + 2, yStart: y + H * 2, yEnd: y + H * 4 }] })
  }
  for (const edgeZ of y > P || x === -20 ? [] : [z0 - 1, z1]) {
    for (const edgeX of [x0 + 1, x1 - 2]) {
      b.place('brick-1x1', 'brown', edgeX, y, edgeZ)
      b.place('brick-round-1x1', trim, edgeX, y + H, edgeZ)
      b.place('cone-1x1-stop', 'tan', edgeX, y + 2 * H, edgeZ)
    }
  }
  // Opposite furnishing bays keep the crossing in a straight lit line.
  for (const edgeZ of [z0 + 1, z1 - 2]) {
    b.place('brick-1x6', 'brown', x - 3, y, edgeZ)
    b.place('plate-1x4', 'tan', x - 3, y + H, edgeZ)
    b.place('plate-1x2', 'tan', x + 1, y + H, edgeZ)
    for (const dx of [-2, 0, 2]) {
      b.place('round-1x1-plate', trim, x + dx, y + H + P, edgeZ)
      if (tall) b.place('cone-1x1-stop', 'tan', x + dx, y + H + 2 * P, edgeZ)
    }
  }
  // Wide, low fishing roof; billed warehouse and shrine get three raised
  // lines and a steel-coloured ridge rather than a clone of the low profile.
  b.spanningDeck(x0 - 1, x1 + 1, z0 - 1, z1 + 1, spring, 'brown', roof)
  for (const edge of [z0, z1 - 2]) {
    for (let xx = x0; xx < x1; xx += 2) b.place('slope-2x2', cap, xx, spring + .8, edge, edge < z ? 0 : 2, roof)
  }
  b.spanningDeck(x0, x1, z0 + 2, z1 - 2, spring + .8, cap, roof)
  for (const edge of [z0 + 2, z1 - 4]) {
    for (let xx = x0; xx < x1; xx += 2) b.place('slope-2x2', cap, xx, spring + 1.6, edge, edge < z ? 0 : 2, roof)
  }
  b.plateFloor(x0 + 1, x1 - 1, z - 1, z + 1, spring + 1.6, cap, roof)
  for (let xx = x0 + 3; xx < x1 - 3; xx += 2) {
    b.place('tile-1x2', tall ? 'gray' : trim, xx, spring + 2, z - 1, 0, roof)
  }
  for (const xx of [x0 + 1, x1 - 3]) {
    b.place('plate-2x2', trim, xx, spring + 2, z - 1, 0, roof)
    b.place('slope-2x2', trim, xx, spring + 2.4, z - 1, xx < x ? 3 : 1, roof)
  }
}

function willowShrine(b: ArchitectureBuilder) {
  b.stairs({ x0: 7, z0: 31, width: 6, steps: 4, y0: P, color: 'gray', climbDirection: '+x' })
  b.stairs({ x0: 24, z0: 31, width: 6, steps: 4, y0: P, color: 'gray', climbDirection: '-x' })
  for (let k = 1; k <= 4; k++) b.plateFloor(11, 24, 29, 39, k * P, k % 2 ? 'gray' : 'lego-71')
  ferryHall(b, { x: 18, z: 34, width: 10, depth: 10, y: 2, tall: true, loftCourses: 7, plaster: 'tan', cap: 'lego-72', trim: 'red' })
}

function dryingYard(b: ArchitectureBuilder) {
  // Four staggered timber fish racks, raised against rainwater. Alley z=34
  // stays open during hauling and loops back behind the hall.
  for (const [i, [x, z]] of [[-24, 30], [-13, 30], [-22, 37], [-11, 37]].entries()) {
    for (const xx of [x, x + 6]) {
      b.place('brick-1x2', 'brown', xx, P, z, 1)
      b.place('brick-1x2', 'brown', xx, P + H, z, 1)
    }
    b.place('plate-2x8', 'brown', x, 2.8, z)
    for (let slot = 0; slot < 4; slot++) {
      const color = (i + slot) % 3 === 0 ? 'tan' : (i + slot) % 3 === 1 ? 'orange' : 'yellow'
      b.place('plate-1x2', color, x + slot * 2, 3.2, z)
      b.place('tile-1x2', 'tan', x + slot * 2, 3.2, z + 1)
      b.place('round-1x1-plate', 'brown', x + slot * 2, 3.6, z)
    }
  }
  for (const [x, z] of [[-6, 29], [-7, 39], [-35, 30], [-35, 38]]) {
    b.place('brick-2x2', 'brown', x, P, z)
    b.place('plate-2x2', 'tan', x, 1.6, z)
    b.place('cone-1x1-stop', 'orange', x, 2, z)
  }
}

function berthedBoat(b: ArchitectureBuilder) {
  // Grounded cargo boat, modelled as a hull with timber chines. There is a
  // proper low entry at the south stern; the player needn't cross the water.
  b.plateFloor(-23, -13, 43, 49, P, 'brown')
  b.plateFloor(-21, -15, 49, 53, P, 'tan')
  for (const xx of [-23, -15]) {
    b.place('plate-2x6', 'brown', xx, .8, 43, 1)
    b.place('brick-1x4', 'tan', xx === -23 ? xx : xx + 1, 1.2, 45, 1)
    b.place('slope-2x2', 'brown', xx, 1.2, 43, 0)
    b.place('brick-round-1x1', 'brown', xx + (xx === -23 ? 1 : 0), 1.2, 48)
  }
  for (const xx of [-21, -16]) {
    b.place('plate-1x4', 'brown', xx, .8, 44, 1)
    b.place('brick-round-1x1', 'tan', xx, 1.2, 44)
    b.place('brick-round-1x1', 'tan', xx, 1.2, 45)
    b.place('cone-1x1-stop', 'tan', xx, 2.4, 45)
  }
  for (const xx of [-22, -15]) {
    b.place('brick-round-1x1', 'brown', xx, P, 52)
    b.place('round-1x1-plate', 'tan', xx, 1.6, 52)
  }
  b.place('brick-1x4', 'brown', -20, .8, 43)
  b.place('plate-1x4', 'tan', -20, 2, 43)
}

function willowGrove(b: ArchitectureBuilder) {
  const trees = [[-38, 1, 4], [-36, 12, 3], [35, 3, 5], [36, 12, 4], [-37, 29, 5],
    [-37, 37, 3], [35, 29, 5], [36, 37, 4], [-39, 52, 5], [-39, 62, 4], [36, 52, 4], [36, 62, 3]]
  for (const [i, [x, z, h]] of trees.entries()) {
    const green = i % 2 ? 'lego-28' : 'green'
    for (let k = 0; k < h; k++) b.place('brick-round-2x2-axle', 'brown', x, P + H * k, z)
    const y = P + H * h
    b.place('plate-4x6', green, x - 2, y, z - 1)
    b.place('brick-2x2', 'brown', x, y + P, z)
    for (const dx of [-2, 2]) {
      b.place('slope-2x2', green, x + dx, y + P, z, dx < 0 ? 3 : 1)
      b.place('brick-1x2', 'lego-28', x + dx, y + P, z + 2)
      b.place('cone-1x1-stop', 'green', x + dx, y + 1.6, z + 2)
    }
    b.plateFloor(x - 1, x + 3, z - 1, z + 2, y + 1.6, i % 2 ? 'green' : 'lego-28')
    b.place('slope-2x2', green, x - 1, y + 2, z)
    b.place('slope-2x2', 'green', x + 1, y + 2, z - 1, 2)
    b.place('slope-2x2', 'gray', x - 2, P, z - 1)
  }
  // Repeated stems follow shore only, leaving both ferry alignments clear.
  for (const [i, z] of [18, 25, 42, 49].entries()) {
    for (const x of [-40, -37, -34, -12, -10, 11, 14, 22, 34, 39]) {
      b.place('round-1x1-plate', 'green', x, P, z)
      if ((x + i) % 2 === 0) {
        b.place('brick-round-1x1', 'green', x, .8, z)
        b.place('cone-1x1-stop', 'tan', x, 2, z)
      }
    }
  }
}

export function buildReedFerry(zh = true): LongRoadDistrict {
  const b = new ArchitectureBuilder(tag)
  const structures: BrickStructure[] = []
  const steps: BuildStep[] = []
  function group(key: string, cn: string, en: string, note: string, english: string, build: () => void) {
    const start = b.bricks.length
    build()
    const id = 'struct-' + tag + '-' + key
    const brickIds = b.bricks.slice(start).map(p => p.id)
    const roofSet = new Set(b.getRoofBrickIds())
    const roofBrickIds = brickIds.filter(p => roofSet.has(p))
    const name = zh ? cn : en
    const description = zh ? note : english
    structures.push({ id, name, description, brickIds, ...(roofBrickIds.length ? { roofBrickIds } : {}) })
    steps.push({ id: 'step-' + id, title: zh ? '搭建' + name : 'Build ' + name, description, brickIds })
  }
  group('marsh', '双汊渡浜', 'Two-channel ferry beds', '北浜浅蓝，南浜岸口立着缆桩。', 'The north branch is shallow; mooring posts mark the south quay.', () => marshbed(b))
  group('north-bridge', '鱼梁渡桥', 'Fishweir bridge', '旧鱼梁的长横杆悬在桥侧，渡工从这里提鱼篓。', 'The long lifting beam beside the deck hauls baskets from the old fishweir.', () => timberCrossing(b, 0, 18, 'fishweir'))
  group('west-bridge', '西汊木桥', 'West branch crossing', '赭红桥标接着晒鱼栈后街，通向柳湾西堤。', 'Ochre markers link the fish hall’s back lane to the western levee.', () => timberCrossing(b, -29, 18, 'fish-lane'))
  group('south-bridge', '双桩桥', 'Twin-pile bridge', '并列的粗木缆桩标出南埠方向。', 'Two stout mooring heads mark the way to the south quay.', () => timberCrossing(b, 0, 42, 'mooring'))
  group('east-bridge', '东滩栈桥', 'East bank crossing', '白顶蓝标立在石栏旁，东仓埠可望见柳水祠。', 'White-topped blue beacons and a stone kerb mark the route from the east quay to the shrine.', () => timberCrossing(b, 30, 42, 'shrine-bank'))
  group('fish', '干鱼栈', 'Dried fish hall', '背街可转去西汊桥，正门两侧摆着过秤的鱼篓。', 'Baskets flank the front door; the back lane leads to the west branch bridge.',
    () => ferryHall(b, { x: -20, z: 8, width: 14, depth: 10, tall: false, loftCourses: 4, plaster: 'brown', trim: 'tan', cap: 'gray' }))
  group('toll', '签筹房', 'Tally house', '宽窗后，渡工把竹签分装入蓝坛。', 'Behind the wide windows, ferry hands sort bamboo tallies into blue jars.',
    () => ferryHall(b, { x: 20, z: 8, width: 18, depth: 10, tall: true, loftCourses: 6, plaster: 'tan', trim: 'blue', cap: 'lego-72' }))
  group('racks', '晒鱼庭', 'Drying yard', '从架间穿过，出庭便见柳水祠。', 'The aisle between the racks leads out towards the willow shrine.', () => dryingYard(b))
  group('shrine', '柳水祠', 'Willow-water shrine', '两面拾级而上，祠中明窗朝向晒鱼庭。', 'Stone approaches rise on either side to a shrine facing the drying yard.', () => willowShrine(b))
  group('boat', '鱼篓船', 'Fish creel boat', '南埠低栈通向停泊的篓船，舱内可步行。', 'A low boardwalk connects the south quay to the walkable moored boat.', () => berthedBoat(b))
  group('tea', '渡客茶棚', 'Ferry tea house', '靠水的窗下搁满小盏，可以从东埠穿过去。', 'Tea cups line the near window. The passage leads through to the east quay.',
    () => ferryHall(b, { x: 18, z: 58, width: 16, depth: 10, tall: false, loftCourses: 4, plaster: 'tan', trim: 'green', cap: 'brown' }))
  group('lodge', '背篓草舍', 'Carriers’ shelter', '卸篓后从侧门回缆桩。', 'Unload here before taking the side door to the mooring posts.',
    () => ferryHall(b, { x: -28, z: 106, width: 12, depth: 10, tall: false, plaster: 'brown', trim: 'orange', cap: 'tan' }))
  group('trees', '南北护堤柳', 'Boundary willows', '柳垂于双岸，近水则由芦杆标出浅滩。', 'Willows shade both banks and reeds mark the shallows.', () => willowGrove(b))
  group('levee', '柳堤归舍道', 'Willow levee lane', '沿南堤行到三根路桩，折西才见草舍门。', 'Three wayposts lead south before the lane turns west to the carriers’ house.', () => {
    b.plateFloor(-21, -15, 66, 104, 0, 'tan')
    b.plateFloor(-35, -15, 104, 110, 0, 'tan')
    b.plateFloor(-35, -21, 100, 104, 0, 'gray')
    b.plateFloor(-35, -21, 110, 112, 0, 'gray')
    for (const z of [71, 85, 99]) {
      b.place('brick-1x1', 'brown', -21, P, z)
      b.place('round-1x1-plate', 'tan', -21, P + H, z)
    }
  })
  group('fish-porch', '卸筐檐', 'Fish landing porch', '担筐人穿檐进栈，空筐靠北码放。', 'The fish hall opens onto a covered unloading apron.', () => {
    for (const x of [-12, -7]) for (const z of [4, 11]) {
      for (let n = 0; n < 8; n++) b.place('brick-1x1', n === 0 ? 'gray' : 'brown', x, P + n * H, z)
    }
    b.spanningDeck(-12, -6, 4, 12, 10, 'brown', roof)
  })
  // The newer timberwork is authored after the village. This preserves original
  // brick identifiers (including moved lodge pieces) rather than shifting every later ID.
  group('clerestories', '渡埠高窗木构', 'Quayside clerestories', '干鱼栈开长风窗，柳水祠上层收成密柱；茶棚和签筹房各留一圈高侧窗。', 'Drying racks need cross-breezes; paired shrine posts and tally-house clerestories have narrower openings.', () => {
    for (const [x, z, width, y, courses, lift] of [
      [-20, 8, 14, P, 6, 4], [20, 8, 18, P, 7, 6],
      [18, 34, 10, 2, 7, 7], [18, 58, 16, P, 6, 4],
    ]) {
      const base = y + courses * H
      const x0 = x - width / 2, x1 = x + width / 2
      for (const zz of [z - 5, z + 4]) {
        b.wallSegment({ axis: 'x', from: x0, to: x1, fixed: zz, thickness: 1, y0: base, courses: lift,
          color: (_, n) => n === 0 || n === lift - 1 ? 'brown' : z === 34 ? 'red' : 'tan',
          openings: [x0 + 2, x + 1].map(from => ({ from, to: from + (z === 34 ? 2 : 3),
            yStart: base + H, yEnd: base + (lift - 1) * H })) })
      }
      for (const xx of [x0, x1 - 1]) for (const zz of [z - 3, z + 2]) {
        for (let n = 0; n < lift; n++) b.place('brick-1x1', z === 34 ? 'red' : 'brown', xx, base + n * H, zz)
      }
    }
  })
  // Three distinct silhouettes on the old levee: mooring gear, a pollarded
  // willow, then a west-pointing lantern arm. No interaction or extra stops.
  group('levee-signs', '系舟石·堤柳·归舍灯', 'Mooring stone, bank willow and homeward lamp',
    '离渡口先过系舟石，半途有一株修枝柳，末段灯臂向西指着草舍。', 'Pass the mooring stone and the pollarded willow; the lamp arm points west to the cottage.', () => {
      b.place('brick-2x2', 'gray', -24, 0, 73)
      b.place('brick-round-2x2-axle', 'brown', -24, H, 73)
      b.place('plate-2x2', 'tan', -24, 2 * H, 73)
      b.place('plate-4x6', 'dark-green', -27, 0, 84)
      for (let i = 0; i < 3; i++) b.place('brick-round-2x2-axle', 'brown', -25, P + i * H, 85)
      b.place('plate-2x4', 'green', -26, 4, 85)
      b.place('plate-2x4', 'green', -25, 4.4, 84, 1)
      b.place('slope-2x2', 'green', -25, 4.8, 85)
      for (let i = 0; i < 4; i++) b.place('brick-1x1', i ? 'brown' : 'gray', -16, P + i * H, 103)
      b.place('brick-1x1', 'brown', -16, 5.2, 103)
      b.place('plate-1x4', 'brown', -19, 6.4, 103)
      b.place('round-1x1-plate', 'red', -19, 6.8, 103)
      b.place('brick-round-1x1', 'yellow', -19, 7.2, 103)
    })
  return { bricks: b.bricks, structures, steps, routes, anchors }
}
