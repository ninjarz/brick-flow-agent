import { districtAnnex, groupedDistrictParts } from './journeyWestDistrictAnnex'
import { ArchitectureBuilder, ARCH_BRICK_H as H, ARCH_PLATE_H as P } from '../lib/brickArchitecture'
import type { BrickColor, BrickStructure, BuildStep } from '../types/bricks'
import type { LongRoadDistrict } from './journeyWestLongRoad'

/** Watergate relief station, [-36,36) × [0,44). Two independent crossings:
 * the high red arcade for pedestrians and a flat service bridge for carts.
 * A grain lighter and its gangway use the eastern reach, off the main road. */
const prefix = 'xy-atlas-canal'
const point = (id: string, x: number, z: number, nameZh: string, nameEn: string, y = P) =>
  ({ id: `${prefix}-${id}`, x, y, z, nameZh, nameEn })
const north = point('north', 0, 0, '晨钟集南巷', 'South lane to Bell Market')
const upstream = point('north-bank', 0, 14, '桥北', 'North bank')
const bridge = point('bridge', 0, 22, '济民廊桥', 'Relief Bridge', 1.6)
const downstream = point('south-bank', 0, 30, '桥南', 'South bank')
const south = point('south', 0, 44, '南驿道', 'South post road')
const relief = point('relief', 17, 30, '领粥处', 'Serving line')
const warehouse = point('warehouse', -22, 6, '常平仓', 'Public granary', .8)
const bath = point('bath', 18, 6, '净水堂', 'Washhouse', .8)
const kitchen = point('kitchen', 17, 38, '百家灶', 'Common kitchen', .8)
const cart = point('cart', -22, 14, '运粮口', 'Cart stop')
const wicket = point('wicket', -22, 22, '运粮便桥', 'Cart bridge', .8)
const porter = point('porter', -22, 30, '担夫埠', 'Porters’ quay')
const wash = point('wash', 18, 14, '净水埠', 'Laundry quay')
const barge = point('barge', 24, 23, '漕粮船', 'Grain lighter', .8)
const cistern = point('cistern', -22, 38, '蓄水院', 'Cistern court')
const routes = [
  [north, upstream, bridge, downstream, south],
  [upstream, cart, wicket, porter, downstream],
  [cart, warehouse, point('warehouse-yard', -8, 6, '称粮院', 'Weighing yard'), point('cross', 0, 6, '过街巷', 'Cross lane')],
  [upstream, wash, bath, point('bath-yard', 8, 6, '晾衣院', 'Drying yard'), point('bath-turn', 0, 6, '水巷', 'Water lane')],
  [wash, point('landing', 24, 14, '栈板', 'Gangway'), barge],
  [downstream, relief, kitchen, point('kitchen-yard', 5, 38, '灶边巷', 'Kitchen alley'), point('road', 0, 38, '南驿口', 'South road')],
  [porter, cistern, point('jar', -8, 38, '水瓮架', 'Jar rack'), point('water-turn', 0, 38, '水担巷', 'Carriers’ lane')],
  [relief, point('east', 31, 30, '舷边', 'Barge lookout'), point('stoves', 31, 39, '柴房', 'Firewood stack')],
]
const anchors = [north, south, upstream, bridge, downstream, relief, warehouse, bath, kitchen, wicket, barge, cistern, cart, porter, wash]

function banks(b: ArchitectureBuilder) {
  for (let z = 0; z < 44; z += 4) {
    for (let x = -36; x < 36; x += 8) {
      const quay = z === 12 || z === 28
      const water = z >= 16 && z < 28
      const color = water ? 'blue' : x === -4 ? 'tan' : quay ? 'gray' :
        x === -36 || x === 28 || z === 0 || z === 40 ? 'lego-28' : 'tan'
      b.place('plate-4x8', color, x, 0, z)
    }
  }
  for (const z of [16, 27]) {
    // Stone cope on the water side: keep the three ramp mouths clear.
    for (const [from, to] of [[-36, -25], [-19, -4], [4, z === 16 ? 22 : 36], ...(z === 16 ? [[26, 36]] : [])]) {
      b.wallSegment({ axis: 'x', fixed: z, from, to, thickness: 1, courses: 1, y0: P, color: 'lego-72' })
      for (const x of [from, to - 1]) {
        b.place('brick-round-1x1', 'brown', x, 1.6, z)
        b.place('round-1x1-plate', 'tan', x, 2.8, z)
      }
    }
  }
  for (const [x, z] of [[-34, 21], [-32, 20], [-29, 24], [-16, 22], [-12, 20], [-10, 25],
    [6, 21], [8, 24], [14, 18], [30, 20], [32, 24]]) {
    b.place('tile-1x2', 'cyan', x, P, z)
  }
}

