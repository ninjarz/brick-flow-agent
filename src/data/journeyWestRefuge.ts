import { ArchitectureBuilder, ARCH_BRICK_H as H, ARCH_PLATE_H as P } from '../lib/brickArchitecture'
import type { SceneCheckpoint } from '../lib/sceneArchitectureRoutes'
import type { BrickStructure, BuildStep, PlacedBrick } from '../types/bricks'

/** The road meets the eastern socket at (0, .4, 0). Keep the first twelve
 * studs free of buildings on both sides: Meru has a spur beside the road.
 * Every narrative point is on a tested walking lane, not a structure centre. */
function refugePaths() {
  const point = (id: string, x: number, z: number, nameZh: string, nameEn: string, y = P) =>
    ({ id: 'xy-refuge-' + id, x, y, z, nameZh, nameEn })
  const east = point('entry', 0, 0, '驼道东口', 'East caravan road')
  const tea = point('eastern-fork', -26, 0, '茶旗路口', 'Tea banner fork')
  const bridge = point('bridge', -50, 0, '听泉桥', 'Singing Spring Bridge', 1.6)
  const bazaar = point('western-fork', -70, 0, '驮市路口', 'Pack market fork')
  const west = point('exit', -96, 0, '送行石', 'Farewell stone')
  const spring = point('spring', -50, -32, '甘泉取水处', 'Spring catchment', 4)
  const inn = point('inn', -26, 23, '歇脚茶案', 'Pilgrims’ tea table')
  const footbridge = point('footbridge', -50, 23, '晒谷木桥', 'Harvest footbridge', 1.6)
  const market = point('market', -70, 23, '谷仓前棚', 'Granary awning')
  // Elevation changes use a bounded search in NPC navigation. Give
  // each bridge a flat staging point on either bank, and stop on the
  // broad tread of each terrace instead of commanding a distant peak.
  const span = (mid: typeof bridge) => [
    point('east-bank-' + mid.z, -39, mid.z, '东桥头', 'East abutment'), mid,
    point('west-bank-' + mid.z, -61, mid.z, '西桥头', 'West abutment'),
  ]
  const stairs = (x: number, side: string) => [
    point(side + '-lower', x, -11, '下田埂', 'Lower terrace', 1.6),
    point(side + '-middle', x, -19, '中田埂', 'Middle terrace', 2.8),
    point(side + '-stair', x, -32, '上田埂', 'Upper terrace', 4),
  ]
  const routes = [
    [east, tea, ...span(bridge), bazaar, west],
    [tea, ...stairs(-26, 'east'), spring, ...stairs(-70, 'west').reverse(), bazaar],
    [tea, inn, ...span(footbridge), market, bazaar],
  ] satisfies SceneCheckpoint[][]
  return { anchors: [east, tea, bridge, bazaar, west, spring, inn, footbridge, market], routes }
}

type Builder = ArchitectureBuilder

function pine(b: Builder, x: number, y: number, z: number, tall: boolean) {
  const stem = tall ? 4 : 2
  b.pillar({ x, z, y0: y, color: 'brown', courses: stem, round: true })
  const fork = y + stem * H
  b.place('plate-2x8', 'lego-28', x - 4, fork, z)
  b.place('slope-2x4', 'green', x - 4, fork + P, z)
  b.place('brick-2x2', 'brown', x, fork + P, z)
  b.place('slope-2x2', 'green', x + 2, fork + P, z, 1)
  b.place('plate-4x6', 'lego-28', x - 2, fork + P + H, z - 1)
  b.place('slope-2x4', 'green', x - 1, fork + P * 2 + H, z - 1)
  b.place('slope-2x4', 'green', x - 1, fork + P * 2 + H, z + 1, 2)
  if (tall) {
    b.place('slope-2x2x3', 'green', x, fork + P * 2 + 2 * H, z)
  } else {
    b.place('slope-2x2', 'green', x - 1, fork + P * 2 + 2 * H, z, 3)
    b.place('slope-2x2', 'green', x + 1, fork + P * 2 + 2 * H, z, 1)
  }
}

