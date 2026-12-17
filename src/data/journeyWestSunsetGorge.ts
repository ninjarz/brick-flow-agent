import { ArchitectureBuilder, ARCH_BRICK_H as H, ARCH_PLATE_H as P } from '../lib/brickArchitecture'
import type { BrickStructure, BuildStep } from '../types/bricks'

/**
 * Sunset Gorge / 落霞峡. Two crossings, a low caravan ford and a higher
 * gallery where travellers can check the sky from the sheltered west bank.
 * Local x [-94,0), z [-43,43); the road is level at both ends.
 */
const prefix = 'xy-atlas-sunset'
const point = (key: string, x: number, z: number, nameZh: string, nameEn: string, y = P) =>
  ({ id: prefix + '-' + key, x, y, z, nameZh, nameEn })
const east = point('east', 0, 0, '东峡口', 'East mouth')
const west = point('west', -94, 0, '西峡口', 'West mouth')
const ford = point('ford', -46, 0, '落霞渡', 'Sunset ford', 1.6)
const foot = point('foot', -67, 0, '望星阶下', 'Star stair')
const teaFork = point('tea-fork', -20, 0, '茶寮岔路', 'Tea fork')
const hostelFork = point('hostel-fork', -72, 0, '宿崖岔路', 'Cliff fork')
const tea = point('tea', -20, -22, '檐下茶寮', 'Overhang tearoom', .8)
const hostel = point('hostel', -72, -22, '听泉客舍', 'Waterfall lodge', .8)
const weather = point('weather', -20, 25, '候风亭', 'Weather shelter', .8)
const stars = point('stars', -67, 25, '望星坪', 'Star terrace', 5.2)
const bridge = point('bridge', -46, 25, '听雨栈道', 'Rain gallery', 5.2)
const bend = point('bend', -90, 0, '西坡入口', 'West ramp')
const routes = [
  [east, teaFork, ford, foot, hostelFork, bend, west],
  [foot, stars, bridge, weather, teaFork],
  [bend, point('west-step', -90, 25, '回山阶', 'Return stair'), stars],
  [teaFork, tea],
  [hostelFork, hostel],
  [tea, point('tea-turn', -20, -10, '茶寮前', 'Tea lane'), point('east-pool', -34, -10, '东岸灯', 'Eastern lamp'), point('east-bank', -34, 0, '东岸', 'East bank')],
  [hostel, point('hostel-turn', -72, -10, '客舍前', 'Lodge lane'), point('west-pool', -58, -10, '西岸灯', 'Western lamp'), point('west-bank', -58, 0, '西岸', 'West bank')],
]

// Lay only the paths and landings. The stream occupies the twelve studs
// between banks; the lower and upper spans are built separately above it.
function roads(b: ArchitectureBuilder) {
  b.plateFloor(-94, -52, -4, 4, 0, 'tan')
  b.plateFloor(-40, 0, -4, 4, 0, 'tan')
  b.plateFloor(-52, -40, -42, 42, 0, 'blue')
  for (const [x, z] of [[-50, -21], [-46, -18], [-49, -15], [-52, -9], [-44, -7], [-48, 7],
    [-52, 11], [-44, 14], [-48, 18], [-50, 31], [-44, 34], [-49, 37]]) {
    b.place('plate-2x4', 'cyan', x, P, z)
  }
  for (const x of [-72, -20]) {
    b.plateFloor(x - 3, x + 3, -14, -4, 0, 'tan')
    b.plateFloor(x - 12, x + 12, -30, -14, 0, 'gray')
  }
  b.plateFloor(-70, -64, 4, 17, 0, 'gray')
  b.plateFloor(-91, -85, 4, 22, 0, 'tan')
  b.plateFloor(-91, -76, 22, 28, 0, 'gray')
  b.plateFloor(-23, -17, 4, 18, 0, 'tan')
  b.plateFloor(-40, -28, 22, 28, 0, 'gray')
  b.plateFloor(-28, -10, 18, 32, 0, 'tan')
  b.plateFloor(-28, -10, 18, 32, P, 'tan')
}

function fordStones(b: ArchitectureBuilder) {
  for (const x of [-55, -40]) {
    b.stairs({ x0: x, z0: -4, width: 8, steps: 3, climbDirection: x < -50 ? '+x' : '-x', y0: P, color: 'gray' })
  }
  for (const x of [-52, -48, -44]) b.place('plate-4x8', 'gray', x, P, -4, 1)
  b.spanningDeck(-52, -40, -4, 4, .8, 'gray')
  for (const x of [-52, -42]) for (const z of [-4, 3]) {
    b.place('brick-1x2', 'brown', x, 1.6, z)
    b.place('plate-1x2', 'tan', x, 2.8, z)
  }
}