function ferryBridge(b: ArchitectureBuilder) {
  for (let z = 16; z < 28; z += 2) {
    b.place('plate-2x6', z === 16 || z === 26 ? 'tan' : 'brown', -25, P, z)
  }
  for (const x of [-25, -20]) {
    for (const z of [16, 20, 23, 27]) b.place('brick-1x1', 'brown', x === -25 && (z === 20 || z === 23) ? x - 4 : x, .8, z)
    for (const z of [16, 20, 24]) b.place('plate-1x4', 'tan', x === -25 && z === 20 ? x - 4 : x, 2, z, 1)
  }
}

function lantern(b: ArchitectureBuilder, x: number, z: number, top: number) {
  b.place('round-1x1-plate', 'red', x, top - 2, z)
  b.place('brick-round-1x1', 'orange', x, top - 1.6, z)
  b.place('round-1x1-plate', 'black', x, top - P, z)
}

function arcade(b: ArchitectureBuilder) {
  for (const start of [16, 26]) {
    const dz = start === 16 ? 2 : -2
    for (let i = 0; i < 3; i++) {
      const z = start + i * dz
      for (let layer = 0; layer < i; layer++) b.place('plate-2x8', 'gray', -4, P + layer * P, z)
      b.place('plate-2x8', i === 1 ? 'brown' : 'lego-70', -4, P + i * P, z)
      for (const x of [-4, 3]) {
        for (let j = 0; j < (i === 2 ? 6 : 1); j++) {
          b.place('brick-1x2', j === 0 ? 'gray' : 'red', x, .8 + i * P + j * H, z, 1)
        }
        if (i !== 2) b.place('plate-1x2', 'red', x, 2 + i * P, z, 1)
      }
    }
  }
  const cap = b.bricks.length
  for (const x of [-4, 3]) for (const z of [17, 26]) lantern(b, x, z, 13.6)
  b.spanningDeck(-5, 5, 16, 28, 13.6, 'brown')
  for (let i = 0; i < 4; i++) {
    const y = 14.4 + i * H
    for (const z of [16, 20, 24]) {
      b.place('slope-2x4', i ? 'lego-72' : 'black', -5 + i, y, z, 3)
      b.place('slope-2x4', i ? 'lego-72' : 'black', 3 - i, y, z, 1)
    }
    if (i < 3) for (const z of [17, 26]) {
      b.wallSegment({ axis: 'x', fixed: z, from: -3 + i, to: 3 - i, thickness: 1,
        y0: y, courses: 1, color: i === 1 ? 'tan' : 'red' })
    }
  }
  for (const z of [16, 22]) b.place('plate-2x6', 'black', -1, 19.2, z, 1)
  for (const z of [16, 26]) {
    b.place('brick-round-2x2-axle', 'red', -1, 19.6, z)
    b.place('cone-2x2', 'yellow', -1, 20.8, z)
  }
  return cap
}

type Hall = typeof warehouse

