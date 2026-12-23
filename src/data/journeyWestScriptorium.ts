import { districtAnnex, groupedDistrictParts } from './journeyWestDistrictAnnex'
import { ArchitectureBuilder, ARCH_BRICK_H as H, ARCH_PLATE_H as P, buildChineseGableRoof } from '../lib/brickArchitecture'
import type { BrickColor, BrickStructure, BuildStep } from '../types/bricks'

/** The Book Court sits one district north of Bell Market. Local (0, 0) is
 * its south gate. Deliveries go around either side of the raised reading
 * court, straight through the two workshops to the archive's side stairs.
 * The open court doubles as a meeting place: no roof over the dialogue. */
const prefix = 'xy-atlas-script'
const point = (key: string, x: number, z: number, nameZh: string, nameEn: string, y = P) =>
  ({ id: prefix + '-' + key, x, y, z, nameZh, nameEn })
const south = point('south', 0, 0, '书院南巷', 'Book lane')
const foot = point('foot', 0, -4, '墨池阶下', 'Foot of the ink court')
const ink = point('ink', 0, -14, '洗墨庭', 'Ink court', 1.6)
const stage = point('stage', 0, -23, '校经台', 'Proofreading terrace', 1.6)
const library = point('library', 0, -35, '藏经楼', 'Sutra archive', 2.4)
const press = point('press', -27, -25, '雕版作', 'Block press', .8)
const bindery = point('bindery', 27, -26, '装帧斋', 'Bindery', .8)
const well = point('well', -26, -9, '汲墨井', 'Printer’s well')
const garden = point('garden', 27, -10, '晾纸园', 'Paper garden')
const west = point('west', -27, -14, '西廊口', 'Press forecourt')
const east = point('east', 27, -14, '东廊口', 'Bindery forecourt')
const westStep = point('west-step', -21, -35, '西石阶下', 'West archive steps')
const eastStep = point('east-step', 21, -35, '东石阶下', 'East archive steps')
const routes = [
  [south, foot, ink, stage, library],
  [west, ink, east],
  [west, press, point('rear-west', -27, -35, '领版巷', 'Block lane'), westStep, library],
  [east, bindery, point('rear-east', 27, -35, '送书巷', 'Book lane'), eastStep, library],
  [foot, point('west-turn', -26, -4, '汲水道', 'Well lane'), well, point('well-turn', -26, -14, '井北', 'North of well'), west],
  [foot, point('east-turn', 27, -4, '晾纸道', 'Paper lane'), garden, east],
  [west, point('west-lane', -14, -14, '西内巷', 'West inner lane'), point('west-desk', -14, -23, '递版处', 'Woodblock exchange'), stage],
  [east, point('east-lane', 14, -14, '东内巷', 'East inner lane'), point('east-desk', 14, -23, '递纸处', 'Paper exchange'), stage],
]

function paving(b: ArchitectureBuilder) {
  for (let z = -44; z < 0; z += 4) for (let x = -40; x < 40; x += 10) {
    const green = (z === -44 || z === -8 || z === -4) && Math.abs(x + 5) > 10
    const path = z === -36 || z === -16 || Math.abs(x + 5) === 25 || Math.abs(x + 5) === 5
    b.place('plate-4x10', green ? 'green' : path ? 'tan' : 'gray', x, 0, z)
  }
}

