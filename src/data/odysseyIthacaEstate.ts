import { ARCH_BRICK_H as H, ARCH_PLATE_H as P, ArchitectureBuilder, slopeFacingRotation } from '../lib/brickArchitecture'
import type { BrickColor } from '../types/bricks'

/** The four plots meet along their edges. Each has its own step and cutaway:
 * walking into the agora must not strip the distant palace or sanctuary. */
export const ITHACA_DISTRICTS = [
  {
    id: 'struct-ithaca-agora',
    nameZh: '橄榄市集', nameEn: 'Olive Market',
    descriptionZh: '从庄院南拱门进入市集，彩篷下摆着葡萄与陶罐，白石路向东穿过门廊。',
    descriptionEn: 'A lane from the stead between striped produce stalls to the eastern gateway.',
    bounds: { minX: 0, maxX: 26, minZ: 43, maxZ: 73 },
  },
  {
    id: 'struct-ithaca-court',
    nameZh: '泉庭剧场', nameEn: 'Fountain Court',
    descriptionZh: '剧场石阶面向喷泉。循北侧蓝白铺地回正厅，或沿东路前往港口。',
    descriptionEn: 'Tiered seating faces a fountain. Take the north path to the hall or continue east to the quay.',
    bounds: { minX: 26, maxX: 58, minZ: 43, maxZ: 73 },
  },
  {
    id: 'struct-ithaca-stoa',
    nameZh: '雅典娜圣苑', nameEn: 'Sanctuary of Athena',
    descriptionZh: '正厅东门通向橄榄林和蓝瓦神殿。穿过双排圆柱可到金像前。',
    descriptionEn: 'An olive garden and a blue-roofed sanctuary with a gilded figure between two colonnades.',
    bounds: { minX: 58, maxX: 90, minZ: 13, maxZ: 43 },
  },
  {
    id: 'struct-ithaca-port',
    nameZh: '归帆灯港', nameEn: 'Beacon Quay',
    descriptionZh: '南岸系着一艘白帆船。沿木栈道穿过灯塔门廊，到尽头眺望水湾。',
    descriptionEn: 'A ship with a pale sail lies moored off the timber quay. Walk through the beacon to the end of the pier.',
    bounds: { minX: 58, maxX: 90, minZ: 43, maxZ: 73 },
  },
] as const

export type IthacaDistrictId = typeof ITHACA_DISTRICTS[number]['id']

const stop = (id: string, x: number, z: number, nameZh: string, nameEn: string) => ({ id, x, z, nameZh, nameEn })

/** Axis-aligned itinerary. It remains traversable even with the contest visible. */
export const ODYSSEY_ITHACA_ROUTE = [
  stop('landing', 5, 17, '福耳库斯港', 'Phorcys landing'),
  stop('grove', 14, 17, '橄榄林转角', 'Olive grove'),
  stop('stead', 14, 37, '欧迈俄斯庄院', 'Eumaeus’s stead'),
  stop('stead-lane', 16, 37, '南门小径', 'Gate path'),
  stop('market', 16, 47, '彩篷果摊', 'Produce stalls'),
  stop('crossroads', 16, 57, '市集十字路', 'Market crossroads'),
  stop('portico', 24, 57, '红瓦门廊', 'Tiled gateway'),
  stop('fountain', 34, 57, '喷泉与剧场', 'Fountain and theatre'),
  stop('court-turn', 34, 47, '泉庭北道', 'North walk'),
  stop('south-gate', 40, 47, '王宫南门', 'Palace south gate'),
  stop('colonnade', 40, 33, '王宫柱廊', 'Palace colonnade'),
  stop('hall-turn', 31, 33, '正厅西翼', 'West wing'),
  stop('dais', 31, 25, '西侧弓台', 'Western dais'),
  stop('hall', 40, 25, '正厅', 'Great Hall'),
  stop('east-wing', 52, 25, '正厅东翼', 'East wing'),
  stop('east-turn', 52, 27, '东门石道', 'East passage'),
  stop('garden', 61, 27, '橄榄庭园', 'Olive garden'),
  stop('garden-turn', 64, 27, '圣苑入口', 'Sanctuary entry'),
  stop('stoa-walk', 64, 32, '圣苑前庭', 'Temple forecourt'),
  stop('stoa', 76, 32, '神殿柱廊', 'Temple colonnade'),
  stop('athena', 76, 21, '雅典娜金像', 'Gilded Athena'),
  stop('quay', 76, 48, '水手广场', 'Mariners’ square'),
  stop('ship', 76, 55, '白帆泊位', 'Sailboat mooring'),
  stop('pier', 82, 55, '木栈道', 'Timber pier'),
  stop('beacon', 82, 58, '灯塔北门', 'Beacon entrance'),
  stop('lookout', 82, 70, '港湾眺台', 'Harbor overlook'),
] as const