// Canal-side doors are flanked by open service shutters. Facing the high
// street, a second door connects each workspace directly to its own yard.
function hall(b: ArchitectureBuilder, p: Hall, extended: boolean) {
  const { x, z } = p
  const face = p === kitchen ? -1 : 1
  const half = p === bath ? 8 : 10
  const courses = p === warehouse ? 7 : 6
  const timber = p === kitchen ? 'red' : 'brown'
  const masonry = p === warehouse ? 'tan' : 'white'
  const top = .8 + courses * H
  const wall = (_: number, i: number): BrickColor => i === 0 ? 'gray' : i === courses - 1 ? timber : masonry
  const front = z + (face === 1 ? 4 : -5)
  const back = z + (face === 1 ? (extended ? -9 : -5) : (extended ? 8 : 4))
  b.plateFloor(x - half, x + half, z - 6, z + 6, P, p === bath ? 'gray' : 'tan')
  const door = { yStart: .8, yEnd: 6.8 }
  for (const fixed of [x - half + 1, x + half - 2]) {
    b.wallSegment({ axis: 'z', fixed, from: z - 4, to: z + 4, y0: .8, courses, thickness: 1, color: wall,
      openings: Math.abs(fixed) < Math.abs(x) ? [{ ...door, from: z - 2, to: z + 2 }] : [] })
  }
  for (const fixed of [front, back]) {
    const windows = [x - half + 2, x + half - 5].map(from => ({ from, to: from + 3, yStart: 3.2, yEnd: 5.6 }))
    b.wallSegment({ axis: 'x', fixed, from: x - half + 1, to: x + half - 1, thickness: 1,
      y0: .8, courses, color: wall, openings: fixed === front ? [...windows, { ...door, from: x - 2, to: x + 2 }] : windows })
  }
  // Each frontage has its own trade colours: grain, water and fire.
  const trim = p === bath ? 'green' : p === warehouse ? 'brown' : 'red'
  for (const dx of [-3, 2]) for (let j = 0; j < 5; j++) {
    b.place('brick-1x1', j ? trim : 'gray', x + dx, .8 + j * H, front + face)
  }
  for (const side of [front, back]) {
    const sill = side === front ? front + face : back - face
    for (const dx of [-half + 2, half - 5]) {
      for (const y of [3.2, 4.4]) b.place('brick-1x1', 'brown', x + dx + 1, y, side)
      b.place('plate-1x4', 'brown', x + dx - Number(dx < 0), 2, sill)
      for (const edge of [dx, dx + 2]) b.place('brick-1x1', 'gray', x + edge, .8, sill)
    }
  }
  for (const dx of [-3, 1]) {
    for (let i = 0; i < 5; i++) b.place('brick-1x2', i === 0 ? 'gray' : timber, x + dx, .8 + i * H, back - face)
  }
  if (p === warehouse) store(b)
  else if (p === kitchen) stoves(b)
  else basins(b)
  const cap = b.bricks.length
  for (const dx of [-half + 2, half - 3]) lantern(b, x + dx, front + face, top)
  b.place('brick-2x8', trim, x - 4, 6.8, front + (face > 0 ? 1 : -2))
  if (p === warehouse) b.place('brick-2x8', 'tan', x - 4, 8, front + 1)
  b.spanningDeck(x - half, x + half, z - 6, z + 6, top, 'brown')
  const tile = p === warehouse ? 'brown' : 'lego-72'
  // Low-pitched tiled skirts step back to the rooftop drying terrace.
  for (let i = 0; i < 3; i++) {
    for (let u = x - half; u < x + half; u += 4) {
      b.place('slope-2x4', i === 0 ? (p === bath ? 'green' : 'black') : tile, u, top + .8 + i * H, z - 6 + i)
      b.place('slope-2x4', i === 0 ? (p === bath ? 'green' : 'black') : tile, u, top + .8 + i * H, z + 4 - i, 2)
    }
    for (const fixed of [x - half + 1, x + half - 2]) {
      b.wallSegment({ axis: 'z', fixed, from: z - 4 + i, to: z + 4 - i, thickness: 1,
        courses: 1, y0: top + .8 + i * H, color: i === 1 ? masonry : timber })
    }
  }
  const y = top + 4.4
  for (let u = x - half; u < x + half; u += 4) b.place('plate-4x6', tile, u, y, z - 3, 1)
  if (p === warehouse) {
    // Louvered clerestory for drying grain, set back from the gable ends.
    for (const dx of [-6, -2, 2, 5]) for (const dz of [-2, 1]) b.place('brick-1x1', 'brown', x + dx, y + P, z + dz)
    for (const dx of [-6, -2, 2]) {
      b.place('slope-2x4', 'lego-72', x + dx, y + 1.6, z - 2)
      b.place('slope-2x4', 'lego-72', x + dx, y + 1.6, z, 2)
    }
  } else if (p === kitchen) {
    for (const dx of [3, 6]) {
      for (let i = 0; i < 3; i++) b.place('brick-2x2', 'gray', x + dx, y + P + i * H, z)
      b.place('plate-2x2', 'black', x + dx, y + 4, z)
    }
  } else {
    // A squat green lantern vent over the heated pools.
    for (const dx of [-8, 0]) b.place('plate-2x8', 'black', x + dx, y + P, z - 1)
    for (const dx of [-3, 2]) for (const dz of [-1, 0]) b.place('brick-1x1', 'brown', x + dx, y + .8, z + dz)
    b.place('plate-2x8', 'tan', x - 4, y + 2, z - 1)
    for (const dx of [-4, 0]) {
      b.place('slope-2x4', 'green', x + dx, y + 2.4, z - 2)
      b.place('slope-2x4', 'green', x + dx, y + 2.4, z, 2)
    }
    b.place('plate-2x8', 'black', x - 4, y + 3.6, z - 1)
    for (const dx of [-8, 6]) b.place('slope-2x2', 'green', x + dx, y + .8, z - 1, dx < 0 ? 1 : 3)
  }
  return cap
}