// Use solid angled shoulders rather than a hollow cliff shell. The
// backs of these outlying rocks are visible from the descending path.
function shoulder(b: Builder, x: number, z: number, high = false) {
  b.place('plate-2x8', 'lego-28', x, 0, z)
  b.place('plate-2x4', 'green', x + 2, 0, z + 2)
  b.place('slope-2x2', 'green', x, P, z, 3)
  b.place('brick-2x4', 'gray', x + 2, P, z)
  b.place('slope-2x2', 'lego-72', x + 6, P, z, 1)
  b.place('slope-2x4', 'green', x + 2, P, z + 2, 2)
  b.place('slope-2x2', 'gray', x + 2, 1.6, z, 3)
  b.place(high ? 'slope-2x2x3' : 'slope-2x2', 'gray', x + 4, 1.6, z, 1)
}

/** Both spans cross the same eight-stud irrigation leat. The decking
 * bears on the two abutments, not on the water plates underneath. */
function crossing(b: Builder, centre: number, stone: boolean) {
  const deck = stone ? 'lego-71' : 'brown'
  const z0 = centre - (stone ? 5 : 3)
  const z1 = centre + (stone ? 5 : 3)
  for (let z = z0; z < z1; z += 2) {
    for (const x of [-57, -45]) b.place('brick-2x2', 'gray', x, 0, z)
    b.place('plate-2x10', deck, -55, H, z)
    // One stud of the two-stud pier carries the ten-wide span.
    for (const x of [-55, -46]) b.place('brick-1x2', 'gray', x, 0, z, 1)
    for (const x of [-59, -43]) {
      b.place('plate-2x2', 'gray', x, 0, z)
      b.place('plate-2x2', deck, x, P, z)
    }
  }
  for (const z of [z0, z1 - 1]) {
    for (const x of [-55, -46]) {
      b.place('brick-1x1', deck, x, 1.6, z)
      b.place('round-1x1-plate', stone ? 'red' : 'tan', x, 2.8, z)
    }
    for (const x of [-54, -50]) b.place('brick-1x4', stone ? 'gray' : 'brown', x, 1.6, z)
  }
}

function causeway(b: Builder) {
  for (const [from, to] of [[-96, -59], [-41, 0]]) {
    b.plateFloor(from, to, -3, 3, 0, 'tan')
  }
  crossing(b, 0, true)
  // Pair of light towers on the banks: not a third gate across the road.
  for (const [x, z] of [[-63, -5], [-40, 3]]) {
    b.place('plate-2x4', 'gray', x, 0, z)
    b.pillar({ x: x + 1, y0: P, z, courses: 4, color: 'brown', baseColor: 'gray', capitalColor: 'red' })
    b.place('brick-round-2x2-axle', 'yellow', x + 1, 5.2, z)
    b.place('plate-2x4', 'black', x, 6.4, z)
    b.place('cone-2x2', 'lego-72', x + 1, 6.8, z)
  }
  // A white roadside votive tower with a dark ash plinth and gilt rings.
  b.place('plate-6x8', 'gray', -94, 0, -9)
  b.place('plate-4x10', 'green', -96, 0, -13)
  shoulder(b, -92, -17, true)
  shoulder(b, -86, -12)
  b.place('plate-4x6', 'lego-28', -86, 0, -7)
  b.place('slope-2x4', 'green', -84, P, -6)
  shoulder(b, -84, 4)
  b.place('plate-4x8', 'green', -84, 0, 8)
  pine(b, -81, P, 9, false)
  for (const z of [-9, -7, -5]) b.place('hogwarts-ldraw-2456', 'lego-71', -93, P, z)
  b.place('plate-4x6', 'tan', -93, 1.6, -8)
  for (const z of [-8, -6]) b.place('brick-2x4', 'white', -92, 2, z)
  for (let i = 0; i < 3; i++) {
    b.place('plate-4x4', i === 0 ? 'red' : 'white', -92, 3.2 + i * 1.6, -8)
    b.place('brick-round-2x2-axle', 'white', -91, 3.6 + i * 1.6, -7)
  }
  b.place('cone-2x2', 'yellow', -91, 8, -7)
  pine(b, -91, P, -12, true)
}

