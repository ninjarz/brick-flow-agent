import { districtAnnex, groupedDistrictParts } from './journeyWestDistrictAnnex'
import { ArchitectureBuilder, ARCH_BRICK_H as H, ARCH_PLATE_H as P } from '../lib/brickArchitecture'
import type { SceneCheckpoint } from '../lib/sceneArchitectureRoutes'
import type { BrickColor, BrickStructure, BuildStep } from '../types/bricks'

/**
 * Bell Market / 晨钟集. Local studs, half-open [0,80) × [-28,28).
 * The road has no story gate. Each house is a two-door shortcut into a
 * courtyard, not a cul-de-sac; the four gates can be joined to other districts.
 *
 *     herb shop ─ herb racks    │   belfry ─ paper workshop
 *                        silks  │
 *   ════════════════════════════╪════════════════════════════
 *                 fruit barrow  │                 lamp stall
 *       hostel ─ stable yard    │   well ─ lantern maker
 */
const prefix = 'xy-atlas-market'
const point = (id: string, x: number, z: number, nameZh: string, nameEn: string, y = P) =>
  ({ id: `${prefix}-${id}`, x, y, z, nameZh, nameEn })

export const PILGRIM_MARKET_SEAMS = [
  { ...point('west', 0, 0, '迎香道', 'Temple road'), role: 'entry' },
  { ...point('east', 80, 0, '东行道', 'East road'), role: 'exit' },
  { ...point('north', 40, -28, '北巷口', 'North lane'), role: 'junction' },
  { ...point('south', 40, 28, '南巷口', 'South lane'), role: 'junction' },
] as const
const [west, east, north, south] = PILGRIM_MARKET_SEAMS
const crossing = point('crossing', 40, 0, '晨钟集', 'Bell Market')
// Approach on the level before climbing. Elevated NPC searches are local,
// so targeting the dais directly from the high street can stall a follower.
const bellFoot = point('bell-foot', 50, -5, '听钟台阶前', 'Belfry approach')
const bell = point('bell', 50, -16, '听钟台', 'Bell dais', 2)
const spring = point('well', 48, 15, '井台', 'Well court')

type House = {
  key: string
  x: number
  z: number
  title: [string, string]
  detail: [string, string]
  timber: BrickColor
  tile: BrickColor
  plaster: BrickColor
  courses: number
  furnish: (b: ArchitectureBuilder, x: number, z: number) => void
}

const houses: House[] = [
  {
    key: 'herbs', x: 10, z: -18, title: ['百味堂', 'Hundred Herbs'],
    detail: ['琥珀瓶按层收在药柜里，穿过东门便是晒药场。', 'Beyond the amber bottles, the east door opens onto drying racks.'],
    timber: 'brown', tile: 'lego-72', plaster: 'tan', courses: 6, furnish: medicineShop,
  },
  {
    key: 'paper', x: 68, z: -18, title: ['松烟坊', 'Pine Ink Workshop'],
    detail: ['钟楼后的小径通向印坊，案上还压着半幅经纸。', 'The lane behind the belfry leads to a press with a half-printed sheet.'],
    timber: 'brown', tile: 'gray', plaster: 'white', courses: 5, furnish: printShop,
  },
  {
    key: 'hostel', x: 14, z: 18, title: ['歇脚客舍', 'Pilgrim Rest'],
    detail: ['低矮褐瓦下，两张铺位共一盏夜灯；侧门通往饮马槽。', 'Two beds share a night light under the low tile ridge. The side door leads to the trough.'],
    timber: 'brown', tile: 'brown', plaster: 'tan', courses: 7, furnish: hostel,
  },
  {
    key: 'lanterns', x: 62, z: 18, title: ['长明灯铺', 'Long Light Lanterns'],
    detail: ['沿着老井找朱漆门框，长案上挂着刚糊好的灯。', 'Follow the old well to vermilion posts and fresh lanterns on a long bench.'],
    timber: 'red', tile: 'lego-72', plaster: 'white', courses: 5, furnish: lanternShop,
  },
]

