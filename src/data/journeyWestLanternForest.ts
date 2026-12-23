import { ArchitectureBuilder, ARCH_BRICK_H as H, ARCH_PLATE_H as P } from '../lib/brickArchitecture'
import type { BrickColor, BrickStructure, BuildStep } from '../types/bricks'
import type { LongRoadDistrict } from './journeyWestLongRoad'

/** Pine Lantern Trail. West and east share the same elevation, but the old
 * road has been cut by the stream. The high span and the stepping ford are
 * both open. The lodges are real shortcuts, not gates on either route. */
const prefix = 'xy-atlas-lantern'
const point = (key: string, x: number, z: number, nameZh: string, nameEn: string, y = P) =>
  ({ id: prefix + '-' + key, nameZh, nameEn, x, y, z })
const west = point('west', 0, 0, '驿园东口', 'Courier Garden')
const fork = point('fork', 18, 0, '松灯岔口', 'Pine fork')
const high = point('high', 18, -10, '石桥路', 'Stone path')
const climb = point('climb', 24, -10, '上桥处', 'Bridge steps')
const bridge = point('bridge', 44, -10, '凌溪桥', 'High span', 4.4)
const foot = point('foot', 70, -10, '望崖口', 'Cliff turn')
const ledge = point('ledge', 70, -31, '听泉崖', 'Quiet ledge', 4.4)
const eastBend = point('east-bend', 76, 0, '归林弯', 'Forest bend')
const east = point('east', 90, 0, '出林道', 'Forest exit')
const low = point('low', 18, 18, '林下径', 'Low trail')
const ford = point('ford', 44, 18, '白石汀', 'White ford', .8)
const shelter = point('shelter', 76, 18, '听雨榭', 'Rain shelter', .8)
const keeper = point('keeper', 18, -26, '守灯庐', 'Lamp keeper’s lodge', .8)
const carver = point('carver', 18, 31, '刻木庐', 'Carver’s lodge', .8)
const routes = [
  [west, fork, high, climb, bridge, foot, point('arch', 76, -10, '东松口', 'Eastern pines'), eastBend, east],
  [fork, low, point('ford-bank', 34, 18, '汀西', 'West shoal'), ford,
    point('far-bank', 54, 18, '汀东', 'East shoal'), point('weather', 64, 18, '避雨径', 'Shelter lane'), shelter, eastBend],
  [high, keeper, point('oil-yard', 4, -26, '桐油架', 'Oil racks'), point('stone', 4, 0, '引路石', 'Trail stone')],
  [low, carver, point('timber', 34, 31, '木料场', 'Timber yard'), point('return', 34, 18, '汀西小径', 'Shoal lane')],
  [foot, point('cliff-stair', 70, -12, '登崖石阶前', 'Cliff foot'), ledge,
    point('bench', 60, -31, '松下座', 'Pine bench', 4.4)],
  [shelter, point('rain-gate', 76, 32, '南檐', 'South eaves'), point('dry', 64, 32, '晾蓑场', 'Drying yard'),
    point('porch', 64, 18, '避雨路', 'Refuge lane')],
]
const anchors = [...new Set(routes.flat())]
type Builder = ArchitectureBuilder

// Paved paths form two rings linked by the bridge and ford. Groves are on
// separate moss banks, not a solid square baseplate underneath the forest.
function trail(b: Builder) {
  for (const [x0, x1] of [[0, 22], [72, 90]]) b.plateFloor(x0, x1, -4, 4, 0, 'tan')
  for (const [x0, x1] of [[0, 38], [50, 90]]) {
    for (const z of [-14, 14]) b.plateFloor(x0, x1, z, z + 8, 0, 'tan')
  }
  for (const x of [14, 72]) {
    b.place('plate-2x8', 'gray', x, 0, -6)
    b.plateFloor(x, x + 8, 4, 14, 0, 'tan')
  }
  b.place('plate-2x6', 'tan', 1, 0, -6)
  b.plateFloor(1, 7, -30, -14, 0, 'tan')
  b.plateFloor(7, 28, -34, -18, 0, 'green')
  b.plateFloor(14, 22, -18, -14, 0, 'tan')
  b.plateFloor(6, 30, 22, 40, 0, 'green')
  b.plateFloor(30, 38, 22, 35, 0, 'tan')
  b.plateFloor(61, 67, 22, 35, 0, 'tan')
  b.plateFloor(67, 86, 22, 28, 0, 'green')
  b.plateFloor(67, 80, 28, 35, 0, 'tan')
  b.plateFloor(61, 67, 10, 14, 0, 'green')
  b.plateFloor(67, 72, 8, 14, 0, 'green')
  b.plateFloor(80, 86, 8, 14, 0, 'green')
  b.plateFloor(66, 74, -24, -14, 0, 'gray')
}