// A single brick-height causeway, stepped on three sides. A second short
// flight meets the higher archive. Keep the central lane six studs clear.
function courtyard(b: ArchitectureBuilder) {
  for (let z = -26; z < -10; z += 2) {
    for (const x of [-8, 0]) b.place('brick-2x8', z === -20 || z === -18 ? 'gray' : 'tan', x, P, z)
  }
  b.stairs({ x0: -4, z0: -10, width: 8, steps: 3, climbDirection: '-z', y0: P, color: 'gray' })
  b.stairs({ x0: -4, z0: -28, width: 8, steps: 2, climbDirection: '-z', y0: 1.6, color: 'gray' })
  for (const x of [-8, 0]) b.place('brick-2x8', 'tan', x, P, -28)
  for (const x of [-11, 8]) {
    b.stairs({ x0: x, z0: -17, width: 6, steps: 3, climbDirection: x < 0 ? '+x' : '-x', y0: P, color: 'gray' })
  }
  for (const x0 of [-11, 8]) b.stairs({
    x0, z0: -24, steps: 3, width: 2, y0: P, climbDirection: x0 < 0 ? '+x' : '-x', color: 'gray',
  })
  for (const x of [-8, 4]) {
    // Ink and rinse basins are different: a light rim on the soot side,
    // a dark rim on the spring side. An upright brush rests on each lip.
    const rim = x < 0 ? 'gray' : 'lego-72'
    for (const z of [-22, -18]) b.place('brick-1x4', rim, x, 1.6, z)
    for (const dx of [0, 3]) {
      b.place('brick-1x2', rim, x + dx, 1.6, -21, 1)
      b.place('brick-1x1', rim, x + dx, 1.6, -19)
    }
    b.place('plate-2x3', x < 0 ? 'black' : 'blue', x + 1, 1.6, -21, 1)
    for (const y of [2.8, 4]) b.place('brick-round-1x1', 'brown', x, y, -21)
    b.place('cone-1x1-stop', 'black', x, 5.2, -21)
    for (const dx of [0, 2]) b.place('brick-2x2', 'gray', x + dx, 1.6, -26)
    b.place('plate-2x4', 'brown', x, 2.8, -26)
    b.place('plate-2x4', 'tan', x, 3.2, -26)
    for (const dx of [0, 3]) b.place('brick-1x2', 'red', x + dx, 3.6, -26, 1)
    b.place('tile-2x2', 'white', x + 1, 3.6, -26)
  }
}

function shelves(b: ArchitectureBuilder, x: number) {
  for (let shelf = 0; shelf < 4; shelf++) {
    const y = 2.4 + shelf * 1.6
    for (const dx of [0, 7]) b.place('brick-1x2', 'brown', x + dx, y, -48, 1)
    const colors: BrickColor[] = ['white', 'tan', 'gray', 'red', 'green']
    for (const dx of [1, 3, 5]) {
      const binding = colors[(x + 12 + dx + shelf) % colors.length]
      b.place('brick-2x2', binding, x + dx, y, -48)
    }
    b.place('plate-2x8', 'brown', x, y + H, -48)
  }
}

function archive(b: ArchitectureBuilder) {
  // One masonry course and a bonded double deck, not five layers of paving.
  for (let z = -42; z < -28; z += 2) {
    for (const x of [-14, -6, 2]) b.place('brick-2x8', 'gray', x, P, z)
    b.place('brick-2x4', 'gray', 10, P, z)
  }
  b.spanningDeck(-14, 14, -42, -28, 1.6, 'tan')
  for (const x of [-19, 14]) b.stairs({
    x0: x, z0: -38, steps: 5, width: 6, y0: P, climbDirection: x < 0 ? '+x' : '-x', color: 'gray',
  })
  b.wallSegment({ axis: 'x', fixed: -49, from: -13, to: 13, y0: 2.4, courses: 8, thickness: 1,
    color: (_, i) => i === 0 || i > 5 ? 'brown' : 'tan',
    openings: [-10, -2, 6].map(x => ({ from: x, to: x + 4, yStart: 8.4, yEnd: 10.8, glazeColor: 'trans-yellow' })) })
  for (const x of [-12, -4, 4]) shelves(b, x)
  for (const x of [-14, 12]) {
    for (const z of [-40, -30]) b.pillar({ x, z, y0: 2.4, courses: 8, color: 'lego-70', round: true, baseColor: 'gray', capitalColor: 'brown' })
    for (const y of [21.6, 22.8]) b.place('brick-2x8', 'brown', x, y, -38, 1)
  }
  for (const x of [-6, 4]) {
    b.pillar({ x, z: -31, y0: 2.4, courses: 8, color: 'lego-70', round: true, baseColor: 'gray', capitalColor: 'brown' })
    const desk = x < 0 ? -11 : 5
    for (const dx of [0, 5]) b.place('brick-1x2', 'brown', desk + dx, 2.4, -33, 1)
    b.place('plate-2x6', 'brown', desk, 3.6, -33)
    for (const dx of [1, 3]) b.place('tile-2x2', 'white', desk + dx, 4, -33)
    b.place('brick-round-1x1', 'black', desk, 4, -33)
  }
  const cap = b.bricks.length
  buildChineseGableRoof(b, { x0: -16, x1: 16, z0: -43, z1: -27, yBase: 24, ridgeAxis: 'x',
    roofColor: 'lego-72', trimColor: 'yellow', gableColor: 'red', beamColor: 'brown',
    lanternPositions: [-11, -5, 4, 10].map(x => ({ x, z: -29 })) })
  return cap
}