function sacks(b: ArchitectureBuilder, x: number, y: number, z: number, high: boolean) {
  for (const dx of [0, 2]) b.place('brick-round-2x2-axle', 'tan', x + dx, y, z)
  b.place('plate-2x4', 'brown', x, y + H, z)
  if (high) b.place('brick-round-2x2-axle', 'tan', x + 1, y + 1.6, z)
}

function store(b: ArchitectureBuilder) {
  for (const z of [2, 5, 8]) sacks(b, -30, .8, z, z !== 8)
  for (const x of [-26, -22]) sacks(b, x, .8, 2, x === -22)
  for (const z of [2, 9]) {
    b.place('brick-1x2', 'brown', -16, .8, z)
    b.place('plate-1x4', 'brown', -18, 2, z)
    b.place('tile-1x2', 'white', -17, 2.4, z)
  }
}

function stoves(b: ArchitectureBuilder) {
  for (const x of [20, 23]) {
    b.place('brick-2x2', 'gray', x, .8, 38)
    b.place('plate-2x2', 'orange', x, 2, 38)
    b.place('brick-round-2x2-axle', 'black', x, 2.4, 38)
    b.place('round-1x1-plate', 'white', x, 3.6, 38)
  }
  for (const x of [9, 13]) {
    b.place('brick-2x2', 'brown', x, .8, 34)
    b.place('plate-2x2', 'tan', x, 2, 34)
    for (const dx of [0, 1]) b.place('round-1x1-plate', 'white', x + dx, 2.4, 34)
  }
  for (const x of [11, 19]) sacks(b, x, .8, 40, false)
}

function basins(b: ArchitectureBuilder) {
  for (const z of [2, 6]) {
    for (const u of [z, z + 3]) b.place('brick-1x4', 'gray', 20, .8, u)
    for (const x of [20, 23]) b.place('brick-1x2', 'gray', x, .8, z + 1, 1)
    b.place('plate-2x2', 'cyan', 21, .8, z + 1)
    b.place('tile-1x2', 'white', 20, 2, z)
    b.place('brick-round-1x1', 'brown', 23, 2, z + 3)
  }
  for (const x of [12, 15]) b.place('brick-1x2', 'brown', x, .8, 2, 1)
  b.place('plate-2x4', 'brown', 12, 2, 2)
  b.place('tile-1x2', 'white', 13, 2.4, 3)
}

// The lighter has a low pointed bow and a furled ochre sail. The landing
// bridges the gunwale gap, so boarding is a normal step, not a teleport.
function lighter(b: ArchitectureBuilder) {
  for (const z of [16, 18]) b.place('plate-2x4', 'tan', 22, P, z)
  for (const x of [12, 20]) b.place('plate-6x8', 'brown', x, P, 20)
  for (const x of [10, 28]) b.place('plate-2x4', 'brown', x, P, 21, 1)
  b.place('plate-2x2', 'brown', 8, P, 22)
  for (const [from, to, z] of [[12, 22, 20], [26, 28, 20], [12, 28, 25]]) {
    b.wallSegment({ axis: 'x', from, to, fixed: z, y0: .8, courses: 1, thickness: 1, color: 'brown' })
  }
  b.place('slope-2x2', 'brown', 8, .8, 22, 3)
  b.place('brick-1x4', 'brown', 29, .8, 21, 1)
  for (const z of [21, 23]) sacks(b, 13, .8, z, z === 23)
  for (let i = 0; i < 8; i++) b.place('brick-round-1x1', 'brown', 18, .8 + i * H, 22)
  for (let i = 0; i < 5; i++) {
    b.place('brick-1x4', i % 2 === 0 ? 'tan' : 'orange', 14, 4.4 + i * H, 22)
    b.place('brick-1x2', i % 2 === 0 ? 'tan' : 'orange', 19, 4.4 + i * H, 22)
  }
  b.place('brick-1x6', 'brown', 14, 10.4, 22)
  b.place('brick-1x1', 'brown', 20, 10.4, 22)
  b.place('plate-1x4', 'red', 17, 11.6, 22)
}