function creek(b: Builder) {
  for (let z = -40; z < 40; z += 8) {
    for (const x of [38, 44]) b.place('plate-6x8', 'blue', x, 0, z, 1)
  }
  for (const [x, z] of [[38, -32], [42, -26], [46, -21], [38, -5], [44, 2], [48, 6], [38, 10], [44, 23], [40, 28], [46, 36]]) {
    b.place('slope-2x2', 'gray', x, P, z, 2)
    b.place('tile-1x2', 'cyan', x, P, z + 2)
  }
  for (const [x, z] of [[34, -38], [50, -36], [34, -28], [50, -24], [34, 1], [50, -5],
    [34, 7], [50, 8], [50, 25], [34, 36]]) {
    b.place('plate-4x4', 'green', x, 0, z)
    b.place('brick-2x4', 'gray', x, P, z)
    b.place('slope-2x2', 'lego-72', x, 1.6, z)
    b.place('slope-2x2', 'gray', x + 2, 1.6, z, 1)
    b.place('plate-2x2', 'lego-28', x + 1, P, z + 2)
  }
  for (let x = 38; x < 50; x += 2) {
    b.place('plate-2x6', x % 4 === 0 ? 'gray' : 'white', x, P, 15, 1)
    if (x === 40 || x === 46) for (const z of [15, 20]) b.place('brick-round-1x1', 'gray', x, .8, z)
  }
}

function lamp(b: Builder, x: number, z: number, y = P, warm = true) {
  b.place('brick-1x1', 'gray', x, y, z)
  b.place('brick-round-1x1', 'brown', x, y + H, z)
  b.place('plate-1x1', 'black', x, y + 2 * H, z)
  b.place('brick-round-1x1', warm ? 'orange' : 'yellow', x, y + 2.8, z)
  b.place('cone-1x1-stop', warm ? 'red' : 'black', x, y + 4, z)
}

// Ten one-plate risers, then an open gap below the tie beams. Only the
// side strings support the planked span. The main stream stays visible.
function highSpan(b: Builder) {
  for (const x of [26, 54]) b.stairs({ x0: x, z0: -14, steps: 10, width: 8, y0: P,
    climbDirection: x === 26 ? '+x' : '-x', color: 'gray', stepTrimColor: 'brown' })
  for (const x of [36, 43, 52]) {
    for (const z of [-14, -8]) {
      for (let i = 0; i < 2; i++) b.place('brick-2x2', i === 0 ? 'gray' : 'brown', x, P + i * H, z)
    }
  }
  for (const z of [-14, -8]) {
    for (const x of [36, 44]) b.place('brick-2x8', 'brown', x, 2.8, z)
    b.place('brick-2x2', 'brown', 52, 2.8, z)
  }
  for (let x = 36; x < 54; x += 2) {
    b.place('plate-2x8', x % 6 ? 'brown' : 'tan', x, 4, -14, 1)
    for (const z of [-14, -7]) {
      b.place('brick-1x2', 'red', x, 4.4, z)
      b.place('plate-1x2', 'black', x, 5.6, z)
    }
  }
  for (const z of [-14, -7]) {
    for (const x of [36, 45, 53]) lamp(b, x, z, 6)
    for (const x of [27, 29, 31, 33, 55, 57, 59, 61]) {
      const y = P + P * (x < 36 ? x - 25 : 64 - x)
      b.place('brick-1x1', 'red', x, y, z)
      b.place('round-1x1-plate', 'black', x, y + H, z)
    }
  }
}

