import { ArchitectureBuilder, ARCH_BRICK_H as H, ARCH_PLATE_H as P } from '../lib/brickArchitecture'
import type { SceneCheckpoint } from '../lib/sceneArchitectureRoutes'
import type { BrickColor, BrickStructure, BuildStep, PlacedBrick } from '../types/bricks'

type Builder = ArchitectureBuilder
const roof = { tag: 'roof' } as const
// The stair uses several widths of stone, not all available in LDraw 71/72.
const rock: readonly BrickColor[] = ['gray', 'dark-gray', 'gray', 'light-gray']
const weathered = (x: number, z: number): BrickColor => (x * 7 + z * 3) % 6 === 0 ? 'tan' : 'gray'

function passPaths() {
  const point = (key: string, x: number, z: number, nameZh: string, nameEn: string, y = P) =>
    ({ id: 'xy-pass-' + key, x, y, z, nameZh, nameEn })
  const entry = point('entry', 0, 0, '东来山口', 'East pass road')
  const east = point('east-fork', -14, 0, '高低路牌', 'High and low fork')
  const saddle = point('saddle', -41, 0, '卧风垭口', 'Wind saddle', 6.8)
  const crest = point('crest', -53, 0, '望崖石', 'Crag overlook', 6.8)
  const west = point('west-fork', -76, 0, '西坡合路', 'West footpath')
  const exit = point('exit', -96, 0, '云门西路', 'West cloud road')
  const waystation = point('waystation', -14, 16, '添水灶', 'Pilgrim hearth')
  const store = point('store', -23, 19, '炭房', 'Charcoal store')
  const beacon = point('beacon', -41, -18, '风讯灯', 'Weather beacon', 6.8)
  const shelter = point('shelter', -64, 18, '过崖亭', 'Cliff shelter', 6.8)
  const lower = point('lower-bridge', -45, -34, '一线峡桥', 'Gorge bridge', 2.8)
  const routes = [
    [entry, east, saddle, crest, west, exit],
    [east, point('east-gorge', -14, -34, '东峡口', 'East gorge'), lower,
      point('west-gorge', -76, -34, '西峡口', 'West gorge'), west],
    [saddle, beacon],
    [crest, point('watch-turn', -53, 18, '崖桥东头', 'Cliff bridge', 6.8), shelter],
    [east, waystation, point('store-turn', -14, 19, '添水房内廊', 'Hearth corridor'), store],
  ] satisfies SceneCheckpoint[][]
  return { anchors: [entry, east, saddle, crest, west, exit, waystation, store, beacon, shelter, lower], routes }
}

function causeway(b: Builder) {
  b.plateFloor(-19, 0, -3, 3, 0, weathered)
  b.plateFloor(-96, -72, -3, 3, 0, weathered)
  b.plateFloor(-17, -11, -37, -3, 0, weathered)
  b.plateFloor(-80, -73, -37, -3, 0, weathered)
  b.plateFloor(-19, -17, -37, -31, 0, weathered)
  b.plateFloor(-73, -60, -37, -31, 0, weathered)
  // The two posts contrast east-west paths against the grey shale.
  for (const [x, z] of [[-8, 4], [-80, 4]]) {
    b.place('plate-4x4', 'gray', x, 0, z)
    b.pillar({ x: x + 1, z: z + 1, y0: P, courses: 4, color: 'brown', baseColor: 'gray' })
    b.place('plate-2x6', 'brown', x - 2, 5.2, z + 1)
    for (const i of [0, 2, 4]) b.place('tile-2x2', i === 2 ? 'brown' : 'yellow', x - 2 + i, 5.6, z + 1)
  }
}

/** Wedges are cut in visible layers of shale, not a filled hill of identical
 * plates. Courses are staggered; the last shallow riser remains a true plate. */
