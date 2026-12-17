import { ARCH_BRICK_H as H, ARCH_PLATE_H as P, ArchitectureBuilder, slopeFacingRotation } from '../lib/brickArchitecture'

export const AEOLIA = {
  id: 'struct-aeolia',
  nameZh: '风神岛', nameEn: 'Island of Aeolia',
  descriptionZh: '从南栈桥穿过青铜风门，走进天井下的风袋王厅。西阶绕上临海的潮汐风琴台，从另一侧返回王厅；东阶通往白色风标下的望海台。',
  descriptionEn: 'Pass through the bronze wind gate to the open lantern above the Hall of Winds. Loop past the tide organ on the western balcony, or take the eastern stair to the lookout beneath the white pennant.',
  bounds: { minX: 2, maxX: 24, minZ: -44, maxZ: -14 },
} as const

/** The scripted party still arrives in the audience chamber. The inspection
 * walk includes the western organ loop before climbing to the east light. */
export const ODYSSEY_AEOLIA_ROUTE = [
  { id: 'bronze-quay', x: 13, y: P, z: -16, nameZh: '青铜栈桥', nameEn: 'Bronze quay' },
  { id: 'wind-gate', x: 13, y: P, z: -25, nameZh: '迎风门', nameEn: 'Wind gate' },
  { id: 'court', x: 13, y: P, z: -30, nameZh: '南廊', nameEn: 'South portico' },
  { id: 'aeolus', x: 13, y: P, z: -34, nameZh: '风神王座前', nameEn: 'Before Aeolus' },
  { id: 'audience', x: 10, y: P, z: -34, nameZh: '四风天井', nameEn: 'Court of the four winds' },
  { id: 'landfall', x: 10, y: P, z: -36, nameZh: '风袋王厅', nameEn: 'Hall of the wind-bag' },
  { id: 'inner-colonnade', x: 10, y: P, z: -30, nameZh: '西柱廊', nameEn: 'West colonnade' },
  { id: 'return', x: 13, y: P, z: -30, nameZh: '折返南廊', nameEn: 'Back to the portico' },
  { id: 'stair-turn', x: 13, y: P, z: -22, nameZh: '东阶岔口', nameEn: 'East turn' },
  { id: 'organ-balcony', x: 6, y: 3.2, z: -22, nameZh: '西阶海台', nameEn: 'West balcony' },
  { id: 'tide-organ', x: 6, y: 3.2, z: -27, nameZh: '潮汐风琴', nameEn: 'Tide organ' },
  { id: 'organ-return', x: 13, y: P, z: -27, nameZh: '风门内阶', nameEn: 'Inner stair' },
  { id: 'gate-exit', x: 13, y: P, z: -22, nameZh: '折返东阶', nameEn: 'Return to east stair' },
  { id: 'stair-foot', x: 20, y: P, z: -22, nameZh: '望海长阶', nameEn: 'Lookout stair' },
  { id: 'upper-gallery', x: 20, y: 6.8, z: -34, nameZh: '上层风廊', nameEn: 'High gallery' },
  { id: 'wind-lookout', x: 20, y: 6.8, z: -40, nameZh: '白帆望海台', nameEn: 'Pennant lookout' },
] as const

/** The western rock shelf and the southern pier step back around the
 * archipelago's original patch of water at x=4..8, z=-25..-23. */
