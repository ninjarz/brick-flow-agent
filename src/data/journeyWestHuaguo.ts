import { ArchitectureBuilder } from '../lib/brickArchitecture'
import type { PlacedBrick } from '../types/bricks'

/** Both story teleports use the same centre. Keep a broad level aisle for
 * Bajie to find Wukong even when the latter already occupies the landing. */
export const JOURNEY_WEST_HUAGUO_ROUTE = [
  { id: 'monkey-path', x: 8, z: -28, y: .4, nameZh: '群猴小径', nameEn: 'Monkey path' },
  { id: 'pool-turn', x: 11, z: -28, y: .4, nameZh: '潭边转角', nameEn: 'Pool bend' },
  { id: 'cloud-landing', x: 11, z: -30, y: .4, nameZh: '落云坪', nameEn: 'Cloud landing' },
  { id: 'peach-bank', x: 14, z: -30, y: .4, nameZh: '桃林岸', nameEn: 'Peach bank' },
] as const

/** The water and the fruit trees should be visible above the front bank.
 * Pull the middle six studs back one row. The 3.6-stud sill still closes
 * the enclave: the low point is a sightline, not another entrance. */
function rockSill(b: ArchitectureBuilder) {
  for (const x of [0, 20]) {
    for (const y of [0, 2.4]) {
      b.place('brick-2x8', y ? 'gray' : 'lego-72', x, y, -34, 1)
      b.place('brick-2x4', y ? 'lego-28' : 'gray', x, y, -26, 1)
    }
    b.place('hogwarts-ldraw-2456', 'lego-72', x, 1.2, -34, 1)
    b.place('brick-2x4', 'gray', x, 1.2, -28, 1)
  }
  // Stagger the middle course across both corners and the inset.
  for (const x of [2, 14]) {
    b.place('hogwarts-ldraw-2456', 'lego-72', x, 0, -24)
    b.place('hogwarts-ldraw-2456', 'lego-71', x, 2.4, -24)
  }
  for (const x of [0, 16]) b.place('hogwarts-ldraw-2456', 'lego-72', x, 1.2, -24)
  for (const x of [6, 12]) b.place('brick-1x4', 'gray', x, 1.2, -24)
  for (const x of [6, 14]) b.place('brick-1x2', 'lego-28', x, 1.2, -23)
  b.place('brick-1x2', 'lego-72', 10, 1.2, -24)
  b.place('brick-1x6', 'lego-72', 8, 0, -24)
  b.place('brick-1x6', 'gray', 8, 2.4, -24)

  b.place('slope-2x2', 'lego-72', 0, 3.6, -24, 3)
  b.place('hogwarts-ldraw-3678b', 'lego-71', 2, 3.6, -24, 2)
  b.place('slope-2x2', 'green', 4, 3.6, -24, 2)
  b.place('slope-2x2', 'gray', 6, 3.6, -24, 1)
  b.place('slope-2x2', 'lego-72', 14, 3.6, -24, 3)
  b.place('brick-2x4', 'lego-28', 16, 3.6, -24)
  b.place('slope-2x2', 'green', 16, 4.8, -24, 3)
  b.place('slope-2x2x3', 'gray', 18, 4.8, -24, 2)
  b.place('slope-2x2', 'lego-72', 20, 3.6, -24, 1)
}

/** A broken ledge below the waterfall; a taller folded ridge behind
 * the peach trees. The two profiles must not form a matched gate. */
function splitShoulders(b: ArchitectureBuilder) {
  for (const x of [0, 20]) {
    b.place('brick-2x8', 'lego-72', x, 3.6, -34, 1)
    b.place('hogwarts-ldraw-2456', 'lego-72', x, 4.8, -34, 1)
  }
  b.place('slope-2x2', 'green', 0, 3.6, -26, 2)
  b.place('hogwarts-ldraw-3678b', 'lego-72', 0, 4.8, -28, 3)
  b.place('brick-2x4', 'gray', 0, 6, -34, 1)
  b.place('slope-2x2', 'gray', 0, 6, -30, 2)
  b.place('slope-2x2x3', 'gray', 0, 7.2, -34, 3)
  b.place('slope-2x2', 'green', 0, 7.2, -32, 2)

  b.place('brick-2x2', 'gray', 20, 3.6, -26)
  b.place('brick-2x4', 'gray', 20, 4.8, -28, 1)
  b.place('slope-2x2', 'lego-72', 20, 6, -26, 2)
  b.place('slope-2x2x3', 'gray', 20, 6, -28, 1)
  for (const y of [6, 7.2]) b.place('hogwarts-ldraw-2456', 'lego-72', 20, y, -34, 1)
  b.place('slope-2x2', 'green', 20, 8.4, -34)
  b.place('brick-2x4', 'gray', 20, 8.4, -32, 1)
  b.place('slope-2x2x3', 'gray', 20, 9.6, -32, 1)
  b.place('hogwarts-ldraw-3678b', 'lego-71', 20, 9.6, -30, 2)
}