function solidStair(b: Builder, x0: number, x1: number, z0: number, z1: number, climbEast: boolean) {
  b.plateFloor(x0, x1, z0, z1, 0, 'gray')
  for (let i = 1; i <= x1 - x0; i++) {
    const x = climbEast ? x0 + i - 1 : x1 - i
    const courses = Math.floor(i / 3)
    for (let j = 0; j < courses; j++) {
      b.wallSegment({ axis: 'z', fixed: x, from: z0, to: z1, y0: P + j * H,
        courses: 1, thickness: 1, color: rock[(i + j) % rock.length] })
    }
    for (let j = 0; j < i % 3; j++) b.plateFloor(x, x + 1, z0, z1, P + (3 * courses + j) * P, weathered)
  }
}

function shaleLedge(b: Builder, x0: number, x1: number, z0: number, z1: number, pave = true) {
  b.plateFloor(x0, x1, z0, z1, 0, 'gray')
  for (let i = 0; i < 5; i++) {
    for (let z = z0; z < z1; z += 2) {
      b.wallSegment({ axis: 'x', fixed: z, from: x0, to: x1, y0: P + i * H, courses: 1,
        color: (x) => (x + 2 * z + i * 3) % 7 === 0 ? 'light-gray' : rock[i % rock.length] })
    }
  }
  if (pave) b.plateFloor(x0, x1, z0, z1, 6.4, weathered)
}

function ridge(b: Builder) {
  solidStair(b, -35, -19, -4, 4, false)
  solidStair(b, -72, -56, -4, 4, true)
  shaleLedge(b, -56, -35, -6, 6)
  for (const z of [-6, 5]) {
    for (const x of [-50, -46, -36]) {
      b.place('brick-1x1', 'gray', x, 6.8, z)
      b.place('round-1x1-plate', 'white', x, 8, z)
    }
  }
  for (const [x, z] of [[-56, -10], [-54, -14], [-48, 7], [-42, 7], [-36, 6], [-31, -10], [-29, 6], [-70, -9], [-71, 5]]) {
    b.place('plate-4x6', 'gray', x, 0, z)
    b.place('slope-2x4', 'dark-gray', x, P, z)
    b.place('brick-2x2', 'gray', x + 2, P, z + 2)
    b.place('slope-2x2', 'gray', x + 4, P, z)
    b.place('slope-2x2x3', 'gray', x + 2, 1.6, z + 2, 1)
  }
}

function gorge(b: Builder) {
  // Four piers frame three dry views through the river bridge.
  solidStair(b, -25, -19, -37, -31, false)
  solidStair(b, -60, -54, -37, -31, true)
  for (const z of [-37, -35, -33]) {
    for (const x of [-54, -45, -37, -27]) {
      b.place('brick-2x2', 'gray', x, 0, z)
      b.place('brick-2x2', 'gray', x, 1.2, z)
    }
    for (const [x, len] of [[-54, 10], [-44, 8], [-36, 8], [-28, 2]]) {
      b.place('plate-2x' + len, 'brown', x, 2.4, z)
    }
    for (const x of [-52, -43, -40, -35, -32, -29]) b.place('plate-2x2', 'blue', x, 0, z)
  }
  for (const z of [-37, -32]) {
    for (const x of [-54, -45, -37, -27]) {
      b.place('brick-1x1', 'brown', x, 2.8, z)
      b.place('round-1x1-plate', 'tan', x, 4, z)
    }
    for (const x of [-53, -51, -49, -47, -44, -42, -40, -36, -34, -32, -30]) {
      b.place('plate-1x2', 'brown', x, 2.8, z)
    }
  }
  for (const x of [-53, -44, -35]) {
    b.place('plate-6x8', 'cyan', x, 0, -43)
    b.plateFloor(x, x + 8, -31, -26, 0, 'blue')
  }
  b.plateFloor(-37, -29, -25, -10, 0, (x, z) => (x + z) % 3 ? 'blue' : 'cyan')
  b.plateFloor(-52, -45, -25, -14, 0, 'blue')
}