function breakwater(b: ArchitectureBuilder) {
  for (const z of [-44, -36]) {
    b.place('plate-4x8', 'gray', 2, 0, z, 1)
    b.place('plate-8x16', 'tan', 6, 0, z)
    b.place('plate-2x8', 'lego-28', 22, 0, z, 1)
    b.place('hogwarts-ldraw-38317', 'lego-72', 2, P, z + 2, 3)
  }
  b.place('plate-8x16', 'tan', 8, 0, -28)
  for (let z = -20; z < -14; z++) b.place('plate-1x6', z % 2 ? 'brown' : 'lego-70', 10, 0, z)
  // Short overlapping crests carry the pennant's westerly motion down
  // to the two inlets. Their footprints stop at the old harbour markers.
  b.place('plate-1x4', 'blue', 4, 0, -28)
  b.place('plate-2x4', 'cyan', 4, 0, -27)
  b.place('plate-4x6', 'blue', 4, 0, -23, 1)
  b.place('plate-2x6', 'cyan', 8, 0, -20, 1)
  b.place('plate-4x6', 'blue', 16, 0, -20)
  b.place('plate-2x2', 'cyan', 22, 0, -20)
  b.place('plate-2x4', 'cyan', 16, 0, -16)
  for (const [x, z, r] of [[6, -28, 1], [7, -19, 0], [21, -19, 0], [18, -17, 1]] as const) {
    b.place('tile-1x2', 'trans-cyan', x, P, z, r)
  }
  for (const [x, z] of [[4, -22], [5, -18], [17, -19]]) {
    b.place('plate-1x3', 'trans-cyan', x, P, z)
    b.place('tile-1x2', 'white', x, .8, z)
  }
  for (const y of [P, 1.6]) {
    const metal = y === P ? 'lego-72' : 'lego-70'
    b.place('hogwarts-ldraw-6112', metal, 4, y, -43, 1)
    b.place('brick-1x2', 'lego-28', 4, y, -44)
    b.place('brick-1x2', 'lego-28', 4, y, -31, 1)
    if (y === P) {
      // Turn the bottom course into the surf to lock the sea plates in.
      b.place('brick-1x2', 'lego-28', 4, y, -29, 1)
      b.place('brick-1x4', 'lego-28', 5, y, -29)
      b.place('brick-1x6', metal, 8, y, -28, 1)
      b.place('brick-1x1', 'lego-28', 8, y, -22)
      b.place('brick-1x3', metal, 6, y, -21)
      b.place('brick-1x2', 'lego-28', 23, y, -21, 1)
    } else {
      b.place('brick-1x4', 'lego-28', 4, y, -29)
      b.place('brick-1x1', 'lego-28', 8, y, -29)
      b.place('hogwarts-ldraw-3008', metal, 8, y, -28, 1)
      b.place('brick-1x1', 'lego-28', 23, y, -21)
    }
    b.place('hogwarts-ldraw-6112', metal, 23, y, -33, 1)
    b.place('brick-1x2', 'lego-28', 9, y, -21)
    b.place('hogwarts-ldraw-3008', metal, 15, y, -21)
    for (const x of [10, 15]) b.place('brick-1x6', metal, x, y, -20, 1)
    b.place('brick-1x4', 'lego-28', 11, y, -15)
  }
  for (const x of [10, 15]) {
    // Bind the timber landing to the stone quay across the seam at z=-20.
    b.place('plate-1x6', 'lego-28', x, 2.8, -21, 1)
    b.place('brick-round-1x1', 'brown', x, 2.8, -15)
    b.place('round-1x1-plate', 'pearl-gold', x, 4, -15)
  }

  // Four unequal fluted pipes rise out of the rock on the windward edge.
  // Leave the axle holes open at the bell mouths.
  for (const [z, courses] of [[-44, 3], [-38, 6], [-36, 4], [-30, 2]]) {
    b.place('brick-2x2', 'lego-28', 2, P, z)
    for (let layer = 1; layer < courses; layer++) {
      b.place('brick-round-2x2-axle-grille', 'lego-308', 2, P + H * layer, z)
    }
    const rim = P + H * courses
    b.place('plate-round-2x2-axle', 'tan', 2, rim, z)
    b.place('brick-round-2x2-axle', 'trans-cyan', 2, rim + P, z)
    b.place('plate-round-2x2-axle', 'tan', 2, rim + P + H, z)
  }
}

/** A low gate and high inner pillars leave a continuous line of sight from
 * the pier to the gold-bound bag on the north dais. */
