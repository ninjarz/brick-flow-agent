import { ArchitectureBuilder, ARCH_BRICK_H as H, ARCH_PLATE_H as P } from '../lib/brickArchitecture'
import type { BrickColor, BrickStructure, BuildStep } from '../types/bricks'

/** Local x [-82,0), z [-38,38). At the end of the caravan road, the lane
 * runs over a rain garden, through the stone register, and out to the sky. */
const prefix = 'xy-atlas-terminus'
const at = (id: string, x: number, z: number, nameZh: string, nameEn: string, y = P) =>
  ({ id: prefix + '-' + id, x, z, y, nameZh, nameEn })
const east = at('east', 0, 0, '云驿归道', 'Road from White Cloud Post')
const entrance = at('entrance', -12, 0, '归坪路口', 'Courtyard entrance')
const rain = at('rain', -32, 0, '听雨桥', 'Rain bridge', 1.2)
const cross = at('cross', -46, 0, '庭前岔路', 'Court fork')
const stele = at('stele', -59, 0, '题名坪', 'Stele court', 2.4)
const overlook = at('overlook', -73, 0, '望霞台', 'Horizon terrace', 3.6)
const hall = at('hall', -55, -21, '歇风阁', 'Shade hall', 1.2)
const garden = at('garden', -55, 23, '润石圃', 'Rain garden', .8)
const hallBend = at('hall-bend', -46, -21, '北折廊', 'Hall approach', 1.2)
const gardenBend = at('garden-bend', -46, 23, '南折廊', 'Garden approach', .8)
const northWater = at('north-water', -21, -20, '北雨池', 'North pool')
const southWater = at('south-water', -21, 23, '南雨池', 'South pool')
const routes = [
  [east, entrance, rain, cross, stele, overlook],
  [cross, hallBend, hall, at('hall-west', -69, -21, '阁西石道', 'West hall walk', 1.2),
    at('north-overlook', -69, 0, '北望霞阶', 'North overlook stair', 3.2), overlook],
  [cross, gardenBend, garden, at('garden-west', -69, 23, '圃西石道', 'West garden walk', .8),
    at('south-overlook', -69, 0, '南望霞阶', 'South overlook stair', 3.2), overlook],
  [entrance, at('north-water-fork', -12, -20, '北渠口', 'North pool fork'), northWater],
  [entrance, at('south-water-fork', -12, 23, '南渠口', 'South pool fork'), southWater],
]

function paving(b: ArchitectureBuilder) {
  b.plateFloor(-24, 0, -4, 4, 0, 'tan')
  b.plateFloor(-51, -40, -4, 4, 0, 'tan')
  b.plateFloor(-15, -9, -23, -4, 0, 'gray')
  b.plateFloor(-24, -15, -23, -17, 0, 'gray')
  b.plateFloor(-15, -9, 4, 26, 0, 'gray')
  b.plateFloor(-24, -15, 20, 26, 0, 'gray')
  b.plateFloor(-49, -43, -24, -4, 0, 'gray')
  b.plateFloor(-50, -49, -24, -18, 0, 'gray')
  b.plateFloor(-49, -43, 4, 26, 0, 'gray')
  b.plateFloor(-50, -49, 20, 26, 0, 'gray')
}

function pool(b: ArchitectureBuilder) {
  for (const z of [-27, 4]) for (let dz = z; dz < (z < 0 ? -4 : 29); dz += 3) {
    const inset = Math.max(0, 3 - Math.min(dz - z, Math.max(0, (z < 0 ? -7 : 26) - dz)))
    b.plateFloor(-40 + inset, -24 - inset, dz, Math.min(dz + 3, z < 0 ? -4 : 29), 0, 'blue')
    for (const x of [-40 + inset, -27 - inset]) {
      b.place('plate-2x2', 'gray', x, P, dz)
    }
  }
  for (const [x, z] of [[-33, -19], [-31, -14], [-35, -12], [-34, 8], [-32, 13], [-30, 20]]) {
    b.place('plate-2x3', 'cyan', x, P, z, 0, { onConflict: 'skip' })
  }
  for (const [x, z] of [[-36, -17], [-31, -16], [-31, -9], [-37, 8], [-32, 17], [-34, 24]]) {
    b.place('plate-2x2', 'green', x, P, z)
    b.place('round-1x1-plate', z < 0 ? 'pink' : 'white', x, .8, z)
    b.place('round-1x1-plate', 'yellow', x, 1.2, z)
  }
  // Collector bowls, one for each bank. No wall across the path.
  for (const z of [-17, 18]) {
    b.place('brick-2x4', 'gray', -42, 0, z, 1)
    b.place('plate-2x4', 'gray', -42, 1.2, z, 1)
    b.place('plate-4x4', 'gray', -42, 1.6, z)
    for (const x of [-42, -39]) b.place('brick-1x4', 'tan', x, 2, z, 1)
    b.place('plate-2x3', 'blue', -41, 2, z, 1)
  }
}