function highBridge(b: ArchitectureBuilder) {
  // Three trestles carry the road. Each bank has a stair and its own
  // landing, so both crossings still work independently from the paths.
  b.stairs({ x0: -40, z0: 22, width: 6, steps: 12, climbDirection: '-x', y0: P, color: 'gray' })
  for (const x of [-58, -50, -42]) {
    for (const z of [22, 26]) {
      if (x < -52) {
        b.place('plate-2x2', 'gray', x, 0, z)
      }
      b.place('plate-2x2', 'gray', x, P, z)
      b.pillar({ x, z, y0: .8, courses: 3, color: 'brown', baseColor: 'gray' })
    }
  }
  b.spanningDeck(-58, -40, 22, 28, 4.4, 'brown')
  for (const z of [22, 27]) {
    for (const x of [-58, -53, -48, -43]) {
      b.place('brick-1x2', 'brown', x, 5.2, z)
      b.place('brick-1x2', 'red', x, 6.4, z)
    }
    for (const x of [-58, -52, -46]) b.place('brick-1x6', 'brown', x, 7.6, z)
    for (const x of [-58, -42]) b.place('brick-round-1x1', 'trans-orange', x, 8.8, z)
  }
}

// The southern rim is stepped for seating. The northern half remains open
// for the approach and the cross-canyon path carries straight through.
function starTerrace(b: ArchitectureBuilder) {
  b.stairs({ x0: -70, z0: 5, width: 6, steps: 12, climbDirection: '+z', y0: P, color: 'gray' })
  b.stairs({ x0: -88, z0: 22, width: 6, steps: 12, climbDirection: '+x', y0: P, color: 'gray' })
  b.spanningDeck(-76, -58, 17, 33, 0, 'gray')
  for (const z of [17, 31]) b.wallSegment({ from: -76, to: -58, fixed: z, axis: 'x',
    y0: .8, courses: 3, color: (_, j) => j === 1 ? 'tan' : 'gray' })
  for (const x of [-76, -68, -60]) b.wallSegment({ from: 19, to: 31, fixed: x, axis: 'z',
    y0: .8, courses: 3, color: (_, j) => j === 1 ? 'tan' : 'gray' })
  b.spanningDeck(-76, -58, 17, 33, 4.4, 'tan')
  for (const x of [-76, -62]) {
    for (const z of [28, 30]) {
      b.place('brick-2x4', 'gray', x, 5.2, z)
      if (z === 30) b.place('brick-2x4', 'brown', x, 6.4, z)
    }
  }
  // Stagger the two sides out, then back in, around the blue globe.
  // The low meridian base leaves the cross-terrace path clear.
  b.place('brick-2x8', 'lego-72', -71, 5.2, 29)
  b.place('plate-2x6', 'black', -70, 6.4, 29)
  b.place('plate-2x6', 'yellow', -70, 6.8, 29)
  for (const [row, span] of [4, 5, 6, 6, 6, 5, 4].entries()) {
    for (const x of [-67 - span, -69 + span]) {
      b.place('brick-2x2', 'yellow', x, 7.2 + row * H, 29)
    }
  }
  b.place('plate-2x6', 'yellow', -70, 15.6, 29)
  b.place('plate-2x4', 'yellow', -69, 16, 29)
  for (const y of [7.2, 8.4]) b.place('brick-round-2x2-axle', 'black', -68, y, 29)
  b.place('plate-2x4', 'blue', -69, 9.6, 29)
  b.place('plate-4x4', 'blue', -69, 10, 28)
  b.place('plate-2x6', 'yellow', -70, 10.4, 29)
  b.place('plate-4x4', 'cyan', -69, 10.8, 28)
  b.place('plate-2x4', 'blue', -69, 11.2, 29)
  b.place('cone-2x2', 'blue', -68, 11.6, 29)
  // Meridian indicators flank the open observing floor.
  for (const x of [-75, -62]) {
    b.place('brick-2x2', 'gray', x, 5.2, 19)
    b.place('brick-round-2x2-axle', 'brown', x, 6.4, 19)
    b.place('cone-2x2', 'yellow', x, 7.6, 19)
  }
}