function court(b: ArchitectureBuilder) {
  for (const x of [9, 15]) {
    for (const y of [P, 1.6, 2.8, 4, 5.2]) {
      b.place('brick-2x2', y === 2.8 ? 'trans-cyan' : 'lego-28', x, y, -26)
    }
  }
  b.place('hogwarts-ldraw-3008', 'lego-70', 9, 6.4, -26)
  b.place('hogwarts-ldraw-92950', 'lego-19', 10, 6.4, -25)
  for (const x of [9, 16]) {
    b.place('brick-round-1x1', 'trans-orange', x, 6.4, -25)
    b.place('cone-1x1-stop', 'lego-297', x, 7.6, -25)
  }
  for (const x of [11, 14]) {
    for (const z of [-30, -28, -26]) b.place('tile-1x2', z === -26 ? 'lego-297' : 'lego-28', x, P, z, 1)
  }

  for (const x of [6, 10, 14]) b.place('hogwarts-ldraw-60808', 'lego-19', x, P, -44)
  for (const x of [5, 15]) {
    for (const z of [-42, -37, -32]) {
      b.place('brick-2x2', 'lego-28', x, P, z)
      for (const y of [1.6, 2.8, 4]) b.place('brick-round-2x2-axle-grille', 'white', x, y, z)
      b.place('brick-2x2', 'tan', x, 5.2, z)
    }
    b.place('plate-2x8', 'lego-28', x, 6.4, -40, 1)
  }
  for (const x of [5, 11]) {
    b.place('plate-2x6', 'lego-28', x, 6.4, -44)
    for (const z of [-42, -32]) b.place('plate-2x6', 'lego-28', x, 6.4, z)
  }
  // Members of the arriving party spread out around (10,-36), away from
  // the raised table. Their standing floor and Aeolus's share one level.
  for (const x of [8, 11]) b.place('brick-2x3', 'brown', x, P, -42)
  b.place('plate-2x6', 'lego-28', 8, 1.6, -42)
  for (const x of [8, 13]) b.place('hogwarts-ldraw-2343', 'lego-297', x, 2, -41)
  b.place('brick-round-2x2-axle-grille', 'lego-308', 10, 2, -42)
  b.place('plate-round-2x2-axle', 'tan', 10, 3.2, -42)
  b.place('tile-1x2', 'lego-297', 10, 3.6, -41)
}

/** Two interlocked, hollow rings. Light passes through the roof rather
 * than ending at a decorative skylight sitting on a solid slab. */