const roof = { tag: 'roof' } as const

/** The old 6×6 cottage opens east. Add a taller, transverse cookhouse
 * to its north and a shaded guest porch, leaving the reunion in daylight.
 * The coarse stone floor is one plate above the existing grass. */
export function buildEumaeusWings() {
  const b = new ArchitectureBuilder('od-stead')
  b.place('plate-6x8', 'tan', 2, P, 28, 0, { tag: 'floor' })
  for (let course = 0; course < 5; course++) {
    b.place('brick-1x6', course === 0 ? 'gray' : 'tan', 2, 2 * P + course * H, 28, 1)
  }
  for (const z of [28, 33]) b.place('hogwarts-ldraw-2453b', 'lego-19', 9, 2 * P, z)
  for (const x of [2, 9]) b.place('brick-1x6', 'brown', x, 6.8, 28, 1, roof)
  b.place('plate-6x8', 'tan', 2, 8, 28, 0, roof)
  for (const z of [28, 30, 32]) b.place('brick-2x4', 'tan', 4, 8.4, z, 0, roof)
  for (const tier of [0, 1]) {
    for (const side of ['-x', '+x'] as const) {
      const x = side === '-x' ? 2 + 2 * tier : 8 - 2 * tier
      const y = 8.4 + tier * H
      b.place('slope-2x4', 'red', x, y, 28, slopeFacingRotation[side], roof)
      b.place('slope-2x2', 'red', x, y, 32, slopeFacingRotation[side], roof)
    }
  }
  b.place('plate-2x6', 'brown', 5, 10.8, 28, 1, roof)
  // A capped flue above the embers breaks the skyline at the grove end.
  for (const y of [11.2, 12.4]) b.place('brick-2x2', 'gray', 5, y, 28, 0, roof)
  b.place('plate-2x4', 'lego-72', 4, 13.6, 28, 0, roof)
  for (const x of [5, 6]) b.place('brick-round-1x1', 'brown', x, 14, 28, 0, roof)
  for (const x of [4, 7]) b.place('brick-1x2', 'gray', x, .8, 28, 1)
  b.place('brick-1x2', 'gray', 5, .8, 28)
  b.place('plate-1x2', 'black', 5, .8, 29)
  for (const x of [5, 6]) b.place('round-1x1-plate', 'trans-orange', x, 1.2, 29)
  b.place('brick-1x2', 'trans-orange', 5, 2, 28)
  // Keep the bench and tableware away from the clear four-stud doorway.
  b.place('brick-1x4', 'brown', 3, .8, 33)
  b.place('plate-1x4', 'tan', 3, 2, 33)
  b.place('brick-round-1x1', 'orange', 3, 2.4, 33)
  b.place('round-1x1-plate', 'brown', 3, 3.6, 33)
  b.place('hogwarts-ldraw-2343', 'lego-297', 5, 2.4, 33)

  // The guest pallet sits against the old west wall, clear of the door.
  b.place('brick-1x4', 'brown', 3, P, 35, 1)
  b.place('plate-1x3', 'blue', 3, 1.6, 36, 1)
  b.place('tile-1x1', 'white', 3, 1.6, 35)

  // A low, open grape arbour, not a third red gable. The last support
  // sits one stud back from Telemachus at (12, 35).
  for (const z of [34, 39]) {
    for (const x of [8, 10]) b.place('hogwarts-ldraw-2453b', 'lego-19', x, P, z)
    b.place('plate-1x4', 'brown', 8, 6.4, z, 0, roof)
  }
  for (const x of [8, 10, 11]) b.place('plate-1x6', 'brown', x, 6.8, 34, 1, roof)
  for (const z of [34, 36, 39]) b.place('plate-1x4', 'lego-28', 8, 7.2, z, 0, roof)
  b.place('plate-2x4', 'green', 8, 7.6, 35, 0, roof)
  for (const x of [8, 11]) b.place('round-1x1-plate', 'red', x, 8, 36, 0, roof)
  return { bricks: b.bricks, roofBrickIds: b.getRoofBrickIds() }
}