// The serving room opens to the waterfall and to the road. A lean slate
// veranda projects beyond both glazing and the higher sandstone back wall.
function cliffTeahouse(b: ArchitectureBuilder) {
  b.plateFloor(-30, -10, -29, -15, P, 'tan')
  b.plateFloor(-32, -30, -29, -15, P, 'gray')
  // Back bench wall and two heavy piers carry the narrow rock cap.
  b.wallSegment({ axis: 'x', fixed: -29, from: -30, to: -10, y0: .8, courses: 6,
    color: (_, j) => j === 2 ? 'tan' : 'gray' })
  b.wallSegment({ axis: 'z', fixed: -12, from: -27, to: -19, y0: .8, courses: 6,
    color: (_, j) => j === 2 ? 'tan' : 'gray',
    openings: [{ from: -25, to: -21, yStart: 3.2, yEnd: 6.8 }] })
  for (const [x, z] of [[-31, -27], [-31, -19], [-25, -17], [-17, -17], [-12, -17]]) {
    b.pillar({ x, z, y0: .8, courses: 6, color: 'brown', capitalColor: 'tan', baseColor: 'gray',
      round: x === -31 })
  }
  // Low furniture borders the broad aisle. Cups on the western shelf are
  // legible from the bridge; the central checkpoint remains clear.
  for (const x of [-27, -17]) {
    b.place('brick-2x4', 'brown', x, .8, -23)
    b.place('plate-2x6', 'tan', x - 1, 2, -23)
    b.place('brick-round-2x2-axle', 'black', x + 1, 2.4, -23)
    for (const dx of [0, 3]) b.place('brick-round-1x1', 'white', x + dx, 2.4, -22)
    for (const z of [-25, -20]) b.place('brick-1x4', 'brown', x, .8, z)
    for (const dx of [0, 3]) b.place('plate-1x2', 'tan', x + dx, 2, -20, 1)
  }
  for (const z of [-25, -23, -21]) {
    b.place('brick-2x2', 'gray', -31, .8, z)
    b.place('plate-2x2', 'brown', -31, 2, z)
    b.place('brick-round-1x1', 'tan', -31, 2.4, z)
    b.place('round-1x1-plate', 'white', -31, 3.6, z)
  }
  const cap = b.bricks.length
  b.spanningDeck(-32, -8, -30, -14, 8, 'brown')
  // The low slate skirt turns at the open corner; behind it, a shorter,
  // shifted wall of sandstone carries a cap, clear of the bedrock lodge.
  for (const x of [-32, -28, -24, -20, -16, -12]) {
    b.place('slope-2x4', 'lego-72', x, 8.8, -16, 2)
    b.place('slope-2x4', x < -20 ? 'lego-72' : 'gray', x, 10, -17, 2)
    b.place('brick-2x4', 'gray', x, 8.8, -18)
  }
  for (const z of [-28, -24]) {
    b.place('slope-2x4', 'lego-72', -32, 8.8, z, 3)
    b.place('slope-2x4', 'lego-72', -31, 10, z, 3)
    b.place('brick-2x4', 'gray', -30, 8.8, z, 1)
  }
  for (const x of [-28, -24, -20, -16, -12]) {
    const ridge = x <= -24 ? 2 : x === -20 ? 3 : 4
    for (let row = 0; row < ridge; row++) {
      const y = 8.8 + row * H
      const dz = row + (x >= -16 ? 0 : 1)
      for (let z = -30; z < -22 - 2 * dz; z += 2) {
        b.place('brick-2x4', row === 1 ? 'tan' : 'gray', x, y, z)
      }
      b.place('slope-2x4', row === ridge - 1 ? 'green' : 'lego-72', x, y, -22 - 2 * dz, 2)
    }
  }
  // Two small pennant lengths below the eave, away from the walk axis.
  for (const [x, z] of [
    [-31, -25], [-31, -22], [-29, -17], [-25, -15], [-23, -15], [-17, -15], [-14, -15], [-10, -18],
  ]) {
    b.place('brick-round-1x1', 'trans-orange', x, 6.8, z)
    b.place('round-1x1-plate', 'brown', x, 6.4, z)
  }
  for (const z of [-25, -23, -21]) {
    b.place('brick-1x2', z === -23 ? 'white' : 'cyan', -30, 6.8, z, 1)
    b.place('plate-1x2', 'tan', -30, 6.4, z, 1)
  }
  return cap
}