// A local through-route and one exit to the paved side yard for each home.
// List the sill as its own waypoint so a blocked jamb cannot go unnoticed.
function houseRoute({ key, x, z, title }: House) {
  const side = x < 40 ? 1 : -1
  return [
    point(`${key}-lane`, x, 0, '街口', 'High street'),
    point(`${key}-door`, x, z - Math.sign(z) * 5, `${title[0]}正门`, `${title[1]} entrance`, .8),
    point(key, x, z, ...title, .8),
    point(`${key}-side`, x + side * 6, z, `${title[0]}侧门`, `${title[1]} side door`, .8),
    point(`${key}-yard`, x + side * 10, z, `${title[0]}院落`, `${title[1]} court`),
    point(`${key}-return`, x + side * 10, 0, '街口', 'High street'),
  ]
}

const homeRoutes = houses.map(houseRoute)
const routes: readonly (readonly SceneCheckpoint[])[] = [
  [west, crossing, east], [north, crossing, south],
  ...homeRoutes,
  [point('bell-road', 50, 0, '钟楼街口', 'Belfry lane'), bellFoot, bell,
    point('bell-north', 50, -27, '钟后巷', 'Bell alley'), point('bell-turn', 40, -27, '北市口', 'North market'), crossing],
  [crossing, point('well-road', 40, 15, '汲水巷', 'Water lane'), spring],
  [point('silk-road', 28, 0, '绸缎街口', 'Silk lane'), point('silk', 28, -7, '绸缎摊', 'Silk stall')],
  [point('fruit-road', 30, 0, '果子街口', 'Fruit lane'), point('fruit', 30, 7, '鲜果摊', 'Fruit stall')],
  [point('light-road', 74, 0, '彩灯街口', 'Light lane'), point('light', 74, 7, '彩灯摊', 'Lantern stall')],
]

function street(b: ArchitectureBuilder) {
  // Broad plates underfoot, interrupted by dressed stone gutters and four
  // different courtyard approaches. The ground never moves with a roof.
  for (const z of [-4, 0]) {
    for (let x = 0; x < 80; x += 10) b.place('plate-4x10', 'tan', x, 0, z)
  }
  for (const z0 of [-28, 4]) {
    for (let z = z0; z < z0 + 24; z += 4) {
      for (const x of [0, 6, 12, 18, 24, 30, 44, 50, 56, 62, 68, 74]) {
        const inner = z === -8 || z === 4
        const garden = z === -28 || z === 24 || x === 0 || x === 74
        const walk = houses.some(h => Math.sign(h.z) === Math.sign(z) && h.x >= x && h.x < x + 6)
        const color = inner || walk ? 'tan' : garden ? 'green' : 'gray'
        b.place('plate-4x6', color, x, 0, z)
      }
      b.place('plate-4x8', 'tan', 36, 0, z)
    }
  }
}

function lantern(b: ArchitectureBuilder, x: number, y: number, z: number, shade: BrickColor) {
  b.place('round-1x1-plate', 'red', x, y, z)
  b.place('brick-round-1x1', shade, x, y + P, z)
  b.place('round-1x1-plate', 'brown', x, y + P + H, z)
}

function bench(b: ArchitectureBuilder, x: number, z: number) {
  for (const dx of [0, 5]) b.place('brick-1x2', 'brown', x + dx, .8, z, 1)
  b.place('plate-2x6', 'brown', x, 2, z)
}

function medicineShop(b: ArchitectureBuilder, x: number, z: number) {
  for (const y of [.8, 2.4, 4]) {
    for (const dx of [-5, 0, 4]) b.place('brick-1x2', 'brown', x + dx, y, z - 8, 1)
    b.place('plate-2x10', 'brown', x - 5, y + H, z - 8)
    for (const dx of [-4, -3, -1, 1, 2, 3]) {
      b.place('brick-round-1x1', dx < 0 ? 'trans-orange' : 'trans-green', x + dx, y, z - 7)
    }
  }
  for (const dx of [-5, -2]) b.place('brick-1x2', 'brown', x + dx, .8, z + 2, 1)
  b.place('plate-2x4', 'brown', x - 5, 2, z + 2)
  b.place('brick-round-2x2-axle', 'gray', x - 5, 2.4, z + 2)
  b.place('tile-1x2', 'white', x - 3, 2.4, z + 3)
}