function rainBridge(b: ArchitectureBuilder) {
  for (const x of [-42, -24]) b.stairs({
    x0: x, z0: -4, width: 8, steps: 2, climbDirection: x < -30 ? '+x' : '-x', y0: P, color: 'gray',
  })
  b.plateFloor(-40, -24, -4, 4, 0, 'blue')
  for (const x of [-40, -34, -28]) {
    for (const z of [-4, 0]) b.place('plate-4x4', 'gray', x, P, z)
  }
  b.plateFloor(-40, -24, -4, 4, .8, (x) => x < -32 ? 'gray' : 'tan')
  for (const z of [-4, 3]) {
    for (const x of [-40, -35, -31, -26]) {
      b.place('brick-1x2', 'brown', x, 1.2, z)
      b.place('brick-1x2', 'brown', x, 2.4, z)
    }
    for (const x of [-40, -36, -32, -28]) b.place('plate-1x4', 'brown', x, 3.6, z)
    for (const x of [-39, -26]) b.place('brick-round-1x1', 'trans-orange', x, 4, z)
  }
}

// Brick-height core fills only the bearing walls beneath the cross-bonded
// stone deck. Tread rises are one plate, not steep traversable obstacles.
function terraceDeck(b: ArchitectureBuilder, x0: number, x1: number, z0: number, z1: number, courses: number, color: BrickColor) {
  b.spanningDeck(x0, x1, z0, z1, 0, 'gray')
  for (const z of [z0, z1 - 2]) b.wallSegment({ axis: 'x', fixed: z, from: x0, to: x1, y0: .8, courses,
    color: (_, layer) => layer % 2 ? 'tan' : 'gray' })
  for (let x = x0; x < x1; x += 6) b.wallSegment({ axis: 'z', fixed: x, from: z0 + 2, to: z1 - 2,
    y0: .8, courses, color: 'gray' })
  for (let x = x0 + 3; x + 3 < x1; x += 6) b.wallSegment({
    axis: 'z', fixed: x, from: z0 + 2, to: z1 - 2, y0: .8, courses, color: 'gray',
  })
  if ((x1 - x0) % 6 === 5 && x1 - x0 > 7) b.wallSegment({ axis: 'z', fixed: x1 - 2, from: z0 + 2, to: z1 - 2, y0: .8, courses, color: 'gray' })
  if (x1 === -56) b.wallSegment({ axis: 'z', fixed: -58, from: z0 + 2, to: z1 - 2, y0: .8, courses, thickness: 1, color: 'gray' })
  b.plateFloor(x0, x1, z0, z1, .8 + courses * H, color)
}

function steleCourt(b: ArchitectureBuilder) {
  terraceDeck(b, -68, -56, -9, 9, 1, 'tan')
  for (const z of [-9, 4]) {
    for (const x of [-67, -62]) b.place('brick-2x4', 'gray', x, 2.4, z)
    for (const x of [-66, -61]) {
      for (let j = 0; j < 4; j++) b.place('brick-2x2', j === 0 ? 'lego-72' : 'gray', x, 3.6 + j * H, z + 1)
      b.place('slope-2x2', 'lego-72', x, 8.4, z + 1, 2)
      b.place('tile-1x2', 'tan', x, 3.6, z)
    }
  }
  b.plateFloor(-56, -51, -4, 4, 0, 'gray')
  b.stairs({ x0: -56, z0: -4, width: 8, steps: 5, climbDirection: '-x', y0: P, color: 'gray' })
  // The western wraps meet a stair landing without clipping the stele.
  b.plateFloor(-71, -65, -12, -9, 0, 'gray')
  b.plateFloor(-71, -65, 9, 13, 0, 'gray')
  b.spanningDeck(-71, -65, -12, -9, P, 'gray')
  b.plateFloor(-71, -65, 9, 13, P, 'gray')
  b.stairs({ x0: -71, z0: -12, width: 6, steps: 3, climbDirection: '+z', y0: 1.2, color: 'gray' })
  b.stairs({ x0: -71, z0: 9, width: 6, steps: 4, climbDirection: '-z', y0: .8, color: 'gray' })
  b.plateFloor(-71, -68, -9, -4, 0, 'gray')
  b.plateFloor(-71, -68, 4, 9, 0, 'gray')
  for (const [z0, z1] of [[-9, -4], [4, 9]]) for (let layer = 1; layer < 6; layer++) {
    b.plateFloor(-71, -68, z0, z1, P * layer, 'gray')
  }
}