function beaconRock(b: Builder) {
  shaleLedge(b, -45, -37, -26, -6)
  for (const z of [-25, -21, -17, -13, -9]) {
    for (const x of [-45, -38]) b.place('brick-1x1', 'gray', x, 6.8, z)
  }
  for (const x of [-44, -40]) {
    b.place('brick-2x4', 'gray', x, 6.8, -24)
    b.place('plate-2x4', 'brown', x, 8, -24)
    b.pillar({ x: x + 1, z: -24, y0: 8.4, courses: 5, color: 'brown', capitalColor: 'red' })
  }
  for (const z of [-24, -23]) b.place('brick-1x6', 'brown', -43, 14.4, z)
  b.place('plate-2x6', 'gray', -44, 15.6, -24)
  for (const x of [-43, -41]) {
    b.place('slope-2x2', 'yellow', x, 16, -24)
    b.place('brick-1x1', 'yellow', -41, 13.2, x === -43 ? -24 : -23)
  }
}

// Bound the shelter's roof tightly enough that a hiker on the uncovered
// bridge never hides it. This same low bell roof covers the valley rooms.
function canopy(b: Builder, x0: number, x1: number, z0: number, z1: number, y: number, color: BrickColor) {
  b.spanningDeck(x0, x1, z0, z1, y, 'brown', roof)
  for (let x = x0; x < x1; x += 2) {
    for (let z = z0; z < z1; z += 2) {
      const edge = z === z0 || z === z1 - 2
      b.place(edge ? 'slope-2x2' : 'brick-2x2', color, x, y + .8, z, z === z0 ? 0 : 2, roof)
      if (z === z0 + 2 || z === z1 - 4) b.place('slope-2x2', color, x, y + 2, z, z === z0 + 2 ? 0 : 2, roof)
      if (z === z0 + 4) b.place('plate-2x2', 'gray', x, y + 3.2, z, 0, roof)
      if (z > z0 + 2 && z < z1 - 4) b.place('brick-2x2', color, x, y + 2, z, 0, roof)
    }
  }
}

function shelter(b: Builder) {
  // Southward shoulder to the actual timber rail bridge and open-sided room.
  shaleLedge(b, -56, -50, 6, 22, false)
  shaleLedge(b, -72, -62, 14, 24, false)
  // Leave a stud-wide socket in each ledge's top course for the decking.
  b.plateFloor(-55, -50, 6, 22, 6.4, weathered)
  b.plateFloor(-56, -55, 6, 15, 6.4, weathered)
  b.plateFloor(-56, -55, 21, 22, 6.4, weathered)
  b.plateFloor(-72, -63, 14, 24, 6.4, weathered)
  b.plateFloor(-63, -62, 14, 15, 6.4, weathered)
  b.plateFloor(-63, -62, 21, 24, 6.4, weathered)
  for (const z of [15, 17, 19]) b.place('plate-2x8', 'brown', -63, 6.4, z)
  for (const z of [15, 20]) {
    for (const x of [-62, -59, -56]) {
      b.place('brick-1x1', 'brown', x, 6.8, z)
      b.place('round-1x1-plate', 'tan', x, 8, z)
    }
  }
  for (const x of [-71, -65]) {
    for (const z of [14, 21]) b.pillar({ x, z, y0: 6.8, courses: 6, color: 'brown', baseColor: 'gray', capitalColor: 'red' })
  }
  b.wallSegment({ axis: 'z', fixed: -72, from: 14, to: 24, y0: 6.8, courses: 6, thickness: 1,
    color: (_, i) => i < 2 ? 'gray' : 'tan',
    openings: [{ from: 17, to: 21, yStart: 9.2, yEnd: 12.8 }] })
  for (const x of [-69, -67]) {
    b.place('brick-2x2', 'brown', x, 6.8, 22)
    b.place('plate-2x2', 'tan', x, 8, 22)
  }
  canopy(b, -74, -62, 14, 24, 14, 'black')
}