function printShop(b: ArchitectureBuilder, x: number, z: number) {
  bench(b, x - 3, z - 4)
  for (const dx of [-3, 2]) {
    for (const y of [2.4, 3.6]) b.place('brick-1x2', 'brown', x + dx, y, z - 4, 1)
  }
  b.place('plate-2x6', 'brown', x - 3, 4.8, z - 4)
  b.place('brick-round-2x2-axle', 'black', x - 1, 3.6, z - 4)
  b.place('plate-2x4', 'brown', x - 2, 3.2, z - 4)
  b.place('plate-2x4', 'white', x - 2, 2.4, z - 4)
  b.place('plate-2x4', 'black', x - 2, 2.8, z - 4)
  for (const y of [.8, 1.2, 1.6, 2, 2.4]) b.place('plate-2x4', y === 2 ? 'tan' : 'white', x + 3, y, z, 1)
}

function hostel(b: ArchitectureBuilder, x: number, z: number) {
  for (const dz of [-4, 2]) {
    for (const leg of [-5, -2]) b.place('brick-1x2', 'brown', x + leg, .8, z + dz, 1)
    b.place('plate-2x4', 'tan', x - 5, 2, z + dz)
    b.place('tile-1x2', 'white', x - 5, 2.4, z + dz, 1)
    b.place('plate-2x3', dz < 0 ? 'green' : 'brown', x - 4, 2.4, z + dz)
  }
  b.place('brick-2x2', 'brown', x + 2, .8, z + 2)
  lantern(b, x + 3, 2, z + 3, 'trans-yellow')
}

function lanternShop(b: ArchitectureBuilder, x: number, z: number) {
  bench(b, x - 3, z + 2)
  for (const dx of [-3, 2]) {
    for (const y of [2.4, 3.6]) b.place('brick-1x1', 'brown', x + dx, y, z + 3)
  }
  b.place('brick-1x6', 'brown', x - 3, 4.8, z + 3)
  for (const dx of [-2, -1, 0, 1]) lantern(b, x + dx, 2.8, z + 3, dx < 0 ? 'trans-yellow' : 'trans-orange')
  for (const dz of [-2, 1]) {
    b.place('brick-round-2x2-axle', 'tan', x + 3, .8, z + dz)
    b.place('plate-2x2', 'red', x + 3, 2, z + dz)
  }
}

// Slate courses overlap by one stud. Using broad runs of four under a
// continuous raised crest keeps these modest eaves distinct from the palace.
function tiledRoof(b: ArchitectureBuilder, x: number, z: number, y: number, color: BrickColor, cross: boolean) {
  const length = cross ? 12 : 16
  const depth = cross ? 16 : 12
  b.spanningDeck(x - 8, x + 8, z - 6, z + 6, y, 'brown')
  const ridge = y + .8 + (depth / 2 - 1) * H
  for (let row = 0; row < depth / 2 - 1; row++) {
    const high = y + .8 + row * H
    const half = depth / 2 - row
    for (let along = -length / 2; along < length / 2; along += 4) {
      const shade = row === 0 ? 'black' : color
      if (cross) {
        b.place('slope-2x4', shade, x - half, high, z + along, 3)
        b.place('slope-2x4', shade, x + half - 2, high, z + along, 1)
      } else {
        b.place('slope-2x4', shade, x + along, high, z - half)
        b.place('slope-2x4', shade, x + along, high, z + half - 2, 2)
      }
    }
    for (const end of [-length / 2 + 1, length / 2 - 2]) {
      if (half > 2) b.wallSegment({
        axis: cross ? 'x' : 'z', fixed: (cross ? z : x) + end, thickness: 1,
        from: (cross ? x : z) - half + 2, to: (cross ? x : z) + half - 2,
        courses: 1, y0: high, color: row % 2 === 0 ? 'brown' : 'tan',
      })
    }
  }
  for (const along of [-length / 2, 0]) {
    b.place(cross ? 'plate-2x6' : 'plate-2x8', 'black', x + (cross ? -1 : along), ridge, z + (cross ? along : -1), cross ? 1 : 0)
  }
  for (const d of [-1, 1]) {
    const offset = d * length / 2 - (d > 0 ? 2 : 0)
    b.place('slope-2x2', 'black', x + (cross ? -1 : offset), ridge + P, z + (cross ? offset : -1),
      cross ? (d < 0 ? 2 : 0) : (d < 0 ? 1 : 3))
  }
}