function horizon(b: ArchitectureBuilder) {
  terraceDeck(b, -82, -71, -9, 9, 2, 'gray')
  b.plateFloor(-71, -68, -4, 4, 0, 'gray')
  b.plateFloor(-71, -68, -4, 4, P, 'gray')
  for (const x of [-71, -70, -69]) {
    b.wallSegment({ axis: 'z', fixed: x, from: -4, to: 4, y0: .8, courses: 1, thickness: 1, color: 'gray' })
  }
  b.plateFloor(-71, -68, -4, 4, 2, 'gray')
  b.stairs({ x0: -71, z0: -4, width: 8, steps: 3, climbDirection: '-x', y0: 2.4, color: 'gray' })
  // Flanking silhouettes only, leaving the central view of the horizon open.
  for (const z of [-7, 5]) {
    for (const x of [-81, -77]) b.pillar({ x, z, y0: 3.6, courses: 4, color: 'brown',
      baseColor: 'lego-72', capitalColor: 'tan' })
    b.place('brick-2x8', 'brown', -82, 8.4, z)
    b.place('plate-2x8', 'gray', -82, 9.6, z)
    for (const x of [-82, -76]) b.place('slope-2x2', 'lego-72', x, 10, z, x < -80 ? 1 : 3)
    b.place('brick-round-1x1', 'trans-orange', -79, 7.2, z)
    b.place('round-1x1-plate', 'brown', -79, 6.8, z)
  }
}

function shadeHall(b: ArchitectureBuilder) {
  b.plateFloor(-69, -50, -29, -13, 0, 'gray')
  b.spanningDeck(-69, -50, -29, -13, P, 'tan')
  b.plateFloor(-49, -43, -24, -18, P, 'gray')
  b.plateFloor(-50, -43, -24, -18, .8, 'tan')
  for (const z of [-18, -17]) b.plateFloor(-49, -43, z, z + 1, P, 'gray')
  b.plateFloor(-71, -69, -24, -13, 0, 'gray')
  b.spanningDeck(-71, -69, -24, -13, P, 'gray')
  b.plateFloor(-71, -65, -13, -12, 0, 'gray')
  b.spanningDeck(-71, -65, -13, -12, P, 'gray')
  // Quarter-turn layout: open nave from the east, side doors on the west,
  // tall mullions and benches on the north. Nothing across the axial view.
  for (const z of [-28, -16]) for (const x of [-68, -59, -52]) b.pillar({
    x, z, y0: 1.2, courses: 7, color: 'lego-70', round: true, baseColor: 'gray', capitalColor: 'brown',
  })
  for (const x of [-66, -57]) {
    b.wallSegment({ axis: 'x', fixed: -28, from: x, to: x + 5, y0: 1.2, courses: 7,
      thickness: 1, color: (_, j) => j === 0 || j >= 5 ? 'brown' : 'tan',
      openings: [{ from: x + 1, to: x + 4, yStart: 3.6, yEnd: 7.2, glazeColor: 'trans-yellow' }] })
    for (const xx of [x, x + 3]) b.place('brick-1x2', 'brown', xx, 1.2, -26)
    b.place('plate-2x6', 'brown', x, 2.4, -26)
    b.place('plate-2x4', 'tan', x + 1, 2.8, -26)
  }
  for (const x of [-65, -55]) {
    b.place('brick-2x2', 'gray', x, 1.2, -18)
    b.place('brick-2x2', 'brown', x, 2.4, -18)
    b.place('plate-2x4', 'brown', x - 1, 3.6, -18)
    for (const dx of [0, 2]) b.place('brick-round-1x1', 'tan', x - 1 + dx, 4, -18)
  }
  const cap = b.bricks.length
  b.spanningDeck(-70, -50, -30, -12, 9.6, 'brown')
  for (let row = 0; row < 4; row++) {
    const y = 10.4 + H * row
    for (let x = -70; x < -50; x += 2) {
      b.place('slope-2x2', row === 0 ? 'black' : 'lego-72', x, y, -30 + row)
      b.place('slope-2x2', row === 0 ? 'black' : 'lego-72', x, y, -14 - row, 2)
    }
    for (const x of [-70, -51]) b.wallSegment({ axis: 'z', fixed: x, from: -28 + row, to: -14 - row, y0: y,
      courses: 1, thickness: 1, color: row % 2 ? 'tan' : 'brown' })
  }
  // A narrow screened lantern drum breaks the body of the long slate roof.
  b.spanningDeck(-70, -50, -26, -16, 15.2, 'black')
  for (const z of [-24, -19]) b.wallSegment({ axis: 'x', fixed: z, from: -67, to: -52, y0: 16, courses: 2,
    thickness: 1, color: 'brown', openings: [-65, -60, -55].map(x => ({
      from: x, to: x + 2, yStart: 16, yEnd: 17.2, glazeColor: 'trans-yellow',
    })) })
  b.spanningDeck(-68, -52, -25, -17, 18.4, 'brown')
  b.spanningDeck(-68, -52, -25, -17, 19.2, 'black')
  for (const z of [-25, -19]) {
    for (let x = -68; x < -52; x += 2) b.place('slope-2x2', 'lego-72', x, 20, z, z < -20 ? 0 : 2)
  }
  for (const z of [-23, -21]) for (let x = -68; x < -52; x += 4) {
    b.place('brick-2x4', 'brown', x, 20, z)
  }
  b.plateFloor(-68, -52, -23, -19, 21.2, 'black')
  for (const z of [-23, -21]) for (let x = -68; x < -52; x += 2) {
    b.place('slope-2x2', 'lego-72', x, 21.6, z, z < -22 ? 0 : 2)
  }
  for (const x of [-66, -54]) {
    for (const z of [-27, -15]) {
      b.place('brick-round-1x1', 'trans-orange', x, 8.4, z)
      b.place('round-1x1-plate', 'brown', x, 8, z)
    }
  }
  return cap
}

