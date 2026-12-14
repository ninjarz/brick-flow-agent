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
    b.place('hogwarts-ldraw-2456', 'lego-71', x, 4.8, -34, 1)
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
  for (const y of [6, 7.2]) b.place('hogwarts-ldraw-2456', y === 6 ? 'lego-72' : 'lego-71', 20, y, -34, 1)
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

/** Keep the peaks and upper bridge untouched; open a dry pocket in the
 * cliff, facing the pool rather than the exterior of the story enclave. */
export function openHuaguoWaterCurtain(rim: PlacedBrick[]) {
  const b = new ArchitectureBuilder('xy-huaguo-cave')
  const rock = ['lego-72', 'gray', 'lego-72', 'gray', 'lego-72', 'gray'] as const
  for (const [layer, color] of rock.entries()) {
    const y = layer * 1.2
    const edge = layer % 2 === 0 ? 12 : 14
    // Move the cavity's blind wall to the rear edge; alternate the seams.
    const joints = layer % 2 === 0 ? [0, 4, 8, 12] : [0, 2, 6, 10, 14]
    for (let i = 0; i + 1 < joints.length; i++) {
      const x = joints[i]
      b.place(joints[i + 1] - x === 2 ? 'brick-1x2' : 'brick-1x4', color, x, y, -38)
    }
    // The 2×2 mould has no LDraw 72. Use its basalt grey throughout instead
    // of falling back to the first catalogue colour (bright red).
    b.place('brick-2x2', 'gray', 0, y, -37, 0)
    b.place('brick-1x2', color, 0, y, -35)
    // Keep three studs of bearing under the centre peak and weave between
    // the retained eastern cliff stones rather than removing the ridge.
    b.place('brick-2x2', 'gray', 10, y, -37)
    b.place('brick-1x2', color, 10, y, -35)
    if (edge === 14) {
      b.place('brick-2x2', 'gray', 12, y, -37)
      b.place('brick-1x2', color, 12, y, -35)
    }
  }
  // Slate ledges sit at the same grade as the rest of the landing yard.
  b.place('plate-2x8', 'gray', 2, 0, -37)
  b.place('plate-1x4', 'gray', 2, 0, -35)
  b.place('plate-1x4', 'gray', 6, 0, -35)
  b.place('plate-2x4', 'gray', 5, .4, -34, 1)
  b.place('plate-1x4', 'tan', 4, .4, -33, 1)
  // Two staggered streams; the split at x=5…9
  // is a real opening, not a transparent brick with disabled collision.
  for (const x of [3, 4, 9]) {
    const z = x === 9 ? -33 : -34
    for (let layer = 0; layer < 7; layer++) {
      b.place('hogwarts-ldraw-3062b', 'lego-47', x, .4 + layer * 1.2, z)
    }
  }
  b.place('plate-2x8', 'cyan', 3, 8.8, -34)
  b.place('plate-1x2', 'white', 2, .4, -33)
  b.place('round-1x1-plate', 'white', 9, .4, -32)
  b.place('plate-1x2', 'trans-cyan', 2, .4, -32)
  b.place('round-1x1-plate', 'trans-cyan', 8, .4, -32)
  b.place('round-1x1-plate', 'white', 3, .4, -31)
  return [
    ...rim.filter(({ brickId, pose: { xStud: x, yStud: y, zStud: z } }) => {
      if (z === -34 && brickId === 'hogwarts-ldraw-3062b') return false
      if (y >= 7.2 || (z !== -38 && z !== -36)) return true
      const edge = Math.round(y / 1.2) % 2 === 0 ? 12 : 14
      return x >= edge
    }),
    ...b.bricks,
  ]
}