function lookout(b: Builder) {
  b.stairs({ x0: 66, z0: -24, steps: 10, width: 8, climbDirection: '-z', y0: P, color: 'gray', stepTrimColor: 'tan' })
  for (const x of [54, 62, 70]) {
    for (const z of [-38, -32]) b.place('plate-6x8', 'gray', x, 0, z)
    b.place('plate-2x8', 'gray', x, 0, -26)
    for (const dz of [-38, -32, -26]) for (let i = 0; i < 3; i++) {
      b.place('brick-2x8', i === 1 ? 'gray' : 'lego-72', x, P + i * H, dz)
    }
    for (let dx = 0; dx < 8; dx += 2) {
      b.place('plate-2x8', 'tan', x + dx, 4, -38, 1)
      b.place('plate-2x6', 'tan', x + dx, 4, -30, 1)
    }
  }
  for (const x of [54, 76]) for (const z of [-36, -34, -30, -28]) {
    for (let i = 0; i < 3; i++) b.place('brick-2x2', 'gray', x, P + i * H, z)
  }
  // Pitched outcrops flank the stair, without masking the cliff bench.
  for (const [x, z, n] of [[56, -24, 3], [60, -24, 2], [62, -20, 1], [74, -24, 4], [78, -28, 3], [78, -34, 2], [60, -42, 2], [70, -42, 3]]) {
    b.place('plate-4x4', 'green', x, 0, z)
    for (let i = 0; i < n; i++) for (const dz of [0, 2]) b.place('brick-2x4', i % 2 ? 'gray' : 'brown', x, P + i * H, z + dz)
    for (const dx of [0, 2]) b.place('slope-2x2', 'lego-72', x + dx, P + n * H, z, dx ? 1 : 3)
    b.place('plate-2x4', 'green', x, P + n * H, z + 2)
  }
  for (const z of [-38, -25]) {
    for (const x of [54, 58, 62, 74]) b.place('brick-1x4', 'brown', x, 4.4, z)
    if (z === -38) {
      for (const x of [66, 70]) b.place('brick-1x4', 'brown', x, 4.4, z)
    }
  }
  for (const x of [58, 62]) b.place('brick-1x2', 'brown', x, 4.4, -35, 1)
  b.place('plate-2x6', 'brown', 57, 5.6, -35)
  for (const x of [54, 77]) lamp(b, x, -31, 4.4, false)
  // A wind-crooked summit pine shelters the bench without cutting the view.
  for (let j = 0; j < 4; j++) b.place('brick-round-2x2-axle', 'brown', 74, 4.4 + j * H, -36)
  b.place('plate-2x8', 'brown', 69, 9.2, -36)
  b.place('plate-4x6', 'green', 68, 9.6, -37)
  b.place('brick-round-2x2-axle', 'brown', 74, 9.6, -36)
  b.place('plate-2x6', 'lego-28', 71, 10.8, -36)
  b.place('plate-4x4', 'green', 72, 11.2, -37)
  for (const z of [-37, -35]) b.place('slope-2x4', 'green', 72, 11.6, z, z === -37 ? 0 : 2)
  for (const z of [-37, -35]) b.place('slope-2x2', 'green', 68, 10, z, z === -37 ? 0 : 2)
  for (const x of [56, 64]) {
    b.place('plate-2x2', 'green', x, 4.4, -28)
    b.place('slope-2x2', 'gray', x, 4.8, -28, 2)
  }
}