function pressBench(b: ArchitectureBuilder, x: number, z: number) {
  for (const dz of [0, 6]) {
    b.place('brick-2x2', 'brown', x, .8, z + dz)
    for (let i = 0; i < 3; i++) b.place('brick-2x2', 'brown', x, 2.4 + i * H, z + dz)
  }
  b.place('plate-2x8', 'brown', x, 2, z, 1)
  b.place('plate-2x4', 'black', x, 2.4, z + 2, 1)
  b.place('plate-2x4', 'white', x, 2.8, z + 2, 1)
  b.place('plate-2x4', 'brown', x, 3.2, z + 2, 1)
  for (const y of [3.6, 4.8]) b.place('brick-round-2x2-axle', 'black', x, y, z + 3)
  b.place('brick-2x8', 'brown', x, 6, z, 1)
  b.place('plate-2x6', 'red', x, 7.2, z + 1, 1)
}

function workshop(b: ArchitectureBuilder, x: number, z: number) {
  const print = x < 0
  const courses = print ? 7 : 6
  const timber = 'brown'
  b.plateFloor(x - 8, x + 8, z - 7, z + 7, P, 'tan')
  for (const dx of [-8, 6]) {
    for (const dz of [-6, 4]) b.pillar({ x: x + dx, z: z + dz, y0: .8, courses,
      baseColor: 'gray', color: timber, capitalColor: 'red' })
    b.wallSegment({ axis: 'z', fixed: x + dx, from: z - 4, to: z + 4, y0: .8, courses, thickness: 2,
      color: (_, j) => j === 0 || j === courses - 1 ? timber : 'white',
      openings: [{ from: z - 3, to: z + 3, yStart: 3.2, yEnd: .8 + (courses - 1) * H }] })
  }
  for (const dz of [-6, 5]) {
    for (const dx of [-6, 3]) {
      b.wallSegment({ axis: 'x', fixed: z + dz, from: x + dx, to: x + dx + 3, y0: .8, thickness: 1,
        courses, color: (_, j) => j === 0 || j === courses - 1 ? timber : 'tan',
        openings: [{ from: x + dx + 1, to: x + dx + 3, yStart: 3.2, yEnd: .8 + (courses - 1) * H, glazeColor: 'trans-yellow' }] })
    }
  }
  if (print) {
    pressBench(b, x - 5, z - 4)
    pressBench(b, x + 4, z - 4)
  } else {
    for (const dx of [-6, 3]) {
      for (let dz = -4; dz <= 2; dz += 4) {
        b.place('brick-2x4', timber, x + dx, .8, z + dz, 1)
        b.place('plate-2x4', 'tan', x + dx, 2, z + dz, 1)
        for (const offset of [0, 2]) {
          b.place('plate-2x2', offset ? 'red' : 'green', x + dx, 2.4, z + dz + offset)
          b.place('plate-2x2', 'white', x + dx, 2.8, z + dz + offset)
          b.place('tile-2x2', offset ? 'red' : 'green', x + dx, 3.2, z + dz + offset)
        }
      }
    }
  }
  const cap = b.bricks.length
  const { ridgeTopY } = buildChineseGableRoof(b, { x0: x - 10, x1: x + 10, z0: z - 8, z1: z + 8, yBase: .8 + (courses + 4) * H,
    ridgeAxis: print ? 'x' : 'z', doubleEave: false, roofColor: print ? 'brown' : 'green', trimColor: 'black',
    gableColor: 'tan', maxTiers: print ? 5 : 6 })
  if (print) {
    // Two vents over the block presses, one on each side of the aisle.
    for (const dx of [-7, 3]) {
      for (const end of [0, 3]) b.place('brick-1x4', 'brown', x + dx + end, ridgeTopY, z - 2, 1)
      b.place('plate-4x6', 'lego-72', x + dx - 1, ridgeTopY + H, z - 2)
      for (const edge of [-1, 1, 3]) {
        b.place('slope-2x2', 'brown', x + dx + edge, ridgeTopY + 1.6, z - 2)
        b.place('slope-2x2', 'brown', x + dx + edge, ridgeTopY + 1.6, z, 2)
      }
      b.place('plate-2x6', 'lego-72', x + dx - 1, ridgeTopY + 2.8, z - 1)
    }
  } else {
    // Amber clerestory along the sewing tables, turned across the skyline.
    for (const dx of [-2, 1]) {
      for (const dz of [-5, -1, 3]) b.place('brick-1x2', 'brown', x + dx, ridgeTopY, z + dz, 1)
      for (const dz of [-3, 1]) b.place('brick-1x2', 'trans-yellow', x + dx, ridgeTopY, z + dz, 1)
    }
    for (const dz of [-6, 0]) b.place('plate-4x6', 'brown', x - 2, ridgeTopY + H, z + dz, 1)
    for (const dz of [-6, -2, 2]) {
      b.place('slope-2x4', 'green', x - 2, ridgeTopY + 1.6, z + dz, 3)
      b.place('slope-2x4', 'green', x, ridgeTopY + 1.6, z + dz, 1)
    }
    for (const dz of [-6, 0]) b.place('plate-2x6', 'lego-72', x - 1, ridgeTopY + 2.8, z + dz, 1)
  }
  return cap
}