function stoneGarden(b: ArchitectureBuilder) {
  b.plateFloor(-70, -50, 17, 32, 0, 'gray')
  b.plateFloor(-70, -43, 20, 26, P, 'tan')
  b.plateFloor(-71, -65, 13, 17, 0, 'gray')
  b.plateFloor(-71, -65, 13, 20, P, 'gray')
  b.plateFloor(-49, -43, 19, 20, P, 'tan')

  // An alternating border runs down the rain-fed beds. The inner edge of
  // both beds is parallel to the visitor's path, never over it.
  for (const z of [17, 27]) for (const x of [-64, -58, -52]) {
    b.place('plate-2x4', 'gray', x, P, z)
    b.place('plate-2x4', 'green', x, .8, z)
    for (const dx of [0, 3]) {
      b.place('brick-1x2', 'gray', x + dx, 1.2, z, 1)
      b.place('slope-1x2', 'tan', x + dx, 2.4, z)
    }
    b.place('brick-round-1x1', 'green', x + 2, 1.2, z)
    b.place('round-1x1-plate', z === 17 ? 'red' : 'yellow', x + 2, 2.4, z)
  }
  for (const [x, z, height] of [[-64, 29, 4], [-57, 29, 5], [-51, 29, 3]]) {
    b.place('brick-2x2', 'gray', x, P, z)
    for (let j = 0; j < height; j++) b.place('brick-round-2x2-axle', 'brown', x, 1.6 + j * H, z)
    const y = 1.6 + height * H
    b.place('plate-4x4', 'green', x - 1, y, z - 1)
    b.place('slope-2x4', 'green', x - 1, y + P, z - 1)
    b.place('slope-2x4', 'green', x - 1, y + P, z + 1, 2)
    b.place('plate-2x2', 'green', x, y + 1.6, z)
    b.place('cone-2x2', 'green', x, y + 2, z)
  }
}