function windLantern(b: ArchitectureBuilder) {
  const roof = { tag: 'roof' } as const
  for (const z of [-43, -33]) {
    b.place('plate-4x8', 'lego-28', 4, 6.8, z, 0, roof)
    b.place('plate-4x6', 'lego-28', 12, 6.8, z, 0, roof)
  }
  for (const x of [4, 14]) b.place('plate-4x6', 'lego-28', x, 6.8, -39, 1, roof)

  const slate = 'lego-72'
  for (const [z, face] of [[-43, '-z'], [-31, '+z']] as const) {
    for (const x of [4, 8, 12]) b.place('slope-2x4', slate, x, 7.2, z, slopeFacingRotation[face], roof)
    b.place('slope-2x2', slate, 16, 7.2, z, slopeFacingRotation[face], roof)
  }
  for (const [x, face] of [[4, '-x'], [16, '+x']] as const) {
    for (const z of [-41, -37]) b.place('slope-2x4', slate, x, 7.2, z, slopeFacingRotation[face], roof)
    b.place('slope-2x2', slate, x, 7.2, -33, slopeFacingRotation[face], roof)
  }
  for (const z of [-41, -33]) {
    for (const x of [6, 10]) b.place('brick-2x4', 'lego-28', x, 7.2, z, 0, roof)
    b.place('brick-2x2', 'lego-28', 14, 7.2, z, 0, roof)
    b.place('plate-2x10', 'lego-19', 6, 8.4, z, 0, roof)
    b.place('plate-2x10', 'lego-19', 6, 11.2, z, 0, roof)
    b.place('plate-2x6', 'lego-28', 8, 11.6, z, 0, roof)
  }
  for (const x of [6, 14]) {
    b.place('brick-2x4', 'lego-28', x, 7.2, -39, 1, roof)
    b.place('brick-2x2', 'lego-28', x, 7.2, -35, 0, roof)
    for (const z of [-41, -33]) {
      b.place('brick-2x2', 'lego-28', x, 8.8, z, 0, roof)
      b.place('brick-2x2', 'trans-cyan', x, 10, z, 0, roof)
    }
    b.place('plate-2x6', 'lego-19', x, 8.4, -39, 1, roof)
    b.place('plate-2x6', 'lego-28', x, 11.2, -39, 1, roof)
    b.place('plate-2x10', 'lego-19', x, 11.6, -41, 1, roof)
  }
  // Each vane turns into the following one, leaving a six-stud shaft.
  for (const [x, z, facing] of [[6, -41, '-z'], [14, -41, '+x'], [12, -33, '+z'], [6, -35, '-x']] as const) {
    b.place('slope-2x4', slate, x, 12, z, slopeFacingRotation[facing], roof)
  }
  for (const [x, z, rot] of [[10, -41, 0], [14, -37, 1], [8, -33, 0], [6, -39, 1]] as const) {
    b.place('brick-2x4', 'white', x, 12, z, rot, roof)
    b.place('plate-2x4', 'lego-330', x, 13.2, z, rot, roof)
  }
}

/** The upper floor is permanent: the stair, landing and lookout can never
 * disappear with the audience-hall cutaway. */
function lookout(b: ArchitectureBuilder) {
  b.place('hogwarts-ldraw-59349', 'lego-19', 18, P, -44)
  for (const x of [18, 23]) {
    b.place('hogwarts-ldraw-59349', 'lego-19', x, P, -43, 1)
    b.place('hogwarts-ldraw-60808', 'lego-19', x, P, -37, 1)
  }
  b.place('hogwarts-ldraw-60808', 'lego-19', 19, P, -34)
  for (let step = 0; step < 5; step++) {
    for (let layer = 0; layer <= step; layer++) {
      b.place('brick-2x4', layer === step ? 'white' : 'lego-28', 18, P + H * layer, -25 - step * 2)
    }
    // On the seaward side, an extra course keeps the high treads above
    // the cliffs from opening directly onto the water.
    for (let layer = 0; layer <= step + 1; layer++) {
      b.place('brick-1x2', 'lego-28', 22, P + H * layer, -25 - step * 2, 1)
    }
    b.place('tile-1x2', 'lego-297', 22, P + H * (step + 2), -25 - step * 2, 1)
  }
  b.place('plate-4x10', 'lego-19', 18, 6.4, -43, 1)
  b.place('plate-2x10', 'lego-19', 22, 6.4, -43, 1)
  b.place('plate-1x6', 'lego-28', 18, 6.4, -44)
  for (const y of [6.8, 8]) {
    b.place('brick-1x6', 'lego-70', 18, y, -44)
    for (const x of [18, 23]) {
      b.place('brick-1x3', 'lego-330', x, y, -42, 1)
      b.place('brick-1x4', 'lego-28', x, y, -38, 1)
      b.place('brick-1x1', 'lego-28', x, y, -34)
    }
  }
  for (const x of [18, 23]) {
    for (const z of [-43, -39]) b.place('hogwarts-ldraw-2453b', 'lego-19', x, 6.8, z)
  }
  b.place('plate-4x6', 'lego-28', 18, 12.8, -44)
  b.place('plate-2x6', 'lego-28', 18, 12.8, -40)
  for (const z of [-44, -40]) {
    for (const x of [18, 20, 22]) b.place('slope-2x2', 'lego-72', x, 13.2, z, z === -44 ? 0 : 2)
  }
  for (const x of [18, 22]) b.place('slope-2x2', 'lego-72', x, 13.2, -42, x === 18 ? 3 : 1)
  b.place('brick-2x2', 'lego-28', 20, 13.2, -42)
  b.place('brick-round-2x2-axle', 'trans-cyan', 20, 14.4, -42)
  b.place('plate-2x4', 'white', 19, 15.6, -42)
  // A pair of white streamers with a split end, both trailing west.
  b.place('plate-1x8', 'white', 16, 16, -42)
  b.place('plate-1x6', 'white', 17, 16, -41)
  b.place('brick-1x4', 'trans-cyan', 17, 16.4, -42)
  b.place('brick-1x1', 'lego-28', 21, 16.4, -42)
  b.place('plate-1x6', 'white', 16, 17.6, -42)
  b.place('cone-1x1-stop', 'lego-297', 21, 18, -42)
}