// A long low tiled dormitory. The flat shoulder holds a second timber-
// backed roof step instead of a tall shop gable.
function hostelRoof(b: ArchitectureBuilder, x: number, z: number, base: number) {
  b.spanningDeck(x - 8, x + 8, z - 6, z + 6, base, 'brown')
  const eaves = base + 2 * P
  for (const [dz, rot] of [[-6, 0], [4, 2]] as const) {
    for (const dx of [-8, -4, 0, 4]) {
      b.place('slope-2x4', dx === -8 || dx === 4 ? 'brown' : 'lego-72', x + dx, eaves, z + dz, rot)
    }
  }
  for (const [dx, rot] of [[-8, 3], [6, 1]] as const) {
    for (const dz of [-4, 0]) b.place('slope-2x4', 'brown', x + dx, eaves, z + dz, rot)
  }
  for (const dz of [-4, -2, 0, 2]) {
    b.place('brick-2x8', 'brown', x - 6, eaves, z + dz)
    b.place('brick-2x4', 'brown', x + 2, eaves, z + dz)
  }
  const shoulder = eaves + H
  for (const [dz, rot] of [[-4, 0], [2, 2]] as const) {
    for (const dx of [-4, 0]) b.place('slope-2x4', 'lego-72', x + dx, shoulder, z + dz, rot)
  }
  for (const [dx, rot] of [[-6, 3], [4, 1]] as const) {
    for (const dz of [-4, 0]) b.place('slope-2x4', 'lego-72', x + dx, shoulder, z + dz, rot)
  }
  for (const dz of [-2, 0]) b.place('brick-2x8', 'brown', x - 4, shoulder, z + dz)
  const top = shoulder + H
  for (const [dz, rot] of [[-2, 0], [0, 2]] as const) {
    for (const dx of [-4, 0]) b.place('slope-2x4', 'brown', x + dx, top, z + dz, rot)
  }
  b.place('plate-2x8', 'tan', x - 4, top + H, z - 1)
}

function buildHouse(b: ArchitectureBuilder, h: House) {
  const { x, z, plaster, timber, courses } = h
  const front = z < 0 ? z + 4 : z - 5
  const back = z < 0 ? z - 9 : z + 8
  b.plateFloor(x - 8, x + 8, z - 6, z + 6, P, 'tan')
  const top = .8 + H * courses
  const frame = (j: number) => j === 0 ? 'gray' : j === courses - 1 ? timber : plaster
  b.wallSegment({ axis: 'x', fixed: back, from: x - 7, to: x + 7, thickness: 1, courses, y0: .8,
    color: (_, j) => frame(j), openings: [-5, 1].map(dx => ({
      from: x + dx, to: x + dx + 4, yStart: 3.2, yEnd: top - H, glazeColor: 'trans-yellow',
    })) })
  for (const fixed of [x - 7, x + 6]) {
    const side = (x < 40) === (fixed > x)
    b.wallSegment({ axis: 'z', fixed, from: z - 4, to: z + 4, thickness: 1, courses, y0: .8,
      color: (_, j) => frame(j), openings: [side
        ? { from: z - 2, to: z + 2, yStart: .8, yEnd: 6.8 }
        : { from: z - 2, to: z + 2, yStart: 3.2, yEnd: top - H, glazeColor: 'trans-yellow' }] })
  }

  // Tall open doors, two carved side lights, a hanging lantern under each
  // eave. The eave and its lamps lift off as one when a hero walks inside.
  for (let j = 0; j < courses; j++) {
    const y = .8 + j * H
    for (const dx of [-7, -3, 2, 6]) b.place('brick-1x1', j ? timber : 'gray', x + dx, y, front)
    for (const dx of [-6, 3]) {
      b.place('brick-1x2', j === 2 || j === 3 ? 'trans-yellow' : frame(j), x + dx, y, front)
      b.place('brick-1x1', timber, x + dx + 2, y, front)
    }
    if (j >= 5) b.place('brick-1x4', timber, x - 2, y, front)
  }
  h.furnish(b, x, z)
  const cap = b.bricks.length
  for (const dx of [-6, 5]) lantern(b, x + dx, top - 2, front - Math.sign(z), 'trans-orange')
  if (h.key === 'hostel') hostelRoof(b, x, z, top)
  else tiledRoof(b, x, z, top, h.tile, h.key === 'paper')
  return cap
}

