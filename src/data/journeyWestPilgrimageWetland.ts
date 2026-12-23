import { ArchitectureBuilder, ARCH_BRICK_H as H, ARCH_PLATE_H as P } from '../lib/brickArchitecture'
import type { BrickColor, BrickStructure, BuildStep } from '../types/bricks'
import type { LongRoadDistrict } from './journeyWestLongRoad'

/** Reedmere, south of Watergate. All heights below are landings, not part
 * origins. Trestles span open water at 2; the rice walk climbs to 3.6 and
 * the eastern slip drops to 1.2. Both detours rejoin the raised circuit.
 *
 *                 Watergate
 *   willow  ┌─────────┴──────┬────── ferry
 *           │                │         │
 *   rice ─ flood gauge ──────┤         │
 *     │     │                ├────── refuge
 *     └─────┤                │
 *           └─────────┬──────┘      lilies
 *                 south bank
 */
const prefix = 'xy-atlas-wetland'
const at = (key: string, x: number, z: number, nameZh: string, nameEn: string, y = 2) =>
  ({ id: prefix + '-' + key, nameZh, nameEn, x, y, z })
const north = at('north', 0, 0, '济水埠南口', 'Watergate lane', P)
const fork = at('north-fork', 0, 14, '分水栈', 'Trestle junction')
const nw = at('willow', -12, 14, '柳岸', 'Willow bend')
const ne = at('slip', 12, 14, '问渡口', 'Ferry turn')
const sw = at('rice-bend', -12, 48, '稻香弯', 'Rice bend')
const se = at('lotus', 12, 48, '听荷弯', 'Lotus bend')
const southFork = at('south-fork', 0, 48, '归雁栈', 'Wild goose junction')
const south = at('south', 0, 62, '南堤', 'South bank', P)
const marker = at('marker', -12, 30, '候水亭', 'Flood watch')
const tide = at('tide', 12, 30, '回潮口', 'Tide turn')
const refugeTurn = at('refuge-turn', 12, 36, '草堂引桥', 'Shelter approach')
const hut = at('hut', 26, 36, '苇叶草堂', 'Reed shelter')
const landing = at('landing', 26, 14, '短渡', 'Low landing', 1.2)
const skiff = at('skiff', 31, 14, '乌篷渡船', 'Canopied ferry', 1.2)
const terrace = at('terrace', -26, 30, '上田埂', 'Upper paddy', 3.6)
const field = at('field', -26, 42, '下田埂', 'Lower paddy', 3.6)
const thresh = at('thresh', -12, 42, '打谷口', 'Threshing turn')
const routes = [
  [north, at('causeway', 0, 4, '北堤', 'North bank', P), fork],
  [fork, ne, tide, refugeTurn, se, southFork],
  [fork, nw, marker, thresh, sw, southFork],
  [marker, at('span', 0, 30, '水心栈', 'Midstream'), tide],
  [ne, landing, skiff],
  [landing, at('mooring', 26, 24, '系船桩', 'Mooring', 1.2), hut, refugeTurn],
  [marker, terrace, field, thresh],
  [southFork, at('steps', 0, 58, '南堤石阶', 'South steps', P), south],
]
const anchors = [...new Set(routes.flat())]

function marsh(b: ArchitectureBuilder) {
  for (let z = 8; z < 56; z += 6) {
    for (let x = -32; x < 32; x += 8) b.place('plate-6x8', 'blue', x, 0, z)
  }
  for (const x of [-32, -24, -16, -8, 0, 8, 16, 24]) {
    const sand = x === -8 || x === 0
    for (const z of [0, 56]) b.place('plate-6x8', sand ? 'tan' : 'green', x, 0, z)
    b.place('plate-2x8', sand ? 'gray' : 'lego-28', x, 0, 6)
  }
  // Both shores break into staggered tongues of reed and silt.
  for (const x of [-38, 32]) for (const z of [4, 12, 20, 28, 36, 44, 52]) {
    if (x < 0 && z >= 20 && z <= 44) continue
    b.place('plate-6x8', z === 12 || z === 20 || z === 44 ? 'blue' : 'tan', x, 0, z, 1)
  }
  for (const z of [20, 28, 36, 44]) b.place('plate-6x8', 'green', -38, 0, z, 1)
  for (const [x, z] of [[-32, 8], [-28, 12], [-24, 8], [-22, 16], [16, 52], [20, 48], [26, 52], [28, 44], [-28, 48], [-24, 52]]) {
    b.place('plate-4x6', 'lego-28', x, P, z)
  }
}