function cabin(b: Builder, p: typeof keeper) {
  const artisan = p === carver
  const x = p.x
  const z = p.z
  const front = z + (artisan ? -6 : 5)
  const back = z + (artisan ? 5 : -6)
  const tile: BrickColor = artisan ? 'brown' : 'lego-72'
  const trim: BrickColor = artisan ? 'brown' : 'red'
  const wood = (_: number, i: number): BrickColor => i === 0 ? 'gray' : i === 5 ? 'brown' : i === 2 ? 'brown' : 'tan'
  const door = { yStart: .8, yEnd: 6.8 }
  b.plateFloor(x - 10, x + 10, z - 7, z + 7, P, 'tan')
  for (const fixed of [front, back]) {
    const windows = [x - 7, x + 3].map(from => ({ from, to: from + 4, yStart: 3.2, yEnd: 5.6 }))
    b.wallSegment({ axis: 'x', fixed, from: x - 9, to: x + 9, thickness: 1,
      courses: 11, color: wood, y0: .8, openings: fixed === front ? [...windows, { ...door, from: x - 2, to: x + 2 }] : windows })
    for (const dx of [-6, -4, 3, 5]) for (const y of [3.2, 4.4]) {
      b.place('brick-1x1', trim, x + dx, y, fixed)
    }
  }
  for (const fixed of [x - 9, x + 8]) {
    const exit = artisan === (fixed > x)
    b.wallSegment({ axis: 'z', fixed, from: z - 5, to: z + 5, thickness: 1, courses: 11, y0: .8, color: wood,
      openings: exit ? [{ ...door, from: z - 2, to: z + 2 }] : [] })
  }
  const porch = front + (artisan ? -1 : 1)
  for (const dx of [-9, -3, 2, 8]) {
    for (let j = 0; j < 10; j++) b.place('brick-1x1', j ? trim : 'gray', x + dx, .8 + j * H, porch)
  }
  for (const dx of [-7, 3]) {
    b.place('brick-1x4', 'gray', x + dx, .8, porch)
    b.place('plate-1x4', 'brown', x + dx, 2, porch)
    for (const d of [0, 2]) b.place('round-1x1-plate', artisan ? 'green' : 'orange', x + dx + d, 2.4, porch)
  }
  if (artisan) {
    // The long shaving bench, cut planks and a pair of half-finished owls.
    for (const dx of [-8, -3]) b.place('brick-1x2', 'brown', x + dx, .8, z, 1)
    b.place('plate-2x6', 'brown', x - 8, 2, z)
    for (const dx of [-8, -5]) {
      b.place('brick-round-2x2-axle', 'tan', x + dx, 2.4, z)
      b.place('brick-round-1x1', 'brown', x + dx, 3.6, z)
      b.place('round-1x1-plate', 'white', x + dx + 1, 3.6, z)
    }
    for (const dx of [-6, 1]) for (let j = 0; j < 4; j++) {
      b.place('plate-2x6', j % 2 ? 'tan' : 'brown', x + dx, .8 + j * P, z + 3)
    }
  } else {
    // Lamp-oil jars stand below a drying rack, their lids sorted by colour.
    for (const dx of [-7, 1]) {
      for (const d of [0, 5]) for (let j = 0; j < 3; j++) b.place('brick-1x2', 'brown', x + dx + d, .8 + j * H, z - 5, 1)
      b.place('plate-2x6', 'brown', x + dx, 4.4, z - 5)
      for (const d of [1, 3]) {
        b.place('brick-round-2x2-axle', 'brown', x + dx + d, .8, z - 5)
        b.place('plate-2x2', d === 1 ? 'red' : 'orange', x + dx + d, 2, z - 5)
        b.place('brick-round-1x1', 'orange', x + dx + d, 4.8, z - 5)
      }
    }
    for (const dz of [-1, 3]) b.place('brick-1x2', 'gray', x + 5, .8, z + dz)
    b.place('plate-2x6', 'green', x + 5, 2, z - 2, 1)
    b.place('tile-1x2', 'white', x + 5, 2.4, z - 2)
  }
  const cap = b.bricks.length
  for (const dx of [-9, 3]) b.place('brick-1x6', 'brown', x + dx, 12.8, porch)
  b.place('brick-1x6', trim, x - 3, 12.8, porch)
  b.spanningDeck(x - 10, x + 10, z - 7, z + 7, 14, 'brown')
  // Unequal slopes: the keeper has a steep tile roof to clear tall pines,
  // the carver a broad low roof with a shelf for drying shingles.
  const rows = artisan ? 4 : 6
  for (let j = 0; j < rows; j++) {
    const y = 14.8 + j * H
    for (const dx of [-10, -6, -2, 2, 6]) {
      b.place('slope-2x4', j ? tile : 'black', x + dx, y, z - 7 + j)
      b.place('slope-2x4', j ? tile : 'black', x + dx, y, z + 5 - j, 2)
    }
    if (j < 5) for (const fixed of [x - 9, x + 8]) b.wallSegment({
      axis: 'z', fixed, from: z - 5 + j, to: z + 5 - j, thickness: 1,
      y0: y, courses: 1, color: j % 2 === 0 ? trim : 'tan',
    })
  }
  const ridge = 14.8 + rows * H
  if (artisan) {
    for (const dx of [-10, -6, -2, 2, 6]) b.place('plate-4x6', 'brown', x + dx, ridge, z - 3, 1)
    for (const dx of [-9, -3, 3]) b.place('plate-2x6', 'tan', x + dx, ridge + P, z - 1)
    for (const dx of [-7, 5]) for (const y of [ridge + .8, ridge + 2]) b.place('brick-2x2', 'gray', x + dx, y, z - 1)
  } else {
    for (const dx of [-10, 0]) b.place('plate-2x10', 'black', x + dx, ridge, z - 1)
    for (const dx of [-10, 8]) {
      b.place('brick-round-2x2-axle', 'red', x + dx, ridge + P, z - 1)
      b.place('cone-2x2', 'yellow', x + dx, ridge + 1.6, z - 1)
    }
  }
  return cap
}