// Large stock plates cover the long promenades economically. Smaller strips
// fill the edges; no city-scale mesh or fake floor collider is needed.
function pave(b: ArchitectureBuilder, x0: number, x1: number, z0: number, z1: number, color: BrickColor) {
  let z = z0
  for (; z + 8 <= z1; z += 8) {
    let x = x0
    for (; x + 16 <= x1; x += 16) b.place('plate-8x16', color, x, 0, z, 0, { tag: 'floor' })
    b.plateFloor(x, x1, z, z + 8, 0, color)
  }
  b.plateFloor(x0, x1, z, z1, 0, color)
}

function parapet(b: ArchitectureBuilder, axis: 'x' | 'z', fixed: number, from: number, to: number) {
  b.wallSegment({
    axis, fixed, from, to, thickness: 1, courses: 2, y0: P,
    color: (_pos, layer) => layer ? 'tan' : 'gray',
  })
}

function olive(b: ArchitectureBuilder, x: number, z: number) {
  b.pillar({ x: x + 1, z: z + 1, y0: P, courses: 3, round: true, color: 'lego-70' })
  for (const dz of [0, 2]) b.place('plate-2x4', 'lego-330', x, 4, z + dz)
  b.place('brick-2x2', 'green', x + 1, 4.4, z + 1)
  b.place('slope-2x2', 'green', x + 1, 5.6, z + 1)
  b.place('round-1x1-plate', 'green', x, 4.4, z + 1)
  b.place('round-1x1-plate', 'green', x + 3, 4.4, z + 2)
}

/** An 8×6 market stall with a cross-tied striped awning and a stocked counter. */
function stall(b: ArchitectureBuilder, x: number, z: number, canvas: BrickColor, goods: BrickColor) {
  for (const dz of [1, 4]) {
    for (const dx of [1, 6]) b.place('hogwarts-ldraw-2453b', 'lego-19', x + dx, P, z + dz)
    b.place('plate-2x8', 'brown', x, 6.4, z + dz - 1, 0, roof)
  }
  // Carry the same stripe continuously up both pitches. The single ridge
  // binds all four strips together; the counter stays visible in cutaway.
  for (const dx of [0, 2, 4, 6]) {
    const cloth = dx % 4 ? 'white' : canvas
    b.place('plate-2x6', cloth, x + dx, 6.8, z, 1, roof)
    b.place('brick-2x2', cloth, x + dx, 7.2, z + 2, 0, roof)
    for (const lift of [0, 1]) {
      b.place('slope-2x2', cloth, x + dx, 7.2 + H * lift, z + lift, 0, roof)
      b.place('slope-2x2', cloth, x + dx, 7.2 + H * lift, z + 4 - lift, 2, roof)
    }
  }
  b.place('plate-2x8', 'white', x, 9.6, z + 2, 0, roof)
  b.place('brick-2x4', 'brown', x + 2, P, z + 2)
  b.place('plate-2x6', 'tan', x + 1, 1.6, z + 2)
  // The wine merchant has squat terracotta jars and a tiny tasting cup.
  // The dyer's folded bolts of cloth are lower than the striped awning.
  if (canvas === 'blue') {
    for (const dx of [1, 5]) {
      b.place('brick-round-2x2-axle', 'orange', x + dx, 2, z + 2)
      b.place('plate-round-2x2-axle', 'brown', x + dx, 3.2, z + 2)
      b.place('brick-round-1x1', 'orange', x + dx, 3.6, z + 2)
    }
    b.place('hogwarts-ldraw-2343', 'lego-297', x + 3, 2, z + 3)
    return
  }
  if (canvas === 'orange') {
    for (const [dx, shade] of [[1, 'red'], [3, 'white'], [5, 'blue']] as const) {
      b.place('plate-2x2', shade, x + dx, 2, z + 2)
      b.place('plate-2x2', 'tan', x + dx, 2.4, z + 2)
      b.place('plate-2x2', shade, x + dx, 2.8, z + 2)
    }
    return
  }
  for (const dx of [1, 3, 5]) {
    b.place('brick-round-1x1', 'brown', x + dx, 2, z + 2)
    b.place('round-1x1-plate', goods, x + dx, 3.2, z + 2)
    b.place('round-1x1-plate', goods, x + dx, 2, z + 3)
    b.place('round-1x1-plate', goods, x + dx + 1, 2, z + 3)
  }
}