// Slender earth ribs beneath each plot support a continuous studded skin.
// Leave open channels between plots; the blue runs cascade into the leat.
function terrace(b: Builder, x: number, z: number, levels: number, crop: 'tan' | 'green') {
  const outside = x === -68 || x === -44 ? x : x + 6
  for (let i = 0; i < levels; i++) {
    // The backs of the upper beds are hidden by the next riser. Keep
    // the exposed front and the outer side at the top of each step.
    if (i === levels - 1) {
      b.place('brick-2x8', 'brown', x, i * H, z + 6)
    } else {
      b.place('brick-2x2', 'brown', outside, i * H, z + 6)
    }
    if (i === levels - 1 || x === -60 || x === -44) {
      b.place('brick-2x4', 'lego-28', outside, i * H, z + 2, 1)
    }
    b.place('brick-2x2', 'brown', outside, i * H, z)
  }
  const y = levels * H
  b.place('plate-6x8', crop, x, y, z)
  b.place('plate-2x8', 'lego-28', x, y, z + 6)
  for (const row of [1, 3, 5]) {
    const offset = (x + z + row) % 3 === 0 ? 0 : 2
    b.place('plate-1x4', crop === 'tan' ? 'tan' : 'lego-28', x + offset, y + P, z + row)
    b.place('slope-cheese-1x1', crop === 'tan' ? 'yellow' : 'green', x + offset, y + 2 * P, z + row)
  }
}

function paddies(b: Builder) {
  for (const [i, z] of [-13, -21, -29].entries()) {
    const height = (i + 1) * H
    for (const x of [-68, -60, -44, -36]) {
      const ripe = (x === -68 && i < 2) || (x !== -36 && i === 0)
      terrace(b, x, z, i + 1, ripe ? 'tan' : 'green')
    }
    // Set each field back one two-stud tread at a time; keep landings
    // long enough for the third-person capsule to settle on the way down.
    for (const x of [-72, -28]) {
      for (let k = 0; k <= i; k++) {
        b.place('brick-2x4', 'gray', x, k * H, z)
        b.place('brick-2x4', 'gray', x, k * H, z + 2)
      }
      b.place('plate-4x4', 'tan', x, height, z)
      for (const step of [1, 2]) {
        const edge = z + (step === 1 ? 6 : 4)
        for (let k = 0; k < i; k++) b.place('brick-2x4', 'gray', x, k * H, edge)
        for (let layer = 0; layer <= step; layer++) {
          b.place('plate-2x4', layer === step ? 'tan' : 'gray', x, i * H + layer * P, edge)
        }
      }
    }
    // A stepped trough carries mountain water. The western lip overflows
    // beside ripening grain; the eastern wall is a straight stone sluice.
    for (const x of [-52, -50, -48, -46]) {
      for (let k = 0; k < i; k++) b.place('brick-2x8', 'gray', x, k * H, z, 1)
      b.place('plate-2x8', x === -46 ? 'gray' : 'cyan', x, i * H, z, 1)
    }
    for (const x of [-52, -50, -48]) {
      b.place('slope-2x2', 'cyan', x, i * H + P, z)
      b.place('round-1x1-plate', 'white', x + ((x + i) % 3 === 0 ? 1 : 0), i * H + P, z + 2)
    }
  }
  for (const x of [-72, -28]) b.place('plate-2x4', 'tan', x, 0, -5)
  // Stone walk across the head of both stairs.
  for (let x = -72; x < -24; x += 8) {
    for (let i = 0; i < 3; i++) {
      b.place('brick-2x8', 'gray', x, i * H, -35)
      for (const end of [x, x + 6]) b.place('brick-2x2', 'gray', end, i * H, -31)
    }
    b.place('plate-6x8', x === -56 ? 'gray' : 'tan', x, 3.6, -35)
  }
}