function refuge(b: Builder) {
  b.plateFloor(67, 85, 8, 28, P, 'gray')
  for (const x of [68, 82]) for (const z of [9, 15, 20, 25]) {
    if (x === 68 && (z === 15 || z === 20)) continue
    b.pillar({ x, z, y0: .8, courses: 11, baseColor: 'gray', color: 'brown', capitalColor: 'red' })
  }
  for (const z of [9, 25]) {
    for (const x of [72, 78]) b.pillar({ x, z, y0: .8, courses: 11, baseColor: 'gray', color: 'red', capitalColor: 'brown' })
    for (const x of [70, 80]) for (const y of [.8, 2]) b.place('brick-2x2', 'tan', x, y, z)
  }
  // Split windscreen facing the stream, with room to enter from the west.
  for (const z of [11, 21]) for (const y of [.8, 2]) b.place('brick-1x4', 'brown', 69, y, z, 1)
  for (const z of [11, 17, 22]) {
    b.wallSegment({ axis: 'z', fixed: 83, from: z, to: z + (z === 11 ? 4 : 3), thickness: 1,
      y0: .8, courses: 5, color: (_, i) => i === 2 ? 'brown' : 'tan' })
    b.place('brick-2x2', 'brown', 80, .8, z)
    b.place('plate-2x3', 'tan', 79, 2, z)
  }
  const cap = b.bricks.length
  b.spanningDeck(66, 86, 8, 28, 14, 'brown')
  for (let i = 0; i < 4; i++) {
    const y = 14.8 + H * i
    for (const z of [8, 12, 16, 20, 24]) {
      b.place('slope-2x4', i ? 'lego-72' : 'black', 66 + i, y, z, 3)
      b.place('slope-2x4', i ? 'lego-72' : 'black', 84 - i, y, z, 1)
    }
    for (const z of [9, 26]) b.wallSegment({ axis: 'x', fixed: z, from: 68 + i, to: 84 - i,
      thickness: 1, courses: 1, color: i % 2 ? 'tan' : 'brown', y0: y })
  }
  // A weathered raised vent over a charcoal collar. Keep the steep front
  // courses distinct from the lamp trail, where red and amber guide visitors.
  b.spanningDeck(70, 82, 8, 28, 19.6, 'gray')
  for (const z of [10, 16, 23]) for (const x of [73, 78]) b.place('brick-1x4', 'brown', x, 20.4, z, 1)
  for (const z of [8, 12, 16, 20, 24]) for (let i = 0; i < 2; i++) {
    const color = i === 0 ? 'lego-72' : 'black'
    if (i === 0) b.place('plate-4x6', 'brown', 73, 21.6, z)
    b.place('slope-2x4', color, 73 + i, 22 + H * i, z, 3)
    b.place('slope-2x4', color, 77 - i, 22 + H * i, z, 1)
  }
  for (const z of [8, 18]) b.place('plate-2x10', 'black', 75, 24.4, z, 1)
  return cap
}