/** Replace just the three exterior strips. Preserve IDs of the original
 * northern peaks, waterfall, pool, throne, grove and every landing plate. */
export function reshapeHuaguoRim(original: PlacedBrick[]) {
  const keep = original.filter(({ pose: { xStud: x, zStud: z } }) =>
    z < -34 || (x >= 2 && x < 20 && z < -24))
  const b = new ArchitectureBuilder('xy-huaguo-rim')
  rockSill(b)
  splitShoulders(b)
  return [...keep, ...b.bricks]
}

export const JOURNEY_WEST_WATER_CURTAIN_WALK = [
  { x: 8.5, z: -29.75 },
  { x: 7, z: -29.75 },
  { x: 7, z: -31.5 },
  { x: 7, z: -34.5 },
  { x: 7, z: -36.2 },
] as const

/** A return path under the eastern crag. The two-stud gallery widens
 * opposite the throne; the second opening leads back into the peach grove. */
export const JOURNEY_WEST_HUAGUO_GALLERY = [
  { id: 'pool', x: 7, z: -28, y: .4 },
  { id: 'curtain', x: 7, z: -36, y: .4 },
  { id: 'king-seat', x: 16, z: -36, y: .8 },
  { id: 'east-turn', x: 13, z: -36, y: .4 },
  { id: 'peach-grove', x: 13, z: -28, y: .4 },
  { id: 'return', x: 7, z: -28, y: .4 },
] as const

function hollowGallery(b: ArchitectureBuilder) {
  for (let layer = 0; layer < 6; layer++) {
    const y = layer * 1.2
    const color = layer < 2 || layer === 5 ? 'lego-72' : 'gray'
    // Bond the return walls into the rear seam. Leave the two long sides
    // of the gallery one stud thick so a visitor can turn under the falls.
    for (const x of layer % 2 ? [2, 8, 14] : [0, 6, 12]) b.place('brick-1x6', color, x, y, -38)
    if (layer % 2) {
      for (const x of [0, 20]) b.place('brick-2x4', 'gray', x, y, -38, 1)
    } else {
      b.place('brick-1x4', color, 18, y, -38)
      for (const x of [0, 20]) {
        b.place('brick-2x2', 'gray', x, y, -37)
        b.place('brick-1x2', color, x, y, -35)
      }
    }
    b.place('brick-1x2', 'lego-72', 10, y, -35)
    b.place('brick-1x4', layer === 2 ? 'trans-cyan' : color, 16, y, -35)
  }
  b.place('plate-2x8', 'gray', 2, 0, -37)
  b.place('plate-2x10', 'lego-72', 10, 0, -37)
  for (const x of [2, 6, 12]) b.place('plate-1x4', 'gray', x, 0, -35)

  // A stepped stone seat with a gold crest faces the pool along the passage.
  b.place('brick-2x3', 'lego-72', 17, .4, -37)
  b.place('plate-2x2', 'tan', 17, 1.6, -37)
  for (const y of [1.6, 2.8]) b.place('brick-1x2', 'lego-72', 19, y, -37, 1)
  b.place('tile-1x2', 'lego-297', 19, 4, -37, 1)
  for (const z of [-37, -36]) b.place('slope-cheese-1x1', 'gray', 18, 2, z, 3)
  b.place('tile-1x2', 'tan', 17, 2, -37, 1)
  b.place('plate-1x2', 'lego-71', 16, .4, -37, 1)
}

/** Raise one peak above the other. A recessed spring leaves a cleft
 * between the rock folds, spilling onto the wider lower curtain. */