// The stalls share a four-post frame and clear walking lane. Cloth, rain
// cover and lantern rack read differently before visitors see the wares.
function stall(b: ArchitectureBuilder, x: number, z: number, goods: 'silk' | 'fruit' | 'lights') {
  const d = Math.sign(z)
  const dye = goods === 'silk' ? 'green' : goods === 'fruit' ? 'orange' : 'red'
  for (const dx of [-3, 2]) {
    for (const dz of [-2, 1]) {
      for (let j = 0; j < 5; j++) b.place('brick-1x1', j ? 'brown' : 'gray', x + dx, P + H * j, z + dz)
    }
  }
  const counter = z + (d > 0 ? 1 : -3)
  for (const dx of [-2, 1]) b.place('brick-1x2', 'brown', x + dx, P, counter, 1)
  b.place('plate-2x4', 'brown', x - 2, 1.6, counter)
  for (const dx of [-2, -1, 0, 1]) {
    if (goods === 'lights') lantern(b, x + dx, 2, counter, dx % 2 ? 'trans-yellow' : 'trans-orange')
    if (goods === 'silk') {
      for (const dz of [0, 1]) b.place('brick-round-1x1', dz ? 'tan' : dx < 0 ? 'red' : dye, x + dx, 2, counter + dz)
    }
    if (goods === 'fruit' && dx >= 0) {
      for (const dz of [0, 1]) b.place('round-1x1-plate', dx < 0 ? 'orange' : 'red', x + dx, 2, counter + dz)
      b.place('slope-cheese-1x1', 'green', x + dx, 2.4, counter + 1, 2)
    }
  }
  if (goods === 'fruit') {
    // Set the low fruit crate facing the lane; the front opening is still
    // two clear studs wide and the platform remains flat.
    b.place('brick-2x2', 'brown', x - 3, P, z - 1)
    b.place('plate-2x2', 'tan', x - 3, 1.6, z - 1)
    for (const [dx, dz, color] of [[-3, -1, 'orange'], [-2, -1, 'yellow'], [-3, 0, 'red']] as const) {
      b.place('round-1x1-plate', color, x + dx, 2, z + dz)
    }
  }
  const cap = b.bricks.length
  for (const dz of [-2, 1]) b.place('plate-1x4', 'brown', x - 4, 8.8, z + dz)
  for (const dz of [-2, 1]) b.place('plate-1x4', 'brown', x, 8.8, z + dz)
  for (const dx of [-4, -2, 0, 2]) {
    const stripe = goods === 'fruit' ? dye : dx % 4 ? dye : goods === 'silk' ? 'white' : 'tan'
    b.place('plate-2x6', stripe, x + dx, 9.2, z - 3, 1)
    if (goods !== 'lights') b.place('slope-2x2', stripe, x + dx, 9.6, z - 3)
    if (goods === 'silk') b.place('slope-2x2', stripe, x + dx, 9.6, z + 1, 2)
  }
  if (goods === 'silk') {
    b.place('brick-2x8', 'tan', x - 4, 9.6, z - 1)
    b.place('plate-2x8', dye, x - 4, 10.8, z - 1)
  } else if (goods === 'fruit') {
    // The higher rear cord pulls the orange rain cover to one side.
    b.place('brick-2x8', 'orange', x - 4, 9.6, z - 1)
    b.place('brick-2x8', 'tan', x - 4, 9.6, z + 1)
    b.place('plate-2x8', 'orange', x - 4, 10.8, z)
  } else {
    // Two pendants attach to the streetward edge, entirely outside the
    // centre aisle. They remain part of the canopy's removable unit.
    for (const dx of [-3, 2]) lantern(b, x + dx, 7.2, z - 3, 'trans-orange')
    b.place('plate-2x8', 'red', x - 4, 9.6, z - 3)
    b.place('plate-2x8', 'red', x - 4, 9.6, z + 1)
  }
  return cap
}