function paths(b: ArchitectureBuilder) {
  // A transverse plank spans both stringers. No solid wall of filler under
  // the walking surface, and every plank locks to actual support studs.
  for (const z of [10, 44, 26]) {
    const half = z === 26 ? 8 : 16
    for (let x = -half; x < half; x += 8) {
      for (const dz of [1, 5]) b.place('brick-2x8', 'brown', x, P, z + dz)
      for (const dx of [0, 2, 4, 6]) b.place('plate-2x8', dx === 0 ? 'brown' : 'tan', x + dx, 1.6, z, 1)
    }
  }
  for (const x of [-16, 8]) {
    for (const dx of [1, 5]) {
      for (const z of [18, 26, 34]) b.place('brick-2x8', 'brown', x + dx, P, z, 1)
      b.place('brick-2x2', 'brown', x + dx, P, 42)
    }
    for (let z = 18; z < 44; z += 2) b.place('plate-2x8', z % 8 === 2 ? 'brown' : 'tan', x, 1.6, z)
  }
  for (const z of [6, 52]) b.stairs({ x0: -4, z0: z, width: 8, steps: 4,
    climbDirection: z === 6 ? '+z' : '-z', y0: P, color: 'gray', stepTrimColor: 'tan' })
  for (const z of [10, 17, 44, 51]) for (const x of [-16, -8, 6, 14]) {
    b.place('brick-1x2', 'brown', x, 2, z)
    b.place('plate-1x2', 'tan', x, 3.2, z)
  }
  // A diagonal order must not drop a follower into a pool and strand it
  // below the deck. These low rails continue right around both pools.
  for (const z of [17, 26, 33, 44]) {
    for (const x of [-6, 0]) b.place('brick-1x6', 'brown', x, 2, z)
    if (z === 26 || z === 33) for (const x of [-8, 6]) b.place('brick-1x2', 'brown', x, 2, z)
  }
  for (const x of [-9, 8]) {
    for (const z of [18, 22, 34, 38]) b.place('brick-1x4', 'brown', x, 2, z, 1)
    b.place('brick-1x2', 'brown', x, 2, 42, 1)
    for (const z of [18, 25, 34, 43]) b.place('round-1x1-plate', 'tan', x, 3.2, z)
  }
}

function gauge(b: ArchitectureBuilder) {
  // The staff stands in the water, not on the bridge. Its lower three
  // courses are marked in white, with the flood line picked out in red.
  for (let i = 0; i < 6; i++) {
    const y = P + i * 1.6
    b.place('brick-2x2', i >= 3 ? 'red' : 'white', -20, y, 23)
    b.place('plate-2x2', 'black', -20, y + H, 23)
  }
  b.place('cone-2x2', 'yellow', -20, 10, 23)
  for (const x of [-16, -10]) for (const z of [26, 32]) {
    b.pillar({ x, z, y0: 2, courses: 13, baseColor: 'gray', color: 'red', capitalColor: 'brown' })
  }
  const cap = b.bricks.length
  // Square hip-and-lantern: four low eaves, open air under the upper cap.
  b.spanningDeck(-18, -6, 24, 36, 17.6, 'brown')
  for (const [i, color] of (['black', 'lego-72'] as const).entries()) {
    const y = 18.4 + i * H
    for (const x of [-18, -14, -10]) {
      b.place('slope-2x4', color, x, y, 24 + i)
      b.place('slope-2x4', color, x, y, 34 - i, 2)
    }
    const start = 26 + i
    for (const side of [-18 + i, -8 - i]) {
      const rot = side < -12 ? 3 : 1
      b.place('slope-2x4', color, side, y, start, rot)
      b.place(i ? 'slope-2x2' : 'slope-2x4', color, side, y, start + 4, rot)
    }
  }
  b.spanningDeck(-16, -8, 26, 34, 20.8, 'red')
  for (const x of [-15, -10]) for (const z of [27, 32]) b.place('brick-1x1', 'brown', x, 21.6, z)
  b.spanningDeck(-16, -8, 26, 34, 22.8, 'brown')
  for (let i = 0; i < 3; i++) {
    const row = 23.6 + H * i
    for (const x of [-16, -12]) {
      b.place('slope-2x4', 'lego-72', x, row, 26 + i)
      b.place('slope-2x4', 'lego-72', x, row, 32 - i, 2)
    }
    if (i < 2) for (const x of [-16, -10]) {
      b.place(i ? 'slope-2x2' : 'slope-2x4', 'lego-72', x, row, 28 + i, x === -16 ? 3 : 1)
    }
  }
  b.place('plate-2x8', 'black', -16, 27.2, 29)
  b.place('brick-round-2x2-axle', 'red', -13, 27.6, 29)
  b.place('cone-2x2', 'yellow', -13, 28.8, 29)
  return cap
}