// Different crown heights expose the lanterns below. Broad branches are
// interlocked across the trunk; no transparent leaves or light objects.
function pines(b: Builder) {
  for (const [x, z, n] of [
    [5, 8, 8], [11, 10, 5], [26, 0, 7], [31, 6, 5],
    [27, 11, 7], [34, -4, 9], [31, -18, 6], [32, -31, 7], [9, -38, 6],
    [23, -38, 8], [55, 5, 6], [62, 3, 8], [67, -2, 5], [86, 6, 5],
    [85, -18, 6], [85, -32, 7], [83, 35, 6], [75, 38, 8],
    [57, 27, 7], [54, 36, 8], [64, 38, 5], [4, 31, 7],
  ]) {
    const y = P + n * H
    b.place('plate-4x4', 'green', x - 2, 0, z - 2)
    for (let j = 0; j < n; j++) b.place('brick-round-2x2-axle', 'brown', x - 1, P + j * H, z - 1)
    b.place('plate-2x8', 'lego-28', x - 4, y, z - 1)
    b.place('plate-2x8', 'lego-28', x - 1, y + P, z - 4, 1)
    b.place('plate-4x6', 'green', x - 3, y + .8, z - 2)
    for (const dx of [-3, -1, 1]) for (const dz of [-2, 0]) {
      b.place('slope-2x2', 'green', x + dx, y + H, z + dz, dz === 0 ? 2 : 0)
    }
    b.place('plate-2x4', 'green', x - 2, y + 2.4, z - 1)
    b.place('slope-2x2', 'green', x - 2, y + 2.8, z - 1, 3)
    b.place('slope-2x2', 'green', x, y + 2.8, z - 1, 1)
    if (n >= 8) {
      b.place('brick-round-2x2-axle', 'brown', x - 1, y + 4, z - 1)
      b.place('plate-4x4', 'green', x - 2, y + 5.2, z - 2)
      for (const dz of [-2, 0]) b.place('slope-2x4', 'green', x - 2, y + 5.6, z + dz, dz ? 0 : 2)
    } else if (n === 7) {
      b.place('plate-2x6', 'lego-28', x - 1, y + 4, z - 3, 1)
      b.place('brick-round-2x2-axle', 'green', x - 1, y + 4.4, z - 1)
      b.place('cone-2x2', 'green', x - 1, y + 5.6, z - 1)
    } else if (n === 6) {
      b.place('plate-2x4', 'green', x - 1, y + 4, z - 2, 1)
      b.place('slope-2x2', 'green', x - 1, y + 4.4, z)
    } else b.place('cone-2x2', 'green', x - 1, y + 4, z - 1)
    if (n % 2) {
      for (const dx of [-4, 3]) {
        b.place('brick-round-1x1', 'orange', x + dx, y - H, z)
        b.place('round-1x1-plate', 'red', x + dx, y - 1.6, z)
      }
    }
  }
}

function markers(b: Builder) {
  // The keeper's side yard and the carver's short return have cargo,
  // not dead-end paving. Keep all supplies off both three-stud paths.
  for (const z of [-23, -20]) {
    b.place('brick-round-2x2-axle', 'brown', 6, P, z)
    b.place('plate-2x2', 'red', 6, 1.6, z)
    b.place('brick-round-1x1', 'orange', 6, 2, z)
    b.place('brick-1x2', 'brown', 1, P, z, 1)
    b.place('plate-1x2', 'tan', 1, 1.6, z, 1)
  }
  for (const x of [30, 36]) for (let i = 0; i < 3; i++) {
    b.place('brick-2x4', i === 1 ? 'brown' : 'tan', x, P + H * i, 25, 1)
  }
  for (const x of [7, 12, 21, 73, 81, 86]) {
    lamp(b, x, -4, P, x % 2 === 0)
    lamp(b, x, 3, P, x % 2 !== 0)
  }
  for (const x of [11, 21, 24, 64, 78, 84]) for (const z of [-14, -7]) lamp(b, x, z, P, z === -14)
  for (const x of [14, 21, 29, 36, 51, 58, 61]) for (const z of [14, 21]) lamp(b, x, z, P, false)
}