// A sheltered sleeping niche under a taller rock buttress.
function rockLodge(b: ArchitectureBuilder, x: number) {
  const courses = 8
  b.plateFloor(x - 10, x + 10, -29, -15, P, 'tan')
  b.wallSegment({ axis: 'x', fixed: -29, from: x - 10, to: x + 10, y0: .8, courses,
    color: (_, j) => j === 2 ? 'tan' : 'gray' })
  for (const dx of [-10, 8]) {
    b.wallSegment({ axis: 'z', fixed: x + dx, from: -27, to: -19, y0: .8, courses,
      color: (_, j) => j === 2 ? 'tan' : 'gray',
      openings: [{ from: -25, to: -21, yStart: 3.2, yEnd: 6.8 }] })
    b.pillar({ x: x + dx, z: -18, y0: .8, courses, color: 'brown', capitalColor: 'red', baseColor: 'gray' })
  }
  for (const dx of [-6, 4]) {
    b.pillar({ x: x + dx, z: -18, y0: .8, courses, color: 'lego-70', round: true,
      capitalColor: 'brown', baseColor: 'gray' })
  }
  for (const dx of [-8, 2]) {
    for (const z of [-26, -21]) {
      for (const edge of [0, 4]) b.place('brick-2x2', 'brown', x + dx + edge, .8, z)
      b.place('plate-2x6', 'brown', x + dx, 2, z)
      b.place('plate-2x4', 'green', x + dx, 2.4, z)
      b.place('tile-2x2', 'white', x + dx + 4, 2.4, z)
    }
  }
  const cap = b.bricks.length
  const top = .8 + courses * H
  b.spanningDeck(x - 12, x + 12, -30, -14, top, 'gray')
  for (const dx of [-5, 4]) {
    b.place('brick-round-1x1', 'trans-orange', x + dx, top - H, -15)
    b.place('round-1x1-plate', 'brown', x + dx, top - H - P, -15)
  }
  for (let i = 0; i < 6; i++) {
    const xx = x - 12 + i * 4
    const layers = [2, 3, 2, 4, 6, 5][i]
    for (let k = 0; k < layers; k++) {
      const y = top + .8 + k * H
      const lip = -16 - 2 * (k + (i % 2))
      b.place('slope-2x4', k === layers - 1 ? 'green' : 'lego-72', xx, y, lip, 2)
      for (let z = -30; z < lip; z += 2) {
        b.place('brick-2x4', k === 2 ? 'tan' : 'gray', xx, y, z)
      }
    }
  }
  return cap
}

function windShelter(b: ArchitectureBuilder) {
  // Open west porch from the high gallery, southern wall carries a bank of
  // rain jars. Leave six studs through the north entrance for a procession.
  for (const x of [-27, -14]) {
    for (const z of [19, 29]) b.pillar({ x, z, y0: .8, courses: 6, baseColor: 'gray', capitalColor: 'red', color: 'brown' })
  }
  b.wallSegment({ axis: 'z', fixed: -13, from: 21, to: 29, thickness: 1, courses: 6, y0: .8, color: 'tan',
    openings: [{ from: 23, to: 27, yStart: 3.2, yEnd: 6.8 }] })
  b.wallSegment({ axis: 'x', fixed: 30, from: -25, to: -14, thickness: 1, courses: 3, y0: .8, color: 'brown' })
  for (const x of [-24, -21, -18]) {
    b.place('brick-round-2x2-axle', 'gray', x, .8, 28)
    b.place('brick-round-2x2-axle', 'tan', x, 2, 28)
    b.place('plate-2x2', 'cyan', x, 3.2, 28)
  }
  for (const z of [21, 24, 27]) {
    b.place('brick-round-2x2-axle', 'brown', -16, .8, z)
    b.place('plate-2x2', 'tan', -16, 2, z)
    b.place('tile-2x2', 'white', -16, 2.4, z)
  }
  const cap = b.bricks.length
  b.spanningDeck(-28, -10, 18, 32, 8, 'brown')
  // Unequal sails catch the light. The raised seam carries a wind pennant.
  for (let row = 0; row < 4; row++) {
    const y = 8.8 + row * H
    for (let x = -28; x < -10; x += 2) {
      b.place('slope-2x2', x % 6 ? 'tan' : 'white', x, y, 18 + row)
      b.place('slope-2x2', x % 6 ? 'orange' : 'white', x, y, 30 - row, 2)
    }
    for (const x of [-28, -12]) b.wallSegment({ axis: 'z', from: 20 + row, to: 30 - row, fixed: x,
      thickness: 2, courses: 1, y0: y, color: row % 2 ? 'tan' : 'brown' })
  }
  b.spanningDeck(-28, -10, 22, 28, 13.6, 'brown')
  b.place('brick-2x2', 'gray', -20, 14.4, 24)
  for (let i = 0; i < 5; i++) b.place('brick-round-1x1', 'brown', -20, 15.6 + i * H, 24)
  b.place('brick-1x6', 'red', -20, 21.6, 24)
  b.place('brick-1x4', 'orange', -19, 20.4, 24)
  b.place('brick-1x2', 'yellow', -19, 19.2, 24)
  for (const x of [-26, -16]) {
    for (const dx of [0, 1, 2]) {
      for (let j = 0; j <= dx; j++) b.place('brick-round-1x1', 'yellow', x + dx, 6.8 - j * H, 21)
    }
  }
  return cap
}