// Suspended bronze bell over a double flight of stone steps. The second
// storey is open on all four sides; from below one sees the lip of the bell.
function belfry(b: ArchitectureBuilder) {
  const x = 50, z = -16
  for (let j = 0; j < 4; j++) {
    b.plateFloor(44, 56, -21, -11, P + j * P, j < 3 ? 'gray' : 'tan')
  }
  for (const southSide of [true, false]) {
    b.stairs({ x0: 47, z0: southSide ? -11 : -25, width: 6, steps: 4, y0: P,
      climbDirection: southSide ? '-z' : '+z', color: 'gray', stepTrimColor: 'tan' })
  }
  for (const dx of [-5, 3]) {
    for (const dz of [-4, 2]) {
      b.pillar({ x: x + dx, z: z + dz, y0: 2, courses: 7, color: 'lego-70',
        round: true, baseColor: 'gray', capitalColor: 'red' })
    }
    b.wallSegment({ axis: 'z', from: -18, to: -14, fixed: x + dx, thickness: 2, courses: 1, y0: 2, color: 'gray' })
    b.place('plate-2x4', 'brown', x + dx, 3.2, -18, 1)
  }
  const cap = b.bricks.length
  b.spanningDeck(43, 57, -22, -10, 17.6, 'brown')
  for (const dx of [-6, -2, 2]) {
    b.place('slope-2x4', 'lego-72', x + dx, 18.4, -22)
    b.place('slope-2x4', 'lego-72', x + dx, 18.4, -12, 2)
  }
  for (const dx of [-7, 5]) {
    for (const dz of [-4, 0]) b.place('slope-2x4', 'lego-72', x + dx, 18.4, z + dz, dx < 0 ? 3 : 1)
  }
  b.plateFloor(45, 55, -20, -12, 18.4, 'tan')
  for (const dx of [-5, 3]) for (const dz of [-4, 2]) {
    b.pillar({ x: x + dx, z: z + dz, y0: 18.8, courses: 5, color: 'lego-70', round: true,
      baseColor: 'red', capitalColor: 'red' })
  }
  for (const dz of [-4, 3]) {
    for (const dx of [-3, 2]) b.place('brick-1x1', 'red', x + dx, 18.8, z + dz)
    b.place('brick-1x6', 'brown', x - 3, 20, z + dz)
    b.place('plate-1x4', 'tan', x - 2, 21.2, z + dz)
  }
  for (const dx of [-6, 5]) for (const dz of [-4, 3]) {
    lantern(b, x + dx, 15.6, z + dz, 'trans-orange')
  }
  // Axle, shoulder, body, then the projecting square sound bow.
  b.place('brick-round-2x2-axle', 'black', 49, 23.6, -17)
  for (const y of [21.2, 22.4]) b.place('brick-round-2x2-axle', 'yellow', 49, y, -17)
  b.place('plate-4x4', 'yellow', 48, 20.8, -18)
  b.place('brick-round-2x2-axle', 'brown', 49, 19.6, -17)
  b.spanningDeck(44, 56, -21, -11, 24.8, 'brown')
  for (let j = 0; j < 4; j++) {
    const y = 25.6 + j * H
    const extent = 6 - j
    for (const edge of [-5 + j, 3 - j]) {
      for (let dx = -extent; dx < extent; dx += 2) {
        b.place('slope-2x2', j ? 'lego-72' : 'black', x + dx, y, z + edge, edge < 0 ? 0 : 2)
      }
    }
    for (const dx of [-extent, extent - 2]) {
      for (let dz = j - 3; dz < 3 - j; dz += 2) b.place('slope-2x2', 'lego-72', x + dx, y, z + dz, dx < 0 ? 3 : 1)
    }
  }
  b.place('plate-2x6', 'black', 47, 30.4, -17)
  b.place('brick-round-2x2-axle', 'yellow', 49, 30.8, -17)
  b.place('cone-2x2', 'yellow', 49, 32, -17)
  for (const dx of [-3, 1]) b.place('slope-2x2', 'black', x + dx, 30.8, -17, dx < 0 ? 1 : 3)
  return cap
}

// Open sign, not a gate or an interaction trigger. Eight clear studs under
// the arch stay on the same level as the temple road outside the district.
function incenseArch(b: ArchitectureBuilder) {
  for (const z of [-6, 4]) {
    b.pillar({ x: 3, z, y0: P, courses: 8, color: 'red', baseColor: 'gray', capitalColor: 'brown' })
    b.place('plate-2x4', 'tan', 3, 13.6, z - 1, 1)
    for (const x of [2, 5]) b.place('brick-1x2', 'gray', x, P, z, 1)
  }
  for (const z of [-8, 0]) b.place('plate-2x8', 'brown', 3, 14, z, 1)
  for (const x of [2, 4]) {
    b.place('plate-2x8', 'brown', x, 14.4, -4, 1)
    for (const z of [-8, 4]) b.place('plate-2x4', 'brown', x, 14.4, z, 1)
    for (const z of [-8, -4, 0, 4]) b.place('slope-2x4', 'lego-72', x, 14.8, z, x === 2 ? 3 : 1)
  }
  for (const z of [-8, 0]) b.place('plate-2x8', 'black', 3, 16, z, 1)
  for (const z of [-8, 6]) b.place('slope-2x2', 'black', 3, 16.4, z, z < 0 ? 2 : 0)
  for (const z of [-3, 2]) lantern(b, 3, 12, z, 'trans-orange')
  b.place('brick-2x4', 'brown', 3, 12.8, -2, 1)
  b.place('plate-2x4', 'yellow', 3, 12.4, -2, 1)
}