function wayside(b: Builder) {
  b.plateFloor(-18, -10, 3, 12, 0, 'tan')
  b.plateFloor(-28, -4, 12, 26, 0, 'gray')
  const color = (_: number, i: number) => i === 0 ? 'gray' : i === 5 ? 'brown' : 'tan'
  const door = (from: number, to: number) => [{ from, to, yStart: P, yEnd: 7.6 }]
  b.wallSegment({ axis: 'x', fixed: 12, from: -27, to: -5, y0: P, courses: 6, color, openings: door(-17, -11) })
  b.wallSegment({ axis: 'x', fixed: 24, from: -27, to: -5, y0: P, courses: 6, color })
  for (const x of [-27, -18, -7]) b.wallSegment({
    axis: 'z', fixed: x, from: 14, to: 24, y0: P, courses: 6, color,
    openings: x === -18 ? door(16, 22) : [{ from: 16, to: 22, yStart: 2.8, yEnd: 6.4 }],
  })
  b.place('brick-2x4', 'gray', -12, P, 21)
  b.place('plate-2x4', 'tan', -12, 1.6, 21)
  b.place('brick-round-2x2-axle', 'black', -11, 2, 21)
  b.place('plate-2x2', 'gray', -11, 3.2, 21)
  for (const x of [-25, -22, -10]) for (const z of [14, 22]) {
    if (x === -10 && z === 22) continue
    b.place('brick-round-2x2-axle', 'brown', x, P, z)
    b.place('plate-2x2', 'tan', x, 1.6, z)
    b.place('round-1x1-plate', 'brown', x, 2, z)
  }
  canopy(b, -28, -4, 12, 26, 7.6, 'lego-72')
  for (const y of [10.8, 12]) b.place('brick-2x2', 'gray', -10, y, 18, 0, roof)
  b.place('plate-2x2', 'black', -10, 13.2, 18, 0, roof)
}

function pine(b: Builder, x: number, z: number, courses: number) {
  b.place('plate-4x6', 'green', x - 2, 0, z - 1)
  b.pillar({ x, z, y0: P, courses, round: true, color: 'brown' })
  const fall = P + courses * H
  b.place('plate-2x6', 'lego-28', x - 2, fall, z)
  b.place('slope-2x2', 'green', x - 2, fall + P, z, 3)
  b.place('brick-2x2', 'brown', x, fall + P, z)
  b.place('slope-2x2', 'green', x + 2, fall + P, z, 1)
  b.place('plate-4x4', 'lego-28', x - 1, fall + 1.6, z - 1)
  b.place('brick-2x2', 'green', x, fall + 2, z)
  b.place('slope-1x2', 'green', x - 1, fall + 2, z - 1, 1)
  b.place('slope-1x2', 'green', x + 2, fall + 2, z - 1, 1)
  b.place('plate-2x2', 'green', x, fall + 3.2, z)
  b.place('slope-2x2', 'green', x, fall + 3.6, z, 3)
}

function screeShelf(b: Builder, x: number, z: number, tall: boolean) {
  b.plateFloor(x, x + 12, z, z + 8, 0, 'gray')
  for (const [i, [left, right, front, back]] of [[0, 12, 0, 8], [2, 12, 0, 6], [2, 10, 0, 6],
    [4, 10, 0, 4], [4, 8, 0, 4], [4, 8, 0, 2]].entries()) {
    if (!tall && i > 3) break
    for (let j = front; j < back; j += 2) {
      b.wallSegment({ axis: 'x', fixed: z + j, from: x + left, to: x + right, y0: P + i * H,
        courses: 1, color: (n) => (i * 2 + n) % 5 === 0 ? 'tan' : rock[i % rock.length] })
    }
  }
  if (tall) {
    b.place('slope-2x2x3', 'gray', x + 4, 7.6, z, 3)
    b.place('slope-2x2', 'lego-72', x + 6, 7.6, z, 1)
  }
  b.place('slope-2x4', 'gray', x + 8, 1.6, z + 6, 2)
}