function cascade(b: ArchitectureBuilder) {
  // Dark channel beneath two pale ribbons. Each run loses a course on a
  // different beat, ending in flat white water rather than a wall of blue.
  for (let i = 0; i < 6; i++) {
    const x = -52 + 2 * i
    const courses = [8, 9, 7, 10, 9, 8][i]
    for (let j = 0; j < courses; j++) {
      const z = -42 + Math.floor((courses - j) / 3)
      const color = i === 0 || i === 3 || i === 5 ? 'lego-72' : j % 4 ? 'cyan' : 'white'
      b.place('brick-2x8', color, x, P + j * H, z, 1)
    }
    b.place('slope-2x2', i === 3 ? 'green' : 'white', x, P + courses * H, -36, 2)
    if (i === 1 || i === 2 || i === 4) {
      for (const z of [-30, -28, -26]) {
        b.place('plate-2x2', z === -28 ? 'white' : 'cyan', x, P, z)
      }
    }
  }
}

// Eroded sandstone ribs: the rump has a variable setback while each brow
// tilts into the valley. Adjacent heights are authored, never random noise.
function outcrop(b: ArchitectureBuilder, x: number, z: number, height: number, interior = false) {
  const near = z + 8
  for (let j = 0; j < height; j++) {
    const rock = j === 4 || j === 11 ? 'tan' : j === 0 || j === 7 ? 'lego-72' : 'gray'
    const back = j > height - 4 ? 0 : interior || j % 5 > 2 ? 1 : 2
    // Only the exposed ends and bonding courses need the full depth.
    // Internal ribs use separate front and rear faces under a solid cap.
    if (interior && j % 5 !== 0 && j < height - 1) {
      for (const face of [0, 6]) b.place('brick-2x4', rock === 'lego-72' ? 'gray' : rock, x, H * j, z + back + face)
    } else {
      for (const offset of [0, 2]) b.place('brick-2x8', rock, x + offset, H * j, z + back, 1)
    }
  }
  for (const dx of [0, 2]) {
    b.place('slope-2x2', 'lego-72', x + dx, height * H, near - 2, 2)
    b.place('slope-2x2', 'gray', x + dx, height * H, z)
  }
  b.place('plate-4x4', 'green', x, height * H, z + 2)
  if (height % 2 === 0) {
    for (let j = 0; j < 2; j++) b.place('brick-round-2x2-axle', 'brown', x + 1, height * H + P + j * H, z + 3)
    b.place('plate-4x4', 'green', x, height * H + 2.8, z + 2)
    b.place('slope-2x4', 'green', x, height * H + 3.2, z + 2)
    b.place('slope-2x4', 'green', x, height * H + 3.2, z + 4, 2)
    b.place('cone-2x2', 'green', x + 1, height * H + 4.4, z + 3)
  }
}

function ridges(b: ArchitectureBuilder) {
  for (const [i, height] of [7, 12, 16, 14, 19, 16, 12, 13, 17, 11].entries()) {
    outcrop(b, -92 + 4 * i, -42 + i % 3, height, i > 0 && i < 9)
  }
  for (const [i, height] of [12, 17, 14, 11, 13, 19, 15, 12, 10, 5].entries()) {
    outcrop(b, -40 + 4 * i, -42 + i % 3, height, i > 0 && i < 9)
  }
  for (const [x, z, height] of [
    [-92, -30, 9], [-88, -27, 12], [-88, -17, 6], [-60, -28, 15], [-56, -26, 10],
    [-40, -30, 11], [-36, -25, 9], [-8, -29, 10], [-4, -25, 7], [-8, -16, 5],
    [-74, 33, 4], [-70, 33, 3], [-66, 33, 2], [-62, 33, 3], [-56, 31, 3], [-40, 31, 6], [-36, 32, 3], [-32, 32, 2],
  ]) outcrop(b, x, z, height)
}