function paddies(b: ArchitectureBuilder) {
  for (const z of [26, 38]) b.stairs({ x0: -20, z0: z, width: 6, steps: 4,
    climbDirection: '-x', y0: 2, color: 'gray' })
  for (const z of [26, 38]) {
    for (const dz of [0, 2, 4]) b.place('brick-2x4', 'brown', -20, P, z + dz)
    b.place('plate-4x6', 'brown', -20, 1.6, z, 1)
  }
  for (const x of [-30, -26, -22]) {
    for (const y of [P, 1.6]) {
      for (const z of [26, 34]) b.place('brick-2x8', 'brown', x, y, z, 1)
      b.place('brick-2x4', 'brown', x, y, 42, 1)
    }
  }
  b.spanningDeck(-30, -20, 26, 46, 2.8, 'tan')
  // Staggered sheaves on the edge of the dry walk, outside both stairs.
  for (const z of [33, 37]) for (const dx of [-23, -21]) {
    b.place('brick-1x1', 'brown', dx, 3.6, z)
    b.place('brick-1x1', 'brown', dx, 4.8, z)
  }
  for (const dx of [-23, -21]) {
    b.place('brick-1x6', 'brown', dx, 6, 33, 1)
    for (const z of [33, 35, 37]) b.place('slope-1x2', z === 35 ? 'yellow' : 'tan', dx, 7.2, z, 1)
  }
  // Each paddy is one water level higher; the spill stones step across the
  // short ends, leaving room on the dry path to inspect the whole cascade.
  for (let i = 0; i < 3; i++) {
    const z = 24 + 8 * i
    const y = P + H * i
    for (let layer = 0; layer < i; layer++) for (const dx of [0, 2, 4, 6]) {
      b.place('brick-2x8', 'brown', -38 + dx, P + H * layer, z, 1)
    }
    b.place('plate-4x6', 'blue', -37, y, z + 2)
    for (const dz of [0, 6]) b.place('brick-2x8', 'tan', -38, y, z + dz)
    for (const x of [-38, -31]) b.place('brick-1x4', 'green', x, y, z + 2, 1)
    for (const dx of [1, 3, 5]) for (const dz of [2, 4]) {
      b.place('brick-round-1x1', 'green', -38 + dx, y + P, z + dz)
      b.place('round-1x1-plate', i > 0 ? 'yellow' : 'lime', -38 + dx, y + 1.6, z + dz)
    }
  }
}

function slip(b: ArchitectureBuilder) {
  b.plateFloor(16, 18, 10, 18, P, 'brown')
  b.stairs({ x0: 16, z0: 10, width: 8, steps: 2, y0: .8, climbDirection: '-x', color: 'tan' })
  b.spanningDeck(18, 28, 10, 18, P, 'brown')
  b.spanningDeck(22, 28, 18, 28, P, 'brown')
  b.stairs({ x0: 22, z0: 26, width: 6, steps: 2, y0: 1.2, climbDirection: '+z', color: 'tan' })
  for (const x of [19, 21, 27]) for (const z of [10, 17]) {
    if (z === 17 && x === 27) continue
    b.place('brick-round-1x1', 'gray', x, 1.2, z)
    b.place('round-1x1-plate', 'white', x, 2.4, z)
  }
  for (const z of [19, 24]) {
    b.place('brick-1x1', 'brown', 22, 1.2, z)
    b.place('round-1x1-plate', 'tan', 22, 2.4, z)
  }
}