function source(b: Builder) {
  // Wind-eaten north ridge. The shelf breaks at the head of the spring,
  // with a lower pine terrace to the east and a taller, split western crag.
  // Only the thin fractured summit needs a full stack of courses.
  shoulder(b, -80, -36, true)
  shoulder(b, -80, -41)
  shoulder(b, -72, -45, true)
  shoulder(b, -46, -45, true)
  for (const [x, z, layers] of [
    [-66, -41, 7], [-64, -41, 11], [-62, -41, 14], [-60, -41, 9],
    [-58, -43, 8], [-56, -43, 5], [-46, -41, 6], [-44, -41, 9],
    [-42, -41, 10], [-40, -41, 7],
  ]) {
    for (let k = 0; k < layers; k++) {
      b.place('brick-2x4', k === 5 || k === 9 ? 'tan' : 'gray', x, k * H, z, 1)
    }
    b.place('slope-2x2x3', 'gray', x, layers * H, z, 3)
    b.place('slope-2x2', 'gray', x, layers * H, z + 2, 2)
  }
  for (const x of [-66, -62, -58, -46, -42]) {
    b.place('slope-2x2x3', 'gray', x, 0, -37, 2)
    b.place('slope-2x2', 'lego-72', x + 2, 0, -37, 2)
  }
  for (const x of [-38, -32]) {
    for (let k = 0; k < 4; k++) b.place('brick-2x4', 'gray', x, k * H, -41, 1)
  }
  shoulder(b, -38, -45)
  b.place('plate-4x8', 'lego-28', -38, 4.8, -41)
  b.place('slope-2x4', 'green', -36, 0, -37, 2)
  pine(b, -34, 5.2, -40, true)
  b.place('plate-4x8', 'lego-28', -82, 0, -30)
  pine(b, -78, P, -29, false)
  b.place('slope-2x4', 'green', -80, 0, -32)
  shoulder(b, -85, -26, true)
  shoulder(b, -80, -21)
  shoulder(b, -30, -40, true)
  shoulder(b, -24, -34)
  shoulder(b, -23, -25, true)
  b.place('plate-4x6', 'lego-28', -21, 0, -21)
  pine(b, -18, P, -20, false)
  b.place('slope-2x4', 'green', -17, 0, -17, 2)

  for (let k = 0; k < 3; k++) {
    b.place('brick-2x8', 'gray', -54, k * H, -37)
    for (const x of [-54, -48]) b.place('brick-2x8', 'lego-72', x, k * H, -45, 1)
  }
  b.place('plate-6x8', 'cyan', -54, 3.6, -41)
  for (let k = 0; k < 5; k++) {
    b.place('brick-2x8', 'gray', -54, 3.6 + k * H, -45)
    b.place('brick-2x4', 'cyan', -52, 3.6 + k * H, -43)
    for (const x of [-54, -48]) b.place('brick-2x2', 'gray', x, 3.6 + k * H, -43)
  }
  b.place('plate-4x8', 'green', -54, 9.6, -45)
  b.place('plate-2x4', 'cyan', -52, 10, -43)
  for (const [x, z] of [[-52, -41], [-51, -40], [-50, -41], [-48, -41]]) {
    b.place('round-1x1-plate', 'white', x, 4, z)
  }
}