function rim(b: ArchitectureBuilder) {
  // Freestanding irregular rocks and leaning pines leave daylight behind
  // the west end. A few low walls bring the rock layers into the courtyard.
  const rocks = [
    [-82, -24, 11], [-80, -29, 9], [-76, -25, 7], [-80, -19, 6], [-79, -14, 4],
    [-78, 12, 5], [-80, 16, 8], [-82, 22, 10], [-78, 27, 6], [-75, 31, 7],
    [-68, 33, 6], [-62, 32, 4], [-54, 32, 5], [-48, 31, 3], [-43, 27, 5], [-44, -30, 5],
    [-23, -29, 4], [-17, -30, 8], [-19, 28, 4], [-13, 29, 5], [-8, -24, 3], [-7, 20, 3],
  ]
  for (const [x, z, layers] of rocks) {
    for (let j = 0; j < layers; j++) {
      const setback = j >= layers - 2 ? 0 : 1
      const tone = j === 0 ? 'brown' : j === 2 || j === 6 ? 'tan' : 'gray'
      b.place('brick-2x4', tone, x, j * H, z + setback)
      if (j < layers - 2) b.place('brick-2x4', tone, x, j * H, z + setback + 2)
    }
    const y = layers * H
    b.place('plate-2x4', 'green', x, y, z)
    if (layers < 6 || layers === 9) continue
    const tx = x + (x === -82 ? 1 : layers % 2)
    for (const level of [0, 1, 2]) b.place('brick-round-2x2-axle', 'brown', tx, y + P + level * H, z)
    const shadeY = y + 4
    b.place('plate-4x6', 'green', x - (x === -82 ? 0 : 1), shadeY, z - 1)
    b.place('slope-2x4', 'green', x, shadeY + P, z - 1)
    b.place('slope-2x4', 'green', x, shadeY + P, z + 1, 2)
    b.place('plate-2x4', 'green', x, shadeY + 1.6, z)
    b.place('cone-2x2', 'green', tx, shadeY + 2, z)
  }
  function stool(x: number, z: number, side: number) {
    b.place('plate-2x4', 'gray', x, 0, z)
    for (const dx of [0, 3]) b.place('brick-1x2', 'brown', x + dx, P, z, 1)
    b.place('plate-2x4', side < 0 ? 'tan' : 'brown', x, 1.6, z)
  }
  for (const [x, z] of [[-20, -15], [-19, 17], [-12, -31], [-45, -32], [-41, 32]]) stool(x, z, Math.sign(z))
}

export function buildTerminus(zh = true) {
  const b = new ArchitectureBuilder(prefix)
  const structures: BrickStructure[] = []
  const steps: BuildStep[] = []
  const add = (key: string, cn: string, en: string, detail: string, translated: string, build: () => number | void) => {
    const start = b.bricks.length
    const roof = build()
    const id = 'struct-' + prefix + '-' + key
    const name = zh ? cn : en
    const description = zh ? detail : translated
    const brickIds = b.bricks.slice(start).map(part => part.id)
    structures.push({ id, name, description, brickIds,
      ...(typeof roof === 'number' ? { roofBrickIds: brickIds.slice(roof - start) } : {}) })
    steps.push({ id: 'step-' + id, title: (zh ? '搭建' : 'Build ') + name, description, brickIds })
  }
  add('paving', '归程坪', 'Westward Courtyard', '过云驿后，循石板路入坪。', 'Follow the stone road in from White Cloud Post.', () => paving(b))
  add('pool', '潴雨池', 'Rain garden', '青荷与砾石围着两池新雨。', 'Lotuses and gravel catch the fresh rain.', () => pool(b))
  add('rain', '听雨桥', 'Rain bridge', '两池之间有一条平缓的桥路。', 'A low bridge links the two pools.', () => rainBridge(b))
  add('stele', '题名坪', 'Stele court', '风雨刻痕比留下的字还深。', 'The marks of wind and rain are deeper than the names.', () => steleCourt(b))
  add('overlook', '望霞台', 'Horizon terrace', '两盏灯之间只余远山和天空。', 'Only the far hills and sky remain between the lamps.', () => horizon(b))
  add('hall', '歇风阁', 'Shade hall', '沿靠北的回廊歇脚，穿阁后可登望霞台。', 'Rest on the north benches or continue to the horizon terrace.', () => shadeHall(b))
  add('garden', '润石圃', 'Rain-fed garden', '矮石墙和花圃隔开了穿庭小路。', 'Low walls shelter the rain beds along the courtyard path.', () => stoneGarden(b))
  add('rim', '苍松岗', 'Pine rim', '松岩留出一线望向西方。', 'Pine-covered rocks open to a westward view.', () => rim(b))
  const anchors = [east, entrance, rain, cross, stele, overlook, hall, garden, hallBend, gardenBend, northWater, southWater]
  return { bricks: b.bricks, structures, steps, anchors, routes }
}