// Four posts shelter the crank, not the whole forecourt. The visitor can
// stand beside the delivery bucket on the east end of the pergola.
function wellHouse(b: ArchitectureBuilder) {
  for (const x of [-36, -25]) {
    for (const z of [-11, -7]) b.pillar({ x, z, y0: P, courses: 6, color: 'brown',
      baseColor: 'gray', capitalColor: 'brown', round: true })
  }
  for (const z of [-11, -6]) {
    b.place('brick-1x6', 'lego-72', -33, P, z)
    b.place('brick-1x6', 'gray', -33, 1.6, z)
  }
  for (const x of [-33, -28]) {
    for (const y of [P, 1.6]) b.place('brick-1x4', 'gray', x, y, -10, 1)
    for (const y of [2.8, 4, 5.2]) b.place('brick-1x1', 'brown', x, y, -9)
  }
  b.place('plate-4x4', 'blue', -32, P, -10)
  b.place('brick-1x6', 'brown', -33, 6.4, -9)
  for (const y of [2.8, 4, 5.2]) b.place('brick-round-1x1', 'tan', -31, y, -9)
  b.place('brick-round-2x2-axle', 'brown', -31, 1.6, -9)
  b.place('plate-2x2', 'blue', -31, 1.2, -9)
  b.place('plate-2x2', 'blue', -31, .8, -9)
  // The roof hips recede towards a short, unadorned clay ridge.
  const cap = b.bricks.length
  b.spanningDeck(-37, -23, -13, -5, 11.2, 'brown')
  for (let i = 0; i < 3; i++) {
    const y = 12 + H * i
    for (let x = -37 + i; x < -23 - i; x += 2) {
      b.place('slope-2x2', i ? 'lego-72' : 'gray', x, y, -13 + i)
      b.place('slope-2x2', i ? 'lego-72' : 'gray', x, y, -7 - i, 2)
    }
    for (let z = -11 + i; z < -7 - i; z += 2) {
      b.place('slope-2x2', 'lego-72', -37 + i, y, z, 3)
      b.place('slope-2x2', 'lego-72', -25 - i, y, z, 1)
    }
  }
  b.place('plate-2x10', 'brown', -35, 15.6, -10)
  return cap
}