function market(b: ArchitectureBuilder) {
  pave(b, 0, 26, 43, 55, 'tan')
  pave(b, 0, 26, 55, 59, 'white')
  pave(b, 0, 26, 59, 73, 'tan')
  parapet(b, 'z', 0, 43, 73)
  parapet(b, 'x', 72, 1, 26)
  // Close the one-stud seam between the original islands' two curtain walls.
  parapet(b, 'x', 43, 25, 26)
  stall(b, 3, 46, 'red', 'green')
  stall(b, 18, 46, 'blue', 'red')
  stall(b, 3, 61, 'green', 'orange')
  stall(b, 17, 61, 'orange', 'lime')
  olive(b, 2, 54)
  olive(b, 11, 67)
  olive(b, 21, 67)
}

function propylaea(b: ArchitectureBuilder) {
  for (const x of [27, 29]) {
    for (const z of [51, 61]) {
      b.pillar({ x, z, y0: P, courses: 6, round: true, color: 'tan', baseColor: 'white', capitalColor: 'blue' })
    }
    b.place('plate-2x10', 'white', x, 7.6, 52, 1, roof)
  }
  b.spanningDeck(26, 32, 51, 63, 8, 'white', roof)
  for (const z of [51, 55, 59]) {
    b.place('slope-2x4', 'red', 26, 8.8, z, slopeFacingRotation['-x'], roof)
    b.place('slope-2x4', 'red', 30, 8.8, z, slopeFacingRotation['+x'], roof)
    b.place('brick-2x4', 'red', 28, 8.8, z, 1, roof)
  }
  for (const z of [51, 57]) b.place('plate-2x6', 'yellow', 28, 10, z, 1, roof)
}

/** The royal threshold lines up with the four-stud arch at x=38..42.
 * The columns hold a north-south ridge, perpendicular to the megaron. */
function royalPorch(b: ArchitectureBuilder) {
  b.place('plate-4x8', 'white', 38, P, 43, 1, { tag: 'floor' })
  for (const x of [36, 42]) {
    b.pillar({ x, z: 43, y0: P, courses: 6, round: true, color: 'tan', baseColor: 'white', capitalColor: 'white' })
    b.place('plate-1x6', 'blue', x === 36 ? 37 : 42, P, 45, 1, { tag: 'floor' })
  }
  b.place('plate-2x8', 'blue', 36, 7.6, 43, 0, roof)
  b.place('plate-2x8', 'white', 36, 8, 44, 0, roof)
  b.place('plate-4x8', 'white', 36, 8.4, 43, 0, roof)
  for (const z of [43, 45]) b.place('brick-2x4', 'white', 38, 8.8, z, 0, roof)
  for (const tier of [0, 1]) {
    b.place('slope-2x4', 'red', 36 + tier * 2, 8.8 + tier * H, 43, slopeFacingRotation['-x'], roof)
    b.place('slope-2x4', 'red', 42 - tier * 2, 8.8 + tier * H, 43, slopeFacingRotation['+x'], roof)
  }
  b.place('plate-2x4', 'yellow', 39, 11.2, 43, 1, roof)
}

function court(b: ArchitectureBuilder) {
  pave(b, 26, 58, 43, 51, 'tan')
  pave(b, 26, 58, 51, 63, 'white')
  pave(b, 26, 58, 63, 73, 'tan')
  parapet(b, 'x', 72, 26, 58)
  propylaea(b)
  royalPorch(b)
  for (const x of [28, 49]) olive(b, x, 45)
  for (const x of [28, 52]) olive(b, x, 64)

  // Cobalt mosaic outlines a square pool. Both north and south lanes stay open.
  for (const z of [52, 60]) b.place('plate-2x10', 'blue', 37, P, z)
  for (const x of [37, 45]) b.place('plate-2x6', 'blue', x, P, 54, 1)
  for (const z of [54, 56, 58]) b.place('plate-2x6', 'cyan', 39, P, z)
  for (const z of [52, 61]) b.place('brick-1x6', 'white', 39, .8, z)
  for (const x of [37, 46]) b.place('brick-1x6', 'white', x, .8, 54, 1)
  b.pillar({ x: 41, z: 56, y0: .8, courses: 3, round: true, color: 'tan', baseColor: 'white' })
  for (const z of [55, 57]) b.place('plate-2x4', 'white', 40, 4.4, z)
  b.place('brick-2x2', 'trans-cyan', 41, 4.8, 56)
  b.place('cone-2x2', 'yellow', 41, 6, 56)

  // The outer wings sweep one stud toward the fountain; the four-stud
  // aisle and both straight inner blocks stay level with the six risers.
  for (const x of [32, 36, 44, 48]) {
    const front = x === 32 || x === 48 ? 64 : 65
    for (let tier = 0; tier < 3; tier += 1) {
      for (const dy of [0, P]) {
        const part = ['plate-4x6', 'plate-4x4', 'plate-2x4'][tier]
        b.place(part, dy ? 'white' : 'tan', x, P + tier * 2 * P + dy, front + tier * 2, tier === 0 ? 1 : 0)
      }
    }
  }
  b.stairs({ x0: 40, z0: 65, width: 4, steps: 6, climbDirection: '+z', y0: P, color: 'tan', stepTrimColor: 'blue' })
}