function highSpring(b: ArchitectureBuilder) {
  // A pair of long interlocked spans above the two openings.
  for (const z of [-38, -36]) {
    for (const x of [0, 8]) b.place('brick-2x8', 'lego-72', x, 7.2, z)
    b.place('hogwarts-ldraw-2456', 'lego-72', 16, 7.2, z)
  }
  for (const y of [8.4, 9.6, 10.8, 12]) {
    b.place('brick-2x8', y === 10.8 ? 'gray' : 'lego-72', 0, y, -38)
    b.place('brick-2x4', y === 12 ? 'lego-28' : 'gray', 0, y, -36)
    b.place('brick-2x2', y === 12 ? 'trans-cyan' : 'gray', 4, y, -36)
    b.place('brick-2x2', y === 9.6 ? 'lego-28' : 'gray', 6, y, -36)
  }
  // A broken summit, leaning away from the pool; leave the spring
  // exposed in the notch between the spires.
  for (const y of [13.2, 14.4]) b.place('brick-2x8', 'lego-72', 0, y, -38)
  b.place('slope-2x2x3', 'gray', 0, 15.6, -38, 3)
  for (const y of [15.6, 16.8]) b.place('brick-2x4', 'gray', 2, y, -38)
  b.place('brick-2x2', 'gray', 2, 18, -38)
  b.place('slope-2x2x3', 'gray', 2, 19.2, -38, 1)
  b.place('hogwarts-ldraw-3678b', 'lego-72', 4, 18, -38, 2)
  b.place('slope-2x2', 'lego-72', 6, 15.6, -38, 1)
  b.place('brick-2x4', 'gray', 0, 13.2, -36)
  b.place('slope-2x2', 'green', 0, 14.4, -36, 3)
  b.place('slope-2x2x3', 'gray', 2, 14.4, -36, 2)
  b.place('slope-2x2', 'green', 6, 13.2, -36, 2)
  b.place('plate-2x2', 'trans-cyan', 4, 13.2, -36)
  b.place('round-1x1-plate', 'white', 5, 13.6, -36)
  // A secondary crest with a spreading peach tree rather than a matching
  // cone. The roots and canopy cantilever toward the orchard exit.
  for (const y of [8.4, 9.6, 10.8]) {
    b.place('brick-2x8', 'lego-72', 13, y, -38)
    b.place('brick-2x4', 'gray', 17, y, -36)
  }
  b.place('brick-2x4', 'lego-28', 13, 8.4, -36)
  b.place('brick-2x4', 'gray', 13, 9.6, -36)
  b.place('slope-2x2', 'green', 13, 10.8, -36, 3)
  b.place('brick-2x2', 'lego-28', 15, 10.8, -36)
  b.place('slope-2x2x3', 'gray', 13, 12, -38, 3)
  b.place('brick-2x4', 'gray', 15, 12, -38)
  b.place('brick-2x4', 'lego-71', 15, 13.2, -38)
  b.place('hogwarts-ldraw-3678b', 'lego-72', 15, 14.4, -38, 3)
  b.place('slope-2x2x3', 'gray', 17, 14.4, -38, 1)
  b.place('slope-2x2', 'lego-72', 19, 12, -38, 1)
  b.place('slope-2x2x3', 'gray', 17, 12, -36, 2)
  b.place('slope-2x2', 'green', 19, 12, -36, 2)
  b.place('brick-2x2', 'brown', 15, 12, -36)
  b.place('plate-2x4', 'green', 13, 13.2, -36)
  b.place('brick-2x2', 'green', 14, 13.6, -36)
  b.place('slope-2x2', 'green', 14, 14.8, -36, 3)
  b.place('round-1x1-plate', 'pink', 13, 13.6, -35)
  b.place('round-1x1-plate', 'orange', 16, 13.6, -36)
  b.place('hogwarts-ldraw-38317', 'lego-72', 9, 8.4, -38)
  b.place('hogwarts-ldraw-3678b', 'lego-71', 9, 8.4, -36, 3)
  b.place('brick-2x2', 'lego-28', 11, 8.4, -36)
  b.place('plate-2x3', 'green', 11, 9.6, -36, 1)
  b.place('slope-2x2', 'green', 11, 10, -36, 2)
  b.place('round-1x1-plate', 'pink', 11, 10, -34)
  b.place('round-1x1-plate', 'orange', 12, 10, -34)
}