function ferry(b: ArchitectureBuilder) {
  b.spanningDeck(28, 34, 6, 22, P, 'brown')
  for (const z of [4, 22]) {
    b.place('plate-2x4', 'black', 29, P, z)
    b.place('plate-2x4', 'brown', 29, .8, z)
    b.place('slope-2x2', 'brown', 30, 1.2, z, z === 4 ? 0 : 2)
  }
  for (const x of [28, 33]) {
    for (const z of [6, 16]) b.place('brick-1x6', 'black', x, 1.2, z, 1)
    if (x === 33) b.place('brick-1x4', 'black', x, 1.2, 12, 1)
    for (const z of [16, 21]) for (const y of [2.4, 3.6]) b.place('brick-1x1', 'brown', x, y, z)
  }
  for (const dx of [0, 2]) b.place('brick-round-2x2-axle', 'tan', 29 + dx, 1.2, 7)
  b.place('plate-2x4', 'brown', 29, 2.4, 7)
  for (const z of [16, 18, 20]) {
    b.place('plate-2x6', 'black', 28, 4.8, z)
    b.place('slope-2x2', 'lego-72', 28, 5.2, z, 3)
    b.place('slope-2x2', 'lego-72', 32, 5.2, z, 1)
  }
  for (const x of [29, 31]) b.place('plate-2x6', 'black', x, 6.4, 16, 1)
}

function shelter(b: ArchitectureBuilder) {
  // Broad north porch, low windbreak on the south and a sleeping bench
  // facing the morning sun. Both doors remain open for the ferry route.
  for (const x of [18, 26]) for (const dz of [0, 4, 8, 12, 14]) {
    b.place('brick-2x8', 'brown', x, P, 28 + dz)
  }
  for (const x of [18, 20, 22, 24, 26, 28, 30, 32]) {
    for (const z of [28, 36]) b.place('plate-2x8', 'tan', x, 1.6, z, 1)
  }
  for (const z of [28, 32, 36]) {
    b.place('brick-2x4', 'brown', 16, P, z, 1)
    b.place('plate-2x4', 'tan', 16, 1.6, z, 1)
  }
  // The east turn needs an actual shoulder and a guardrail: a direct order
  // from the fork otherwise clips the corner and drops into the inlet.
  b.place('brick-1x6', 'brown', 15, 2, 18, 1)
  b.place('brick-1x4', 'brown', 15, 2, 24, 1)
  b.place('brick-1x6', 'brown', 16, 2, 28)
  for (const x of [20, 30]) for (const z of [30, 40]) {
    b.pillar({ x, z, y0: 2, courses: 11, color: 'brown', baseColor: 'gray', capitalColor: 'tan' })
  }
  const screen = (_: number, i: number): BrickColor => i === 0 || i === 4 ? 'brown' : 'tan'
  b.wallSegment({ axis: 'x', fixed: 41, from: 22, to: 30, courses: 5, thickness: 1, color: screen,
    openings: [{ from: 24, to: 28, yStart: 4.4, yEnd: 6.8 }], y0: 2 })
  b.wallSegment({ axis: 'z', fixed: 31, from: 32, to: 40, courses: 3, thickness: 1, color: screen, y0: 2 })
  for (const x of [22, 28]) b.wallSegment({ axis: 'x', fixed: 31, from: x, to: x + 2, thickness: 1,
    courses: 4, color: screen, y0: 2 })
  for (const z of [32, 38]) b.place('brick-2x2', 'brown', 29, 2, z)
  b.place('plate-2x8', 'green', 29, 3.2, 32, 1)
  b.place('tile-1x2', 'white', 29, 3.6, 32)
  for (const x of [22, 24]) b.place('brick-round-2x2-axle', 'brown', x, 2, 39)
  b.place('plate-2x4', 'brown', 22, 3.2, 39)
  b.place('round-1x1-plate', 'white', 23, 3.6, 40)
  b.place('brick-round-1x1', 'black', 24, 3.6, 39)
  const cap = b.bricks.length
  b.spanningDeck(18, 34, 29, 43, 15.2, 'brown')
  for (let i = 0; i < 6; i++) {
    const y = 16 + H * i
    for (const x of [18, 22, 26, 30]) {
      const straw = (x === 22 && i === 4) || i === 0 ? 'brown' : 'tan'
      b.place('slope-2x4', straw, x, y, 29 + i)
      b.place('slope-2x4', straw, x, y, 41 - i, 2)
    }
    if (i < 5) for (const x of [20, 31]) {
      b.wallSegment({ axis: 'z', fixed: x, from: 31 + i, to: 41 - i, thickness: 1,
        courses: 1, y0: y, color: i % 2 ? 'tan' : 'brown' })
    }
  }
  for (const x of [18, 26]) b.place('plate-2x8', 'brown', x, 23.2, 35)
  for (const x of [19, 31]) {
    b.place('brick-round-2x2-axle', 'tan', x, 23.6, 35)
    b.place('cone-2x2', 'brown', x, 24.8, 35)
  }
  for (const x of [22, 29]) {
    b.place('brick-round-1x1', 'orange', x, 14, 29)
    b.place('round-1x1-plate', 'brown', x, 13.6, 29)
  }
  return cap
}