function sanctuary(b: ArchitectureBuilder) {
  pave(b, 58, 90, 13, 29, 'tan')
  pave(b, 58, 90, 29, 35, 'white')
  pave(b, 58, 90, 35, 43, 'tan')
  parapet(b, 'x', 13, 58, 90)
  parapet(b, 'z', 89, 14, 43)
  for (const x of [60, 84]) {
    olive(b, x, 16)
    olive(b, x, 36)
  }
  // The white processional road runs between matching stone cisterns.
  // Its four-stud width matches the inner temple bay and the harbor approach.
  b.place('plate-4x8', 'white', 74, P, 27, 1, { tag: 'floor' })
  for (const x of [73, 78]) {
    for (const z of [27, 31]) b.place('plate-1x4', 'blue', x, P, z, 1, { tag: 'floor' })
    b.place('tile-1x2', 'lego-297', x, P, 35, 1)
  }
  for (const x of [67, 79]) {
    for (const z of [37, 40]) b.place('brick-1x6', 'white', x, P, z)
    for (const dx of [0, 5]) b.place('brick-1x2', 'white', x + dx, P, 38, 1)
    b.place('plate-2x4', 'blue', x + 1, P, 38)
    b.place('plate-2x4', 'trans-cyan', x + 1, 2 * P, 38)
    for (const dx of [0, 4]) {
      for (const z of [37, 40]) b.place('tile-1x2', 'tan', x + dx, 1.6, z)
    }
  }
  // Low blue pediment opposite the taller red megaron. A four-stud central bay
  // in each row gives the player a direct sightline to the gilded figure.
  for (const z of [16, 24]) {
    for (const x of [69, 72, 78, 81]) {
      b.pillar({ x, z, y0: P, courses: 6, round: true, color: 'tan', baseColor: 'white', capitalColor: 'white' })
    }
    for (const x of [68, 76]) b.place('brick-2x8', 'blue', x, 7.6, z, 0, roof)
  }
  b.spanningDeck(68, 84, 15, 27, 8.8, 'white', roof)
  for (let tier = 0; tier < 3; tier += 1) {
    const y = 9.6 + tier * H
    const north = 15 + tier * 2
    const south = 25 - tier * 2
    for (let x = 68; x < 84; x += 4) {
      b.place('slope-2x4', 'blue', x, y, north, 0, roof)
      b.place('slope-2x4', 'blue', x, y, south, 2, roof)
    }
    for (let z = north + 2; z < south; z += 2) {
      for (const x of [68, 76]) b.place('brick-2x8', 'white', x, y, z, 0, roof)
    }
  }
  for (const x of [68, 76]) b.place('plate-2x8', 'yellow', x, 13.2, 20, 0, roof)
  b.place('brick-2x4', 'white', 74, P, 17)
  b.place('plate-2x4', 'blue', 74, 1.6, 17)
  b.place('hogwarts-ldraw-90398', 'lego-297', 76, 2, 18)
}