function yards(b: ArchitectureBuilder) {
  // Bamboo drying frames with two different harvests.
  for (const z of [-24, -20]) {
    for (const dx of [0, 7]) {
      for (const y of [.4, 1.6]) b.place('brick-1x2', 'brown', 24 + dx, y, z, 1)
    }
    b.place('plate-2x8', 'tan', 24, 2.8, z)
    for (const dx of [0, 2, 4, 6]) {
      b.place('slope-2x2', z === -24 ? 'tan' : 'green', 24 + dx, 3.2, z)
    }
  }
  // A stone-lined well, crosspiece, rope and a bucket resting on the rim.
  for (const fixed of [17, 22]) b.wallSegment({ axis: 'x', fixed, from: 45, to: 51, thickness: 1, courses: 2, y0: P, color: 'gray' })
  for (const fixed of [45, 50]) b.wallSegment({ axis: 'z', fixed, from: 18, to: 22, thickness: 1, courses: 2, y0: P, color: 'gray' })
  b.place('plate-4x4', 'blue', 46, P, 18)
  for (const x of [45, 50]) for (const y of [2.8, 4, 5.2]) b.place('brick-1x1', 'brown', x, y, 19)
  b.place('brick-1x6', 'brown', 45, 6.4, 19)
  for (const y of [2.8, 4, 5.2]) b.place('brick-round-1x1', 'tan', 48, y, 19)
  b.place('brick-round-1x1', 'brown', 47, 2.8, 17)

  // Low fence and drinking trough, clear of the side door and hitching aisle.
  for (const x of [26, 34]) {
    for (const z of [15, 19, 23]) {
      for (const y of [.4, 1.6]) b.place('brick-1x1', 'brown', x, y, z)
      b.place('round-1x1-plate', 'tan', x, 2.8, z)
    }
    for (const z of [16, 20]) {
      b.place('brick-1x2', 'brown', x, .4, z, 1)
      b.place('brick-1x1', 'brown', x, .4, z + 2)
    }
  }
  b.place('plate-4x6', 'gray', 27, P, 20)
  for (const z of [20, 23]) b.place('brick-1x6', 'gray', 27, .8, z)
  for (const x of [27, 32]) b.place('brick-1x2', 'gray', x, .8, 21, 1)
  b.place('plate-2x4', 'blue', 28, .8, 21)

  for (const [x, z, tall] of [[3, 9, 4], [4, -9, 3], [63, -9, 4], [32, -16, 3], [73, 19, 5], [45, 7, 3],
    [20, -25, 5], [2, 20, 5], [75, -8, 3], [48, 25, 4]]) {
    for (let j = 0; j < tall; j++) b.place('brick-round-2x2-axle', 'brown', x, P + j * H, z)
    const y = P + tall * H
    b.place('plate-4x6', 'lego-28', x - 2, y, z - 1)
    b.place('plate-4x4', 'green', x - 1, y + P, z - 2)
    if (tall > 3) {
      b.place('plate-2x6', 'lego-28', x - 2, y + .8, z - 1)
      b.place('plate-2x2', 'green', x + 1, y + 1.2, z - 1)
      b.place('slope-2x2', 'green', x + 1, y + 1.6, z - 1, 1)
      b.place('slope-2x2', 'green', x - 1, y + 1.2, z - 1, 3)
    } else {
      b.place('slope-2x2', 'green', x - 1, y + .8, z - 1, 3)
      b.place('slope-2x2', 'green', x + 1, y + .8, z - 1, 1)
    }
    for (const dx of [-2, 3]) b.place('round-1x1-plate', 'orange', x + dx, y + P, z)
  }
}