// No wall across the road-facing arcade or the exit toward the bridge.
// Occupied bays and an off-centre hearth keep the porch readable in cutaway.
function teaHouse(b: Builder) {
  for (const x of [-41, -33, -25]) for (const z of [15, 21]) b.place('plate-6x8', 'tan', x, 0, z)
  for (const x of [-41, -33, -25]) b.place('plate-4x8', 'brown', x, 0, 27)
  for (const x of [-40, -30, -20]) for (const z of [16, 28]) {
    b.pillar({ x, z, y0: P, courses: 6, baseColor: 'gray', color: 'brown', capitalColor: 'red', round: true })
  }
  for (const x of [-38, -28]) {
    b.place('brick-2x8', 'lego-72', x, P, 28)
    b.place('brick-2x8', 'brown', x, 1.6, 28)
    for (const y of [2.8, 4, 5.2]) {
      for (const i of [0, 3, 6]) b.place('brick-1x2', 'brown', x + i, y, 29)
    }
    b.place('brick-2x8', 'tan', x, 6.4, 28)
  }
  for (const y of [P, 1.6, 2.8, 4, 5.2, 6.4]) {
    b.place('brick-2x8', y === 4 ? 'white' : 'tan', -20, y, 18, 1)
    b.place('brick-2x2', 'brown', -20, y, 26)
  }
  // Tea bowls on the east counter, a low bench under the open window,
  // hot coals under the kettle and wooden casks in the far bay.
  for (const z of [20, 24]) b.place('brick-2x2', 'brown', -23, P, z)
  b.place('plate-2x8', 'lego-70', -23, 1.6, 19, 1)
  for (const z of [20, 21, 24]) b.place('round-1x1-plate', 'white', -23, 2, z)
  b.place('brick-round-1x1', 'green', -22, 2, 23)
  b.place('brick-2x8', 'brown', -30, P, 26)
  for (const x of [-39, -36]) {
    b.place('brick-round-2x2-axle', 'brown', x, P, 25)
    b.place('plate-2x2', 'tan', x, 1.6, 25)
  }
  b.place('plate-4x4', 'gray', -37, P, 17)
  b.place('brick-round-2x2-axle', 'orange', -36, .8, 18)
  b.place('cone-2x2', 'black', -36, 2, 18)

  // Stagger slate tiles inward one stud per course to meet the ridge.
  const roof = { tag: 'roof' } as const
  // Long exposed purlins in place of a second solid roof. The perimeter
  // carries every pitched tile, the offset rafters tie the joints across
  // the nave. The two lanterns hang from the lower beams.
  for (const x of [-41, -33, -25]) {
    for (const z of [15, 17, 23, 27, 29]) b.place('plate-2x8', 'brown', x, 7.6, z, 0, roof)
  }
  for (const x of [-41, -34, -26, -19]) {
    b.place('plate-2x8', 'brown', x, 8, 17, 1, roof)
    b.place('plate-2x4', 'brown', x, 8, 25, 1, roof)
  }
  for (const z of [15, 29]) {
    b.place('plate-2x8', 'brown', -41, 8, z, 0, roof)
    b.place('plate-2x10', 'brown', -33, 8, z, 0, roof)
    b.place('plate-2x6', 'brown', -23, 8, z, 0, roof)
  }
  for (let row = 0; row < 7; row++) {
    const y = 8.4 + row * H
    const edge = row === 0 ? 'lego-72' : 'gray'
    for (let x = -41; x < -17; x += 4) {
      b.place('slope-2x4', edge, x, y, 15 + row, 0, roof)
      b.place('slope-2x4', edge, x, y, 29 - row, 2, roof)
    }
    for (const x of [-41, -19]) {
      for (let z = 17 + row; z < 29 - row; z += 2) {
        b.place('brick-2x2', row % 3 === 0 ? 'brown' : 'tan', x, y, z, 0, roof)
      }
    }
  }
  for (const x of [-41, -33, -25]) b.place('plate-2x8', 'black', x, 16.8, 22, 0, roof)
  for (const x of [-41, -19]) {
    b.place('brick-2x2', 'red', x, 17.2, 22, 0, roof)
    b.place('cone-2x2', 'yellow', x, 18.4, 22, 0, roof)
  }
  // Ceramic ridge caps turn back at the gables; a low porch breaks the
  // long roof plane over the west half, leaving the walking lane clear.
  for (const x of [-39, -23]) {
    b.place('slope-2x4', 'lego-72', x, 17.2, 22, 0, roof)
  }
  for (const x of [-38, -36, -34, -32]) {
    b.place('plate-2x6', 'brown', x, 7.2, 12, 1, roof)
    b.place('slope-2x2', 'lego-72', x, 7.6, 12, 0, roof)
    b.place('plate-1x2', 'red', x, 7.6, 14, 0, roof)
  }
  for (const [x, y] of [[-36, 6], [-24, 6.4]]) {
    b.place('brick-round-2x2-axle', 'red', x, y, 16, 0, roof)
    b.place('plate-2x2', 'yellow', x, y - P, 16, 0, roof)
  }
}