export function buildLanternForest(zh = true) {
  const b = new ArchitectureBuilder(prefix)
  const structures: BrickStructure[] = []
  const steps: BuildStep[] = []
  function group(p: typeof west, cn: string, en: string, build: (b: Builder) => void | number) {
    const start = b.bricks.length
    const roof = build(b)
    const id = 'struct-' + p.id
    const name = zh ? p.nameZh : p.nameEn
    const description = zh ? cn : en
    const brickIds = b.bricks.slice(start).map(part => part.id)
    structures.push({ id, name, description, brickIds,
      ...(typeof roof === 'number' ? { roofBrickIds: brickIds.slice(roof - start) } : {}) })
    steps.push({ id: 'step-' + id, title: zh ? '搭建' + name : 'Build ' + name, description, brickIds })
  }
  group(fork, '北路登桥，南路涉汀，两条路在林东重合。', 'Two paths meet east of the stream.', trail)
  group(ford, '溪水退时，白石露出水面。', 'White stepping stones rise above the shallow stream.', creek)
  group(bridge, '两排红栏杆之间，石阶通往架在溪上的木桥。', 'Stone steps lead up to a timber bridge with red rails.', highSpan)
  group(ledge, '循石阶登顶，松下长凳对着深谷。', 'A quiet bench overlooks the ravine.', lookout)
  group(keeper, '檐下晒灯，架下收好一排桐油罐。', 'Lamp oil is stored beneath the drying shelf.', b => cabin(b, keeper))
  group(carver, '案上刻了一对木鸮，侧门通往木料场。', 'Two unfinished owls sit on the bench by the timber yard.', b => cabin(b, carver))
  group(shelter, '三面开敞，东墙背风，檐下可歇脚。', 'A windbreak shelters the seats in this three-sided pavilion.', refuge)
  group(point('pines', 0, 0, '挂灯松林', 'Lantern pines'), '松枝高低错落，枝下悬着路灯。', 'Lamp shades hang beneath overlapping branches.', pines)
  group(point('lamps', 0, 0, '引路灯', 'Trail lamps'), '临溪一线黄灯引人去浅汀。', 'Yellow lamps guide walkers to the ford.', markers)
  // Working porches grow sideways from the existing doors, not into the trail.
  // The canopy belongs to the yard itself so a player looking down sees the workbench.
  const oilYard = anchors.find(p => p.id === prefix + '-oil-yard')!
  const timberYard = anchors.find(p => p.id === prefix + '-timber')!
  group(oilYard, '穿过卸油檐，沿干地推车送油。', 'A covered yard keeps the oil delivery dry.', b => {
    for (const x of [1, 7]) for (const z of [-30, -24]) {
      for (let n = 0; n < 7; n++) b.place('brick-1x1', n === 0 ? 'gray' : 'brown', x, P + n * H, z)
    }
    const cap = b.bricks.length
    b.spanningDeck(1, 8, -30, -22, 8.8, 'brown')
    b.place('plate-2x6', 'tan', 2, 9.6, -27)
    return cap
  })
  group(timberYard, '廊下通向木料场，靠边留一道卸货架。', 'Timber passes under a shallow, open-sided shed.', b => {
    for (const x of [28, 35]) {
      for (let n = 0; n < 6; n++) b.place('brick-1x1', n === 0 ? 'gray' : 'brown', x, P + n * H, 34)
    }
    const cap = b.bricks.length
    b.spanningDeck(28, 36, 30, 35, 7.6, 'brown')
    b.place('plate-2x8', 'tan', 28, 8.4, 33)
    return cap
  })
  return { bricks: b.bricks, structures, steps, anchors, routes } satisfies LongRoadDistrict
}