function courts(b: ArchitectureBuilder) {
  for (const z of [33, 42]) b.place('brick-2x8', 'gray', -32, P, z)
  for (const x of [-32, -26]) {
    for (const z of [35, 39]) b.place('brick-2x3', 'gray', x, P, z, 1)
    b.place('brick-1x2', 'gray', x, P, 38)
  }
  for (const z of [35, 37, 39]) b.place('plate-2x4', 'blue', -30, P, z)
  b.place('plate-1x4', 'cyan', -30, P, 41)
  // Two gantry posts, a well sweep and a hanging bucket.
  for (const z of [34, 42]) for (let i = 0; i < 4; i++) b.place('brick-1x1', 'brown', -28, 1.6 + i * H, z)
  for (const z of [34, 38]) b.place('brick-1x4', 'brown', -28, 6.4, z, 1)
  b.place('brick-1x1', 'brown', -28, 6.4, 42)
  b.place('plate-1x4', 'tan', -28, 7.6, 36, 1)
  b.place('plate-1x4', 'tan', -28, 7.6, 40, 1)
  for (const y of [4, 5.2]) b.place('brick-round-1x1', 'tan', -28, y, 38)
  b.place('brick-round-2x2-axle', 'brown', -29, 2.8, 37)
  for (const z of [33, 40]) {
    for (const x of [-17, -12]) b.place('brick-1x2', 'brown', x, P, z, 1)
    b.place('plate-2x6', 'brown', -17, 1.6, z)
    for (const x of [-17, -15, -13]) b.place('brick-round-2x2-axle', 'brown', x, 2, z)
  }
  for (const z of [34, 36, 38]) for (let i = 0; i < 2; i++) {
    b.place('brick-2x3', i ? 'tan' : 'brown', 33, P + i * H, z)
  }
  for (const x of [5, 9]) for (let i = 0; i < 3; i++) b.place('brick-1x1', 'brown', x, P + i * H, 2)
  b.place('brick-1x6', 'brown', 5, 4, 2)
  for (const x of [6, 8]) b.place('brick-1x1', 'white', x, 2.8, 2)
  for (const x of [-12, -8]) sacks(b, x, P, 9, x === -12)
  for (const [x, z, courses] of [[-35, 6, 4], [31, 5, 5], [28, 9, 3], [-34, 31, 4], [-6, 41, 3], [30, 41, 5]]) {
    for (let i = 0; i < courses; i++) b.place('brick-round-2x2-axle', 'brown', x, P + i * H, z)
    const y = P + courses * H
    b.place('plate-4x4', 'green', x - 1, y, z - 1)
    if (courses === 3) {
      b.place('plate-2x4', 'green', x - 1, y + P, z)
      b.place('slope-2x2', 'green', x - 1, y + .8, z, 3)
      b.place('slope-2x2', 'green', x + 1, y + .8, z, 1)
    } else {
      for (const dx of [-1, 1]) b.place('plate-2x4', 'green', x + dx, y + P, z - 1, 1)
      b.place('plate-2x6', 'lego-28', x - 1, y + .8, Math.min(38, z - 2), 1)
      b.place('plate-2x2', 'lego-28', x + 1, y + .8, z)
      b.place('round-1x1-plate', 'orange', x + 2, y + .8, z - 1)
      b.place('brick-round-2x2-axle', 'green', x, y + 1.2, z)
      b.place('cone-2x2', 'green', x, y + 2.4, z)
    }
  }
}