function ship(b: ArchitectureBuilder) {
  for (const z of [64, 66]) {
    b.place('brick-2x8', 'black', 60, P, z)
    b.place('brick-2x8', 'black', 68, P, z)
    b.place('plate-2x10', 'brown', 63, 1.6, z)
    for (const x of [61, 73]) b.place('brick-2x2', 'brown', x, 1.6, z)
  }
  for (const z of [64, 67]) {
    for (const x of [64, 68]) b.place('brick-1x4', 'brown', x, 2, z)
  }
  for (let i = 0; i < 3; i += 1) b.place('brick-2x2', 'brown', 67, 2 + i * H, 65)
  b.place('plate-2x8', 'brown', 64, 5.6, 65)
  for (let i = 0; i < 4; i += 1) b.place('brick-2x8', i === 1 ? 'red' : 'white', 64, 6 + i * H, 65)
  b.place('plate-2x8', 'brown', 64, 10.8, 65)
  b.place('brick-2x2', 'brown', 67, 11.2, 65)
  b.place('plate-2x4', 'red', 67, 12.4, 65)
  // A raised stern and short golden beak echo the returning black ship.
  for (const x of [61, 73]) b.place('brick-2x2', 'black', x, 2.8, 65)
  b.place('brick-2x3', 'brown', 60, 4, 65)
  b.place('slope-2x2', 'black', 60, 5.2, 65, slopeFacingRotation['+x'])
  b.place('brick-2x3', 'brown', 73, 4, 65)
  b.place('slope-2x2', 'yellow', 74, 5.2, 65, slopeFacingRotation['+x'])
}

function beacon(b: ArchitectureBuilder) {
  // The two arches are real doors through the stone tower, not painted openings.
  for (const x of [78, 84]) {
    b.wallSegment({ axis: 'z', fixed: x, from: 60, to: 68, y0: P, courses: 5, color: (_p, i) => i === 2 ? 'blue' : 'white' })
  }
  for (const z of [60, 67]) b.place('hogwarts-ldraw-92950', 'lego-19', 79, 6.4, z, 0, roof)
  for (const x of [78, 84]) {
    for (const z of [61, 65]) b.place('brick-2x2', 'tan', x, 6.4, z, 0, roof)
  }
  b.spanningDeck(78, 86, 60, 68, 7.6, 'white', roof)
  for (const x of [79, 83]) {
    for (const z of [61, 65]) {
      b.pillar({ x, z, y0: 8.4, courses: 4, round: true, color: 'tan', capitalColor: 'blue', tag: 'roof' })
    }
  }
  for (const y of [8.4, 9.6, 10.8]) b.place('brick-2x2', 'trans-orange', 81, y, 63, 0, roof)
  b.place('cone-2x2', 'yellow', 81, 12, 63, 0, roof)
  // Ring cap is clear of the light until the cone's tip (14.4).
  for (const z of [61, 65]) b.place('brick-2x8', 'red', 78, 13.2, z, 0, roof)
  b.spanningDeck(78, 86, 60, 68, 14.4, 'red', roof)
  for (const z of [61, 63, 65]) b.place('brick-2x4', 'white', 80, 15.2, z, 0, roof)
  b.place('cone-2x2', 'yellow', 81, 16.4, 63, 0, roof)
}

function port(b: ArchitectureBuilder) {
  pave(b, 58, 90, 43, 53, 'tan')
  pave(b, 58, 90, 53, 60, 'brown')
  pave(b, 58, 77, 60, 73, 'blue')
  pave(b, 77, 87, 60, 73, 'brown')
  pave(b, 87, 90, 60, 73, 'blue')
  parapet(b, 'z', 89, 43, 73)
  parapet(b, 'x', 72, 58, 89)
  parapet(b, 'z', 58, 60, 72)
  parapet(b, 'x', 60, 59, 77)
  for (const x of [77, 86]) parapet(b, 'z', x, 60, 72)
  parapet(b, 'x', 60, 87, 89)
  olive(b, 60, 45)
  olive(b, 83, 45)
  for (const x of [65, 70]) {
    for (const z of [46, 50]) {
      b.place('brick-2x4', 'brown', x, P, z)
      b.place('plate-2x4', 'tan', x, 1.6, z)
    }
  }
  ship(b)
  beacon(b)
}

function district(key: string, build: (b: ArchitectureBuilder) => void) {
  const b = new ArchitectureBuilder('od-' + key)
  build(b)
  return { bricks: b.bricks, roofBrickIds: b.getRoofBrickIds() }
}

export const ithacaDistrictBuilders = {
  'struct-ithaca-agora': () => district('agora', market),
  'struct-ithaca-court': () => district('court', court),
  'struct-ithaca-stoa': () => district('stoa', sanctuary),
  'struct-ithaca-port': () => district('port', port),
} satisfies Record<IthacaDistrictId, () => ReturnType<typeof district>>