function millpond(b: Builder) {
  // The caravan route and the harvesting path share one watercourse.
  for (const z of [-5, 1, 7, 13, 19, 25]) b.place('plate-6x8', 'cyan', -54, 0, z)
  for (const [x, z] of [[-62, 31], [-54, 31], [-46, 31], [-58, 37], [-50, 37]]) {
    b.place('plate-6x8', 'cyan', x, 0, z)
  }
  for (const [x, z] of [[-62, 33], [-60, 35], [-57, 40], [-49, 38], [-44, 32]]) {
    b.place('plate-2x2', 'green', x, P, z)
    b.place('round-1x1-plate', 'white', x + 1, .8, z)
    b.place('cone-1x1-stop', 'green', x, .8, z + 1)
  }
  b.place('plate-4x8', 'green', -66, 0, 37)
  b.place('plate-4x8', 'lego-28', -42, 0, 37)
  b.place('plate-2x10', 'green', -54, 0, 43)
  // Reeds and a shelf of low rocks frame the narrowing river banks.
  for (const [x, z] of [[-58, 7], [-46, 11], [-58, 15], [-46, 27], [-61, 27]]) {
    b.place('plate-4x4', 'green', x, 0, z)
    b.place('slope-2x2', 'gray', x, P, z)
    b.place('cone-1x1-stop', 'green', x + 3, P, z + 2)
    b.place('brick-round-1x1', 'brown', x + 2, P, z + 1)
  }
  b.place('slope-2x4', 'green', -44, 0, 43, 2)
  b.place('slope-2x4', 'green', -61, 0, 43, 2)
  for (const x of [-66, -38]) pine(b, x, P, 38, x === -38)
  crossing(b, 23, false)
  b.plateFloor(-62, -59, 20, 26, 0, 'brown')
}

function market(b: Builder) {
  b.plateFloor(-74, -66, 3, 15, 0, 'tan')
  b.plateFloor(-30, -22, 3, 15, 0, 'tan')
  for (const x of [-78, -70]) for (const z of [15, 21, 27]) b.place('plate-6x8', 'tan', x, 0, z)
  // Low crimson shelter over a weigh-table, tied to a square granary.
  // The west wall rises past the cloth; the east wall opens to the bridge.
  for (const z of [17, 27]) for (const x of [-76, -66]) {
    b.pillar({ x, z, y0: P, color: 'brown', baseColor: 'gray', courses: 5 })
  }
  for (const z of [17, 25]) {
    for (let i = 0; i < 8; i++) b.place('brick-2x8', i === 5 ? 'brown' : 'tan', -78, P + i * H, z, 1)
  }
  for (let i = 0; i < 8; i++) {
    b.place('brick-2x8', i === 5 ? 'brown' : 'tan', -76, P + i * H, 29)
  }
  for (const x of [-75, -72, -69]) {
    b.place('plate-2x2', 'brown', x, 10, 29)
    b.place('cone-2x2', 'tan', x, 10.4, 29)
  }
  for (const x of [-76, -68]) {
    b.place('brick-2x4', 'brown', x, P, 19)
    b.place('plate-2x4', 'brown', x, 1.6, 19)
    b.place('cone-2x2', 'tan', x + 1, 2, 19)
    b.place('brick-round-2x2-axle', 'brown', x + 1, P, 25)
  }
  const roof = { tag: 'roof' } as const
  // The striped sail only needs perimeter beams, not a hidden ceiling.
  for (const x of [-76, -66]) {
    for (const z of [17, 23]) b.place('plate-2x6', 'brown', x, 6.4, z, 1, roof)
  }
  for (const z of [17, 22, 27]) {
    if (z === 22) {
      b.place('plate-2x6', 'brown', -76, 6.8, z, 0, roof)
      b.place('plate-2x8', 'brown', -70, 6.8, z, 0, roof)
    } else {
      b.place('plate-2x8', 'brown', -76, 6.8, z, 0, roof)
      b.place('plate-2x6', 'brown', -68, 6.8, z, 0, roof)
    }
  }
  for (const [i, x] of [-76, -74, -72, -70, -68, -66, -64].entries()) {
    const tint = i % 3 === 1 ? 'tan' : 'red'
    b.place('plate-2x10', tint, x, 7.2, 18, 1, roof)
    for (const z of [17, 28]) b.place('plate-1x2', tint, x, 7.2, z, 0, roof)
    b.place('slope-2x2', tint, x, 7.6, 18, 0, roof)
    b.place('slope-2x2', tint, x, 7.6, 26, 2, roof)
    for (const z of [20, 22, 24]) b.place('brick-2x2', tint, x, 7.6, z, 0, roof)
    b.place('slope-2x2', tint, x, 8.8, 20, 0, roof)
    b.place('slope-2x2', tint, x, 8.8, 24, 2, roof)
    b.place('brick-2x2', tint, x, 8.8, 22, 0, roof)
  }
}