export function buildPilgrimMarket(zh = true) {
  // One occupancy map for all groups, so a change to a roof cannot silently
  // intersect a tree owned by its neighbour. Only the cap gets cut away.
  const b = new ArchitectureBuilder(prefix)
  const structures: BrickStructure[] = []
  const steps: BuildStep[] = []
  function group(key: string, [cn, en]: [string, string], [detail, descriptionEn]: [string, string],
    build: () => number | void) {
    const start = b.bricks.length
    const cap = build()
    const id = `struct-${prefix}-${key}`
    const name = zh ? cn : en
    const description = zh ? detail : descriptionEn
    const brickIds = b.bricks.slice(start).map(p => p.id)
    structures.push({ id, name, description, brickIds,
      ...(typeof cap === 'number' ? { roofBrickIds: brickIds.slice(cap - start) } : {}) })
    steps.push({ id: `step-${id}`, title: zh ? `搭建${name}` : `Build ${name}`, description, brickIds })
  }
  group('street', ['晨钟集', 'Bell Market'], ['东西香道穿过南北巷。', 'The pilgrimage road meets the north lane.'], () => street(b))
  for (const h of houses) group(h.key, h.title, h.detail, () => buildHouse(b, h))
  group('bell', ['听钟台', 'Bell Dais'], ['石阶通往钟楼后的北巷。', 'The steps lead through the belfry into the north lane.'], () => belfry(b))
  group('silk', ['绸缎摊', 'Silk Stall'], ['青白篷下的彩缎。', 'Dyed silk beneath a green awning.'], () => stall(b, 28, -8, 'silk'))
  group('fruit', ['鲜果摊', 'Fruit Stall'], ['橘色斜雨篷罩着秋果。', 'Autumn fruit sits under a slanted orange rain cover.'], () => stall(b, 30, 8, 'fruit'))
  group('lights', ['彩灯摊', 'Lantern Stall'], ['平檐挂着成对试灯，暖光向街。', 'Twin sample lanterns hang from the low red eaves facing the street.'], () => stall(b, 74, 8, 'lights'))
  group('yards', ['汲水院与晒场', 'Well and Drying Yard'], ['晒架、石井与客舍饮马槽。', 'Herb racks, stone well and hostel trough.'], () => yards(b))
  group('arch', ['迎香坊', 'Incense Arch'], ['沿双灯下的石道入市。', 'Pass beneath the twin lamps to enter the market.'], () => incenseArch(b))
  const anchors = [...PILGRIM_MARKET_SEAMS, crossing, bell, spring, ...homeRoutes.flatMap(r => r.slice(1, 5)), ...routes.slice(-3).map(r => r[1]), bellFoot]
  districtAnnex(b, structures, steps, 'struct-' + prefix + '-arch', () => {
    for (const z of [-6, 4]) for (let i = 0; i < 3; i++) b.place('brick-2x2', 'red', 3, 10 + H*i, z)
    return b.bricks.length
  })
  for (const [key, x, z] of [['silk', 28, -8], ['fruit', 30, 8], ['lights', 74, 8]] as const) {
    districtAnnex(b, structures, steps, 'struct-' + prefix + '-' + key, () => {
      for (const dx of [-3, 2]) for (const dz of [-2, 1]) {
        for (let i = 0; i < 2; i++) b.place('brick-1x1', 'brown', x + dx, 6.4 + H*i, z + dz)
      }
      return b.bricks.length
    })
  }
  districtAnnex(b, structures, steps, 'struct-' + prefix + '-bell', () => {
    // Tall open ground storey: preserve the actual bell, axle and revealable roof.
    for (const x of [45, 53]) for (const z of [-20, -14]) {
      for (let i = 0; i < 6; i++) b.place('brick-round-2x2-axle', i === 5 ? 'red' : 'lego-70', x, 10.4 + H*i, z)
    }
    return b.bricks.length
  })
  for (const h of houses) districtAnnex(b, structures, steps, 'struct-' + prefix + '-' + h.key, () => {
    // Give shops a usable room behind the counter, under a lower delivery eave.
    const rear = h.z < 0 ? h.z - 10 : h.z + 6
    b.plateFloor(h.x - 8, h.x + 8, rear, rear + 4, P, 'tan')
    const cap = b.bricks.length
    const y = .8 + h.courses * H
    b.place('plate-2x4', 'brown', h.x, y - P, h.z + (h.z < 0 ? -8 : 4), 1)
    b.spanningDeck(h.x - 8, h.x + 8, rear, rear + 4, y, 'brown')
    for (let x = h.x - 8; x < h.x + 8; x += 4) {
      b.place('slope-2x4', h.tile, x, y + .8, rear + (h.z < 0 ? 0 : 2), h.z < 0 ? 0 : 2)
    }
    return cap
  })
  return { bricks: groupedDistrictParts(b, structures), structures, steps, routes, anchors }
}