function reeds(b: ArchitectureBuilder) {
  for (const [x, z, count] of [[-36, 10, 5], [-29, 18, 4], [-24, 22, 6], [-7, 22, 3],
    [1, 20, 4], [4, 37, 3], [-5, 39, 5], [18, 23, 4], [33, 24, 4], [24, 46, 3],
    [-34, 50, 4], [-16, 53, 3], [6, 6, 4], [-16, 56, 6], [21, 57, 5]]) {
    for (let i = 0; i < count; i++) {
      const u = x + i % 3, v = z + Math.floor(i / 3)
      const tall = (x + i) % 3 === 0
      b.place('brick-round-1x1', 'green', u, P, v)
      if (tall) b.place('brick-round-1x1', 'tan', u, 1.6, v)
      b.place('round-1x1-plate', tall ? 'brown' : 'yellow', u, tall ? 2.8 : 1.6, v)
    }
  }
  for (const [x, z] of [[-31, 16], [-27, 21], [-6, 19], [4, 22], [1, 38],
    [-7, 35], [19, 46], [26, 49], [30, 49], [34, 45], [-15, 8]]) {
    b.place('plate-2x2', 'green', x, P, z)
    b.place('round-1x1-plate', 'pink', x + 1, .8, z)
  }
  for (const [x, z, courses] of [[-28, 8, 5], [-22, 16, 6], [16, 52, 4], [27, 52, 5], [-26, 48, 4]]) {
    for (let i = 0; i < courses; i++) b.place('brick-round-2x2-axle', 'brown', x, .8 + i * H, z)
    const y = .8 + courses * H
    b.place('plate-2x8', 'brown', x - 3, y, z)
    b.place('plate-4x6', 'green', x - 2, y + P, z - 1)
    b.place('plate-2x6', 'lego-28', x - 1, y + .8, z - 2, 1)
    b.place('slope-2x2', 'green', x - 1, y + 1.2, z)
    for (const dx of [-3, 4]) {
      for (let j = 1; j <= (dx === 4 ? 2 : 3); j++) b.place('brick-1x2', 'green', x + dx, y - j * H, z, 1)
    }
  }
}

export function buildPilgrimageWetland(zh = true) {
  const b = new ArchitectureBuilder(prefix)
  const structures: BrickStructure[] = []
  const steps: BuildStep[] = []
  function group(p: typeof north, cn: string, en: string, build: (parts: ArchitectureBuilder) => number | void) {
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
  group(at('marsh', 0, 0, '芦苇泽', 'Reedmere'), '浅塘沿岸，芦苇分出几道汊流。', 'Reed banks split the shallow marsh into channels.', marsh)
  group(fork, '栈道架在双梁上，首尾都接回堤岸。', 'Twin trestles carry the walkway between the two banks.', paths)
  group(marker, '西亭外的水尺以朱红标出警戒线。', 'Red bands on the staff mark high water.', gauge)
  group(terrace, '踏上田埂，看水沿三层稻田逐级流下。', 'Climb the levee beside three flooded rice terraces.', paddies)
  group(landing, '系缆木桩旁，缓坡通往草堂。', 'A stepped path rises from the mooring posts to the shelter.', slip)
  group(skiff, '从船舷缺口踏进乌篷船。', 'Board the ferry through the low gap amidships.', ferry)
  group(hut, '苇席背风，茶盏朝着水亭。', 'A sleeping mat and tea table face the watch pavilion.', shelter)
  group(at('reeds', 0, 0, '芦荡与垂柳', 'Reeds and willows'), '水道间开着零星的荷花。', 'Scattered lotus flowers dot the water lanes.', reeds)
  return { bricks: b.bricks, structures, steps, routes, anchors } satisfies LongRoadDistrict
}