/** A second way through the wind gate. The salt-water pipes are tuned
 * in ascending thirds along the edge of the rock shelf. Leave the
 * original surf tiles visible under the cantilever; two short piers carry the deck
 * independently of the bag-hall cutaway. */
function tideOrgan(b: ArchitectureBuilder) {
  // From either side of the gate, two limestone treads reach the same
  // continuous six-stud balcony. Both routes clear the lamp above.
  for (const z of [-28, -24]) {
    const tread = z === -28 ? 'brick-1x2' : 'brick-1x3'
    b.place(tread, 'white', 10, P, z, 1)
    b.place(tread, 'tan', 9, P, z, 1)
    b.place(tread, 'white', 9, 1.6, z, 1)
  }
  for (const y of [P, 1.6]) {
    b.place('brick-2x2', 'lego-28', 4, y, -27)
    b.place('brick-1x2', 'lego-28', 4, y, -23)
  }
  b.place('plate-6x8', 'tan', 3, 2.8, -28, 1)
  b.place('plate-1x4', 'tan', 4, 2.8, -29)
  for (const y of [3.2, 4.4]) {
    b.place('brick-1x4', 'lego-28', 4, y, -29)
    for (const x of [3, 6, 7, 10]) b.place('brick-1x1', y === 3.2 ? 'lego-28' : 'white', x, y, -21)
  }
  b.place('plate-1x4', 'white', 4, 5.6, -29)
  b.place('plate-1x8', 'tan', 3, 5.6, -21)
  for (const x of [3, 10]) {
    b.place('round-1x1-plate', 'pearl-gold', x, 6, -21)
    b.place('cone-1x1-stop', 'lego-297', x, 6.4, -21)
  }

  // The blind side of the wind gate becomes a two-sided brass screen.
  for (const y of [3.2, 4.4]) b.place('brick-1x2', 'lego-28', 8, y, -26, 1)
  b.place('tile-1x2', 'lego-297', 8, 5.6, -26, 1)
  for (const [z, courses] of [[-27, 8], [-25, 6], [-23, 4]]) {
    b.place('brick-2x2', 'lego-28', 3, 3.2, z)
    for (let i = 1; i < courses; ++i) {
      b.place('brick-round-2x2-axle-grille', i === 2 ? 'white' : 'lego-308', 3, 3.2 + H * i, z)
    }
    const rim = 3.2 + H * courses
    b.place('plate-round-2x2-axle', 'tan', 3, rim, z)
    b.place('brick-round-2x2-axle', 'trans-cyan', 3, rim + P, z)
    b.place('plate-round-2x2-axle', 'white', 3, rim + P + H, z)
  }
}

export function buildAeolia() {
  const b = new ArchitectureBuilder('od-aeolia')
  breakwater(b)
  court(b)
  windLantern(b)
  lookout(b)
  tideOrgan(b)
  return { bricks: b.bricks, roofBrickIds: b.getRoofBrickIds() }
}