function riverWalks(b: ArchitectureBuilder) {
  // The lower bank walk is a quiet alternative to walking the length of
  // the ford. The viewing platforms leave the middle of the stream open.
  b.plateFloor(-69, -52, -12, -8, 0, 'tan')
  b.plateFloor(-40, -23, -12, -8, 0, 'tan')
  // Low banks join the lodges to the road below their overhangs.
  for (const x of [-83, -17]) b.plateFloor(x, x + 8, -14, -4, 0, 'green')
  for (const x of [-68, -32]) b.plateFloor(x, x + 8, -8, -4, 0, 'green')
  for (const x of [-68, -32]) b.plateFloor(x, x + 8, -14, -12, 0, 'gray')
  for (const x of [-56, -40]) {
    const turn = x === -56 ? -60 : -36
    b.plateFloor(turn, turn + 4, -8, -4, 0, 'tan')
    b.plateFloor(x, x + 4, -16, -12, 0, 'tan')
    const start = x === -56 ? -55 : -39
    b.place('brick-2x2', 'gray', start, P, -16)
    b.place('brick-round-2x2-axle', 'brown', start, 1.6, -16)
    b.place('brick-round-2x2-axle', 'trans-orange', start, 2.8, -16)
    b.place('plate-2x2', 'black', start, 4, -16)
    b.place('cone-2x2', 'black', start, 4.4, -16)
  }
}

export function buildSunsetGorge(zh = true) {
  const b = new ArchitectureBuilder(prefix)
  const structures: BrickStructure[] = []
  const steps: BuildStep[] = []
  const add = (id: string, cn: string, en: string, desc: string, trans: string, build: () => void | number) => {
    const start = b.bricks.length
    const cap = build()
    const name = zh ? cn : en
    const description = zh ? desc : trans
    const brickIds = b.bricks.slice(start).map(p => p.id)
    structures.push({ id: 'struct-' + prefix + '-' + id, name, description, brickIds,
      ...(typeof cap === 'number' ? { roofBrickIds: brickIds.slice(cap - start) } : {}) })
    steps.push({ id: 'step-' + prefix + '-' + id, title: zh ? '搭建' + name : 'Build ' + name, description, brickIds })
  }
  add('path', '落霞峡', 'Sunset Gorge', '东西峡道汇入溪谷。', 'The pass road descends to the stream.', () => roads(b))
  add('ford', '落霞渡', 'Sunset ford', '顺着浅阶过溪。', 'Take the shallow steps over the creek.', () => fordStones(b))
  add('stars', '望星坪', 'Star terrace', '石台顶上立着浑仪。', 'A bronze sky ring marks the high terrace.', () => starTerrace(b))
  add('bridge', '听雨栈道', 'Rain gallery', '从西台穿过高架木廊。', 'Walk high above the creek from the terrace.', () => highBridge(b))
  add('tea', '檐下茶寮', 'Overhang tearoom', '东崖下，热茶已备。', 'Tea is ready under the eastern cliff.', () => cliffTeahouse(b))
  add('hostel', '听泉客舍', 'Waterfall lodge', '枕着水声歇脚。', 'Rest to the sound of running water.', () => rockLodge(b, -72))
  add('weather', '候风亭', 'Weather shelter', '听风铃，查看积雨的陶罐。', 'Listen to the wind chimes and check the rain jars.', () => windShelter(b))
  add('falls', '分帘瀑', 'Split falls', '两股溪水在崖根相汇。', 'Two ribbons of water meet at the foot of the cliff.', () => cascade(b))
  add('ridge', '赤霞岩', 'Afterglow cliffs', '石脊与松树在峡口层叠。', 'Pines rise above the sandstone ribs.', () => ridges(b))
  add('walk', '观瀑径', 'Falls walk', '沿两岸石灯绕回浅渡。', 'Follow the stone lamps back to the ford.', () => riverWalks(b))
  const anchors = [east, west, teaFork, hostelFork, foot, ford, bend, tea, hostel, stars, bridge, weather]
  return { bricks: b.bricks, structures, steps, routes, anchors }
}