export function buildCanalDistrict(zh = true, extended = false) {
  const b = new ArchitectureBuilder(prefix)
  const structures: BrickStructure[] = []
  const steps: BuildStep[] = []
  function group(p: Hall, cn: string, en: string, assemble: () => void | number) {
    const start = b.bricks.length
    const cap = assemble()
    const id = 'struct-' + p.id
    const name = zh ? p.nameZh : p.nameEn
    const description = zh ? cn : en
    const brickIds = b.bricks.slice(start).map(part => part.id)
    structures.push({ id, name, description, brickIds,
      ...(typeof cap === 'number' ? { roofBrickIds: brickIds.slice(cap - start) } : {}) })
    steps.push({ id: 'step-' + id, title: zh ? '搭建' + name : 'Build ' + name, description, brickIds })
  }
  group(point('channel', 0, 0, '济水埠', 'Watergate'), '青石岸沿运河两侧展开。', 'Dressed stone runs along both banks.', () => banks(b))
  group(bridge, '过三阶木板，在朱柱下听水声。', 'Climb three planks to the red arcade.', () => arcade(b))
  group(wicket, '西面低桥专运粮车。', 'A low cart bridge serves the grain store.', () => ferryBridge(b))
  group(warehouse, '从侧门称粮，过正门装车。', 'Weigh grain at the side door and load carts out front.', () => hall(b, warehouse, extended))
  group(bath, '净水石池旁，白布晾在西院。', 'Cloth dries in the west yard beside two stone pools.', () => hall(b, bath, extended))
  group(kitchen, '顺着双烟囱找到桥南粥棚。', 'Twin chimneys mark the kitchen on the south bank.', () => hall(b, kitchen, extended))
  group(barge, '循北岸的栈板登船查看米粮。', 'Take the gangway on the north quay to inspect the rice.', () => lighter(b))
  group(cistern, '便桥下游，挑水人把水瓮放上架子。', 'Water carriers leave their jars on racks by the pool.', () => courts(b))
  districtAnnex(b, structures, steps, 'struct-' + wicket.id, () => {
    // An open 4x4 passing bay on the west side, with the original rail on its outside edge.
    b.place('plate-4x4', 'brown', -29, P, 20)
    return b.bricks.length
  })
  districtAnnex(b, structures, steps, 'struct-' + bridge.id, () => {
    for (const x of [-4, 3]) for (const z of [20, 22]) {
      for (let i = 0; i < 4; i++) b.place('brick-1x2', 'red', x, 8.8 + H*i, z, 1)
    }
    return b.bricks.length
  })
  districtAnnex(b, structures, steps, 'struct-' + barge.id, () => {
    // Open working deck and low bollards aft; retain both gangway and mast.
    b.place('plate-2x4', 'brown', 30, P, 21, 1)
    for (const z of [21, 24]) b.place('round-1x1-plate', 'black', 31, .8, z)
    return b.bricks.length
  })
  // The compact layout abuts the market. Only the spaced catalogue has a spare outer strip.
  for (const room of extended ? [warehouse, bath, kitchen] : []) districtAnnex(b, structures, steps, 'struct-' + room.id, () => {
    const half = room === bath ? 8 : 10, rear = room.z + (room === kitchen ? 6 : -10)
    const top = .8 + (room === warehouse ? 7 : 6) * H
    for (const x of [room.x - half, room.x]) {
      const plate = half === 8 ? 'plate-4x8' : 'plate-4x10'
      b.place(plate, 'gray', x, 0, rear)
      b.place(plate, room === bath ? 'gray' : 'tan', x, P, rear)
    }
    const cap = b.bricks.length
    b.place('plate-2x4', 'brown', room.x, top - P, room.z + (room === kitchen ? 4 : -8), 1)
    // The annex is only four studs deep. Cross-bond five large plates,
    // rather than using the general deep-deck tiler for a shallow eave.
    for (const x of [room.x - half, room.x]) b.place(half === 8 ? 'plate-4x8' : 'plate-4x10', 'brown', x, top, rear)
    b.place('plate-4x8', 'brown', room.x - 4, top + P, rear)
    for (const x of [room.x - half, room.x + 4]) b.place(half === 8 ? 'plate-4x4' : 'plate-4x6', 'brown', x, top + P, rear)
    for (let x = room.x - half; x < room.x + half; x += 4) {
      b.place('slope-2x4', room === warehouse ? 'brown' : 'lego-72', x, top + .8,
        rear + (room === kitchen ? 2 : 0), room === kitchen ? 2 : 0)
    }
    return cap
  })
  return { bricks: groupedDistrictParts(b, structures), structures, steps, anchors, routes } satisfies LongRoadDistrict
}