function cascade(b: ArchitectureBuilder) {
  // The upper stream starts behind the lower curtain, with white water
  // where the stream hits the shallow shelf.
  for (const y of [9.2, 10.4, 11.6]) b.place('brick-1x2', 'trans-cyan', 4, y, -34)
  b.place('plate-1x2', 'lego-47', 4, 12.8, -34)
  b.place('slope-1x2', 'trans-cyan', 3, 9.2, -34, 1)
  b.place('round-1x1-plate', 'white', 4, 9.2, -33)
  b.place('plate-1x2', 'trans-cyan', 5, 9.2, -33)
  b.place('slope-cheese-1x1', 'white', 6, 9.6, -33, 1)
  b.place('slope-2x2x3', 'gray', 7, 9.2, -34, 1)
  b.place('slope-2x2', 'green', 9, 9.2, -34, 3)
  b.place('plate-2x4', 'gray', 5, .4, -34, 1)
  b.place('plate-1x4', 'tan', 4, .4, -33, 1)
  // Two staggered streams; the split at x=5…9
  // is a real opening, not a transparent brick with disabled collision.
  for (let layer = 0; layer < 7; layer++) {
    const y = .4 + layer * 1.2
    b.place('brick-1x2', layer === 0 ? 'cyan' : 'trans-cyan', 3, y, -34)
    b.place('brick-1x1', layer < 2 || layer === 6 ? 'cyan' : 'trans-cyan', 9, y, -33)
    b.place('brick-1x1', layer < 2 ? 'gray' : 'cyan', 2, y, -34)
  }
  b.place('brick-1x1', 'cyan', 5, 7.6, -34)
  b.place('brick-1x1', 'trans-cyan', 4, .8, -33)
  b.place('slope-cheese-1x1', 'white', 4, 2, -33, 2)
  b.place('slope-cheese-1x1', 'trans-cyan', 9, .8, -32, 2)
  b.place('slope-cheese-1x1', 'white', 8, .4, -33, 2)
  b.place('plate-2x10', 'gray', 2, 8.8, -34)
  b.place('slope-1x2', 'green', 2, 9.2, -34, 1)
  b.place('plate-1x2', 'white', 2, .4, -33)
  b.place('round-1x1-plate', 'white', 3, .8, -33)
  b.place('slope-1x2', 'cyan', 2, .8, -33, 1)
  b.place('round-1x1-plate', 'white', 9, .4, -32)
  b.place('plate-1x2', 'trans-cyan', 2, .4, -32)
  b.place('round-1x1-plate', 'trans-cyan', 8, .4, -32)
  b.place('round-1x1-plate', 'white', 3, .4, -31)
  // Low shelves outside the walk give the waterfall a rooted, tapering
  // bank instead of a timber-frame silhouette.
  b.place('brick-2x4', 'lego-28', 2, .4, -30, 1)
  b.place('brick-2x2', 'gray', 2, 1.6, -30)
  b.place('slope-2x2', 'lego-72', 2, 1.6, -28, 2)
  b.place('slope-2x2x3', 'gray', 2, 2.8, -30, 1)
  b.place('brick-2x2', 'gray', 18, .4, -26)
  b.place('slope-2x2', 'green', 18, 1.6, -26, 3)
  b.place('plate-1x2', 'green', 16, .4, -25)
  b.place('round-1x1-plate', 'pink', 17, .8, -25)
}

export function openHuaguoWaterCurtain(rim: PlacedBrick[]) {
  const b = new ArchitectureBuilder('xy-huaguo-cave')
  hollowGallery(b)
  cascade(b)
  // Peel only the upper ridge. The two streams stand on their own and
  // the lip stops short of both teleport positions, even with cutaway padding.
  const roof = new ArchitectureBuilder('xy-huaguo-cave-roof')
  highSpring(roof)
  const bricks = [
    ...rim.filter(({ brickId, pose: { zStud: z } }) => {
      if (z === -34 && brickId === 'hogwarts-ldraw-3062b') return false
      return z >= -34
    }),
    ...b.bricks, ...roof.bricks,
  ]
  return { bricks, roofBrickIds: roof.bricks.map(p => p.id) }
}