function paperGarden(b: ArchitectureBuilder) {
  // A frame on either side of the path. Damp sheets hang clear of the
  // ground; one unfilled bay reveals the bamboo rail from the south.
  for (const x of [16, 30]) {
    for (const z of [-11, -7]) {
      for (const dx of [0, 7]) {
        b.place('brick-2x2', 'gray', x + dx, P, z)
        for (let i = 0; i < 4; i++) b.place('brick-1x1', 'brown', x + dx, 1.6 + i * H, z)
      }
      b.place('brick-1x4', 'brown', x, 6.4, z)
      b.place('brick-1x4', 'brown', x + 4, 6.4, z)
      b.place('plate-2x8', 'tan', x, 7.6, z)
      for (const dx of [1, 4]) {
        if (z === -7 && x === 16 && dx === 4) continue
        const color = x === 30 && z === -11 ? 'tan' : 'white'
        for (let j = 0; j < 3; j++) b.place('brick-1x2', color, x + dx, 2.8 + j * H, z)
        b.place('plate-1x2', dx === 1 ? 'red' : 'green', x + dx, 2.4, z)
      }
    }
  }
}

// Two forked lamps flank an uninterrupted view of the archive from the
// market. No beam across the south seam: the adjacent belfry is taller.
function lanterns(b: ArchitectureBuilder) {
  for (const x of [-8, 6]) {
    b.place('plate-4x4', 'gray', x - 1, P, -4)
    b.pillar({ x, z: -3, y0: .8, courses: 5, baseColor: 'gray', color: 'red', capitalColor: 'brown' })
    b.place('brick-2x8', 'brown', x - 3, 6.8, -3)
    b.place('plate-2x8', 'black', x - 3, 8, -3)
    for (const dx of [-3, 3]) {
      b.place('slope-2x2', 'lego-72', x + dx, 8.4, -3, dx < 0 ? 1 : 3)
      b.place('plate-2x2', 'red', x + dx, 6.4, -3)
      for (const y of [4, 5.2]) b.place('brick-round-2x2-axle', 'trans-orange', x + dx, y, -3)
      b.place('plate-2x2', 'red', x + dx, 3.6, -3)
    }
    b.place('brick-2x2', 'black', x, 8.4, -3)
    b.place('cone-2x2', 'yellow', x, 9.6, -3)
  }
}

function pineBank(b: ArchitectureBuilder) {
  // Windbreak behind the workshops. Trees share a narrow bank, not the
  // walking surface; crown tiers are offset to lean towards the archive.
  for (const side of [-1, 1]) {
    const left = side < 0 ? -40 : 20
    b.plateFloor(left, left + 20, -44, -38, P, 'green')
    for (const [distance, z, height] of [[23, -42, 4], [30, -41, 6], [37, -42, 3]]) {
      const x = side * distance - 1
      for (let i = 0; i < height; i++) b.place('brick-round-2x2-axle', 'brown', x, .8 + i * H, z)
      const y = .8 + height * H
      b.place('plate-4x6', 'lego-28', x - 2, y, z - 1)
      for (const dx of [-2, 2]) b.place('slope-2x4', 'green', x + dx, y + P, z - 1, dx < 0 ? 3 : 1)
      b.place('brick-2x2', 'brown', x, y + P, z)
      b.place('plate-4x4', 'green', x - 1 - side, y + 1.6, z - 1)
      for (const dx of [-1, 1]) b.place('slope-2x4', 'green', x + dx - side, y + 2, z - 1, dx < 0 ? 3 : 1)
      b.place('plate-2x2', 'green', x - side, y + 3.2, z)
      b.place('cone-2x2', 'green', x - side, y + 3.6, z)
    }
  }
}