export function buildJourneyWestRefuge(zh = true) {
  const bricks: PlacedBrick[] = []
  const structures: BrickStructure[] = []
  const steps: BuildStep[] = []
  function add(key: string, name: string, description: string, assemble: (b: Builder) => void) {
    const b = new ArchitectureBuilder('xy-refuge-' + key)
    assemble(b)
    const id = 'struct-xy-refuge-' + key
    const brickIds = b.bricks.map(p => p.id)
    const roofBrickIds = b.getRoofBrickIds()
    bricks.push(...b.bricks)
    structures.push({ id, name, description, brickIds, ...(roofBrickIds.length ? { roofBrickIds } : {}) })
    steps.push({ id: 'step-' + id, title: zh ? '搭建' + name : 'Build ' + name, description, brickIds })
  }
  add('road', zh ? '听泉驼道' : 'Spring caravan road',
    zh ? '石桥两端亮起灯，白塔下是送行人的最后一站。' : 'Two lamps mark the bridge. The white stupa is the last place to say goodbye.', causeway)
  add('fields', zh ? '三叠稻田' : 'Three harvest terraces',
    zh ? '东埂拾级而上，西埂回到驮市。谷粒沉了，水却还没到最下一畦。' : 'Climb the east bank and return by the west. The grain hangs heavy but the last furrow is still dry.', paddies)
  add('source', zh ? '双崖甘泉' : 'Twin Crag Spring',
    zh ? '松下两崖夹出一道泉，顺石槽往下便是稻田。' : 'Follow the stone sluice up to the spring beneath the pines.', source)
  add('tea', zh ? '歇脚茶寮' : 'Pilgrims’ tea house',
    zh ? '门边煨着水，进了灯下便可放下行李，向西穿堂可到晒谷桥。' : 'A kettle simmers by the door. Set down your pack, then walk west to the harvest bridge.', teaHouse)
  add('pond', zh ? '荷塘木桥' : 'Lotus footbridge',
    zh ? '从桥边低头望去，上游的水一路流进了荷塘。' : 'From the timber footbridge watch the spring water reach the lotus pond.', millpond)
  add('market', zh ? '驮市谷棚' : 'Caravan grain market',
    zh ? '红棚下量过新谷，沿北路可回到西去大道。' : 'Measure out the harvest under the red awning. Turn north to rejoin the road.', market)
  return { bricks, structures, steps, ...refugePaths() }
}