function scree(b: Builder) {
  // The tree line only returns below the two shoulders. Their silhouettes
  // are intentionally asymmetric: one flat shelf, one detached needle.
  screeShelf(b, -95, -20, false)
  screeShelf(b, -23, 35, true)
  screeShelf(b, -70, 33, false)
  for (const [x, z, h] of [[-85, -44, 5], [-72, -43, 4], [-19, -44, 3],
    [-91, 12, 5], [-83, 22, 4], [-35, 29, 3], [-28, 41, 4], [-4, 32, 5]]) {
    pine(b, x, z, h)
  }
  // Snow does not bleach the traversable path. A few pale chips collect in
  // the shaded notch, while the red ridge lamps point out the high stairs.
  for (const [x, z] of [[-67, -13], [-64, -28], [-58, 28], [-39, 13], [-31, 31], [-16, 31], [-89, -26]]) {
    b.place('plate-2x4', 'gray', x, 0, z)
    b.place('slope-cheese-1x1', 'white', x + 1, .4, z)
    b.place('tile-1x2', 'white', x + 2, .4, z + 1)
  }
}

export function buildHighPass(zh = true) {
  const bricks: PlacedBrick[] = [], structures: BrickStructure[] = [], steps: BuildStep[] = []
  function add(key: string, name: string, description: string, assemble: (b: Builder) => void) {
    const b = new ArchitectureBuilder('xy-pass-' + key)
    assemble(b)
    const id = 'struct-xy-pass-' + key
    const brickIds = b.bricks.map(p => p.id)
    const roofBrickIds = b.getRoofBrickIds()
    bricks.push(...b.bricks)
    structures.push({ id, name, description, brickIds, ...(roofBrickIds.length ? { roofBrickIds } : {}) })
    steps.push({ id: 'step-' + id, title: zh ? '搭建' + name : 'Build ' + name, description, brickIds })
  }
  add('approach', zh ? '两路山口' : 'Two Roads Pass',
    zh ? '石阶越垭口，谷路过峡桥。西坡再合成一路。' : 'The stone steps climb to the saddle. The lower path crosses the gorge. Both meet again on the west slope.', causeway)
  add('ridge', zh ? '卧风垭口' : 'Wind saddle',
    zh ? '淡灰页岩露出数处断层，两拨石阶盘入风口。' : 'Grey shale breaks into ledges along the steps to the exposed saddle.', ridge)
  add('gorge', zh ? '一线峡桥' : 'Gorge bridge',
    zh ? '木板下露出三道水光。沿低路走，可避开垭口的横风。' : 'Water shines through three openings beneath the deck. The low crossing shelters you from the wind.', gorge)
  add('beacon', zh ? '风讯台' : 'The wind beacon',
    zh ? '登上垭口再朝北，风讯灯正好看得见西侧坡道。' : 'Head north from the saddle to the signal lamps above the west road.', beaconRock)
  add('shelter', zh ? '过崖亭' : 'Cliff bridge shelter',
    zh ? '崖亭不挡道，桥上可看峡底，亭里有背风长凳。' : 'Look down into the gorge from the timber bridge, then rest on the sheltered bench.', shelter)
  add('wayside', zh ? '添水山驿' : 'Pilgrim waystation',
    zh ? '驿站有灶、有炭房，门槛和廊道都能直接走过。' : 'The hearth and charcoal room are connected by an open corridor.', wayside)
  add('scree', zh ? '风口碎岩和松线' : 'Scree and treeline',
    zh ? '山风把松枝压向一侧，薄雪只留在背阴的碎岩上。' : 'Wind bends the branches to one side; the last snow lies on shaded scree.', scree)
  return { bricks, structures, steps, ...passPaths() }
}