export function buildScriptorium(zh = true) {
  const b = new ArchitectureBuilder(prefix)
  const structures: BrickStructure[] = []
  const steps: BuildStep[] = []
  function add(key: string, cn: string, en: string, text: string, english: string, build: () => number | void) {
    const start = b.bricks.length
    const cap = build()
    const id = 'struct-' + prefix + '-' + key
    const brickIds = b.bricks.slice(start).map(p => p.id)
    const name = zh ? cn : en
    const description = zh ? text : english
    structures.push({ id, name, description, brickIds,
      ...(typeof cap === 'number' ? { roofBrickIds: brickIds.slice(cap - start) } : {}) })
    steps.push({ id: 'step-' + id, title: zh ? '搭建' + name : 'Build ' + name, description, brickIds })
  }
  add('lane', '书院南巷', 'Book lane', '从晨钟集循石路而来。', 'Follow the stone path from Bell Market.', () => paving(b))
  add('ink', '洗墨庭', 'Ink court', '西砚东泉，台上摊着待校的经卷。', 'Ink to the west, spring water to the east, open scrolls on the terrace.', () => courtyard(b))
  add('library', '藏经楼', 'Sutra archive', '从东西石阶送书入楼，在窗下校读。', 'Bring the books up either side stair to the reading desks.', () => archive(b))
  add('press', '雕版作', 'Block press', '压版下还留着一张经纸。', 'A sheet of paper is still in the press.', () => workshop(b, -27, -25))
  add('bindery', '装帧斋', 'Bindery', '红绿两色书衣分卷装订。', 'Sort the volumes by red and green binding.', () => workshop(b, 27, -26))
  add('well', '汲墨井', 'Printer’s well', '汲清水研墨，井棚东侧留出提桶的位置。', 'Draw water to grind ink beside the covered well.', () => wellHouse(b))
  add('garden', '晾纸园', 'Paper garden', '阴干纸张后，沿小径送往装帧斋。', 'Hang paper in the shade, then carry it north to the bindery.', () => paperGarden(b))
  add('lanterns', '引卷灯', 'Folio lamps', '双灯之间望见藏经楼的楼脊。', 'Look between the forked lanterns to see the archive roof.', () => lanterns(b))
  add('bank', '护经松坡', 'Pine bank', '院后的松林为经纸遮风。', 'Pines shield the court from the north wind.', () => pineBank(b))
  const anchors = [south, foot, ink, stage, library, press, bindery, well, garden, west, east, westStep, eastStep]
  districtAnnex(b, structures, steps, 'struct-' + prefix + '-well', () => {
    for (const x of [-36, -25]) for (const z of [-11, -7]) {
      for (let i = 0; i < 3; i++) b.place('brick-round-2x2-axle', 'brown', x, 7.6 + H*i, z)
    }
    return b.bricks.length
  })
  for (const [key, x, z, courses] of [['press', -27, -25, 7], ['bindery', 27, -26, 6]] as const) {
    districtAnnex(b, structures, steps, 'struct-' + prefix + '-' + key, () => {
      // Clerestories draw more light over the workshops, with no change to desk or doorway height.
      for (const dx of [-8, 6]) for (const dz of [-6, 4]) {
        for (let i = 0; i < 4; i++) b.place('brick-2x2', i === 3 ? 'red' : 'brown', x + dx, .8 + H*(courses+i), z + dz)
      }
      if (key === 'bindery') for (const dx of [-8, 6]) {
        for (let i = 0; i < 4; i++) b.place('brick-1x1', 'brown', x + dx, .8 + H*(courses+i), z - 2)
      }
      return b.bricks.length
    })
  }
  districtAnnex(b, structures, steps, 'struct-' + prefix + '-library', () => {
    // A north stacks wing. Access is around both ends of the existing shelves;
    // the reading desk, stair locations and route to the proofreading terrace stay put.
    b.plateFloor(-14, 14, -50, -44, 0, 'gray')
    for (let z = -50; z < -42; z += 2) {
      for (const x of [-14, -6, 2]) b.place('brick-2x8', 'gray', x, P, z)
      b.place('brick-2x4', 'gray', 10, P, z)
    }
    b.spanningDeck(-14, 14, -50, -42, 1.6, 'tan')
    for (const x of [-14, 12]) b.pillar({ x, z: -47, y0: 2.4, courses: 8,
      color: 'lego-70', round: true, baseColor: 'gray', capitalColor: 'brown' })
    for (const [x, z] of [[-14,-40],[-14,-30],[12,-40],[12,-30],[-6,-31],[4,-31],[-14,-47],[12,-47]]) {
      for (let i = 0; i < 10; i++) b.place('brick-round-2x2-axle', i === 9 ? 'brown' : 'lego-70', x, 12 + H*i, z)
    }
    const cap = b.bricks.length
    b.place('plate-2x4', 'brown', 0, 23.6, -45, 1)
    b.spanningDeck(-16, 16, -51, -43, 24, 'brown')
    for (let x = -16; x < 16; x += 4) b.place('slope-2x4', 'lego-72', x, 24.8, -51)
    return cap
  })
  return { bricks: groupedDistrictParts(b, structures), structures, steps, routes, anchors }
}
