import { ARCH_PLATE_H as P, ArchitectureBuilder, slopeFacingRotation } from '../lib/brickArchitecture'

export const TROY_SLIPWAY = {
  id: 'struct-troy-shore',
  nameZh: '特洛伊海岸', nameEn: 'Shore of Troy',
  descriptionZh: '穿过残破城门，在沙滩与船员会合。沿西侧栈桥登上白帆黑船，从金色船首眺望下一座岛。',
  descriptionEn: 'Muster on the sand beneath the broken gate. A western gangway leads to the white-sailed galley and its gilded prow facing the next island.',
  bounds: { minX: -60, maxX: -36, minZ: -45, maxZ: -13 },
} as const

/** An optional walk before the first conversation. Keep the original crew
 * together on the sand and the later, separate Black Ship stage untouched. */
export const ODYSSEY_TROY_ROUTE = [
  { id: 'muster', x: -46, y: P, z: -32, nameZh: '整军海滩', nameEn: 'Mustering beach' },
  { id: 'ruins', x: -46, y: P, z: -38, nameZh: '残垣', nameEn: 'Ruined wall' },
  { id: 'troy-gate', x: -52, y: P, z: -38, nameZh: '特洛伊城门', nameEn: 'Gate of Troy' },
  { id: 'slipway', x: -52, y: P, z: -32, nameZh: '船坞小径', nameEn: 'Slipway path' },
  { id: 'quay', x: -52, y: P, z: -26, nameZh: '登船栈桥', nameEn: 'Gangway' },
  { id: 'board', x: -52, y: 2, z: -20, nameZh: '白帆下', nameEn: 'Under the sail' },
  { id: 'prow', x: -42, y: 2, z: -20, nameZh: '金色船首', nameEn: 'Gilded prow' },
] as const

/** The shoreline turns down both sides of two four-stud gangways.
 * The gunwales finish the walk boundary, not a blue wall around the water. */
function beach(b: ArchitectureBuilder) {
  for (const x of [-60, -52, -44]) b.place('plate-8x16', 'tan', x, 0, -45, 1)
  for (const x of [-60, -48]) b.place('plate-4x4', 'tan', x, 0, -29)
  for (const x of [-56, -49]) b.place('plate-1x4', 'tan', x, 0, -29, 1)
  b.place('plate-4x8', 'tan', -44, 0, -29)
  for (const z of [-29, -27]) b.place('plate-2x6', 'brown', -55, 0, z)
  for (const x of [-55, -50]) {
    b.place('tile-1x2', 'gray', x, P, -35, 1)
    b.place('tile-1x2', 'gray', x, P, -33, 1)
    b.place('tile-1x4', 'gray', x, P, -30, 1)
  }
  for (const x of [-60, -48]) {
    b.place('plate-6x12', 'cyan', x, 0, -25)
    b.place('plate-6x12', 'blue', x, 0, -19)
  }
  for (const y of [P, 1.6]) {
    const stone = y === P ? 'lego-72' : 'lego-19'
    for (const x of [-60, -37]) {
      b.place('hogwarts-ldraw-6112', y === P ? 'lego-72' : 'lego-70', x, y, -45, 1)
      b.place('hogwarts-ldraw-3008', stone, x, y, -33, 1)
    }
    b.place('hogwarts-ldraw-6112', 'lego-72', -59, y, -45)
    b.place('hogwarts-ldraw-6111', 'lego-19', -47, y, -45)
    b.place('brick-1x4', stone, -59, y, -26)
    b.place('brick-1x2', stone, -49, y, -26)
    b.place('brick-1x4', stone, -41, y, -26)
  }
  for (const x of [-55, -50, -47, -42]) {
    for (const y of [P, 1.6, 2.8]) b.place('brick-1x3', 'brown', x, y, -26, 1)
    if (x < -47) {
      b.place('brick-round-1x1', 'black', x, 4, -26)
      b.place('round-1x1-plate', 'pearl-gold', x, 5.2, -26)
    }
  }
  // A separate east return gives a direct line back to the waiting crew.
  for (const x of [-54, -46]) {
    b.place('plate-2x4', 'brown', x, P, -25)
    b.place('plate-1x4', 'brown', x, P, -23)
    b.place('plate-2x4', 'brown', x, .8, -24)
    b.place('plate-1x4', 'tan', x, 1.2, -23)
  }
  for (const [x, z] of [[-59, -24], [-39, -24], [-57, -15], [-48, -16], [-40, -14]]) {
    b.place('plate-1x3', z < -19 ? 'blue' : 'cyan', x, P, z)
    b.place('tile-1x2', 'white', x, .8, z)
  }
}

/** A pair of twelve-stud arches on the surviving piers. The western watch
 * tower still has its slit windows; the eastern return has fallen away. */
function ramparts(b: ArchitectureBuilder) {
  for (const y of [P, 1.6, 2.8, 4, 5.2]) {
    const stone = y === P ? 'gray' : y === 4 ? 'brown' : 'tan'
    b.place('brick-2x3', stone, -59, y, -39)
    b.place('brick-2x2', stone, -56, y, -39)
    b.place('brick-2x4', stone, -44, y, -39)
  }
  for (const x of [-59, -56, -41]) b.place('hogwarts-ldraw-60808', 'lego-19', x, P, -43, 1)
  b.place('hogwarts-ldraw-60808', 'lego-19', -59, P, -44)
  for (const y of [6.4, 7.6, 8.8]) {
    const stone = y === 8.8 ? 'gray' : 'tan'
    b.place('brick-2x4', stone, -59, y, -39)
    b.place('brick-2x3', stone, -43, y, -39)
    b.place('brick-1x4', stone, -59, y, -44)
    for (const x of [-59, -56]) b.place('brick-1x4', stone, x, y, -43, 1)
  }
  for (const z of [-39, -38]) b.place('hogwarts-ldraw-18838', 'lego-71', -55, 6.4, z)
  b.place('hogwarts-ldraw-2445', 'lego-72', -55, 10, -39)
  b.place('plate-4x8', 'lego-72', -59, 10, -44, 1)
  b.place('plate-2x3', 'lego-72', -43, 10, -39)

  // Broken coping diminishes from left to right instead of a symmetrical roofline.
  b.place('brick-2x8', 'tan', -59, 10.4, -39)
  b.place('brick-2x4', 'tan', -59, 10.4, -44)
  for (const x of [-59, -56]) b.place('brick-1x3', 'tan', x, 10.4, -42, 1)
  for (const x of [-59, -56]) b.place('hogwarts-ldraw-22886', 'lego-19', x, 11.6, -41, 1)
  for (const z of [-42, -39]) {
    for (const y of [11.6, 12.8, 14]) b.place('brick-1x4', 'tan', -59, y, z)
  }
  b.place('plate-4x4', 'gray', -59, 15.2, -42)
  b.place('brick-2x2', 'tan', -59, 15.6, -42)
  b.place('slope-2x2', 'tan', -57, 15.6, -40, slopeFacingRotation['+x'])
  b.place('brick-2x2', 'tan', -55, 11.6, -39)
  b.place('slope-2x2', 'tan', -53, 11.6, -39, slopeFacingRotation['+x'])
  b.place('slope-2x2', 'tan', -51, 10.4, -39, slopeFacingRotation['+x'])
  b.place('slope-2x2', 'gray', -44, 10.4, -39, slopeFacingRotation['-x'])
  b.place('brick-2x2', 'tan', -42, 10.4, -39)
  for (const y of [P, 1.6, 2.8]) b.place('brick-2x3', y === P ? 'gray' : 'tan', -40, y, -43)
  b.place('slope-2x2', 'gray', -40, 4, -43, slopeFacingRotation['+x'])
  b.place('brick-2x3', 'lego-72', -58, P, -35)
  b.place('brick-2x2', 'black', -58, 1.6, -35)
  b.place('brick-round-1x1', 'trans-orange', -57, 2.8, -34)
  b.place('cone-1x1-stop', 'trans-yellow', -57, 4, -34)
  b.place('slope-2x2', 'gray', -57, P, -33, slopeFacingRotation['+z'])
}

/** Open deck faces east. A rising stern and a long bronze-tipped beak
 * distinguish the hull from the rectangular Black Ship gameplay stage. */
function galley(b: ArchitectureBuilder) {
  for (const x of [-56, -48]) {
    for (const z of [-22, -20]) b.place('brick-2x8', 'black', x, P, z)
    for (const z of [-22, -20]) b.place('plate-2x8', 'brown', x, 1.6, z)
  }
  for (const y of [P, 1.6, 2.8]) {
    const timber = y === 1.6 ? 'brown' : 'black'
    for (const x of [-57, -40]) b.place('brick-1x4', timber, x, y, -22, 1)
    b.place('brick-1x2', timber, -56, y, -23)
    b.place('brick-1x4', timber, -50, y, -23)
    b.place('brick-1x2', timber, -42, y, -23)
    if (y > P) {
      for (const x of [-56, -50]) b.place('brick-1x6', timber, x, y, -18)
      b.place('brick-1x4', timber, -44, y, -18)
    }
  }
  // Oars are captured between the two black strakes at the waterline.
  for (const y of [P, 1.2]) {
    for (const x of [-56, -48]) b.place('plate-1x8', 'black', x, y, -18)
  }
  b.place('plate-1x1', 'black', -56, .8, -18)
  for (const x of [-55, -52, -49, -46, -43]) {
    b.place('plate-1x4', 'tan', x, .8, -18, 1)
    b.place('tile-1x2', 'lego-70', x, 1.2, -16, 1)
    b.place('plate-1x2', 'black', x + 1, .8, -18)
  }
  for (const x of [-58, -40]) b.place('brick-2x4', 'black', x, 4, -22, 1)
  b.place('brick-2x3', 'brown', -59, 5.2, -21)
  b.place('brick-2x2', 'black', -59, 6.4, -21)
  b.place('brick-2x3', 'black', -59, 7.6, -21)
  b.place('slope-2x2', 'tan', -58, 8.8, -21, slopeFacingRotation['+x'])
  for (const z of [-22, -19]) {
    b.place('slope-1x2', 'black', -58, 5.2, z)
    b.place('brick-1x2', 'tan', -40, 5.2, z)
  }
  b.place('brick-2x3', 'black', -40, 5.2, -21)
  b.place('plate-2x4', 'tan', -40, 6.4, -21)
  b.place('slope-2x2', 'black', -40, 6.8, -21, slopeFacingRotation['+x'])
  b.place('slope-2x2', 'yellow', -38, 6.8, -21, slopeFacingRotation['+x'])
}

/** The mast is offset to the seaward rail and west of the assembly.
 * A blue lozenge around a gold sun is visible from the opening camera. */
function sail(b: ArchitectureBuilder) {
  for (const y of [4, 5.2, 6.4, 7.6, 8.8]) b.place('brick-round-1x1', 'brown', -52, y, -18)
  b.place('plate-1x10', 'brown', -56, 10, -18)
  for (const y of [10.4, 16.4]) {
    for (const x of [-55, -51]) b.place('brick-2x4', 'white', x, y, -18)
  }
  for (const y of [11.6, 15.2]) {
    for (const x of [-55, -50]) b.place('brick-1x3', 'white', x, y, -17)
    b.place('brick-1x2', 'blue', -52, y, -17)
  }
  for (const y of [12.8, 14]) {
    for (const x of [-55, -49]) b.place('brick-1x2', 'white', x, y, -17)
    for (const x of [-53, -50]) b.place('brick-1x1', 'blue', x, y, -17)
    b.place('brick-1x2', 'yellow', -52, y, -17)
  }
  b.place('plate-1x10', 'brown', -56, 17.6, -18)
  b.place('brick-round-1x1', 'brown', -52, 18, -18)
  b.place('plate-1x4', 'red', -55, 19.2, -18)
  b.place('round-1x1-plate', 'pearl-gold', -52, 19.6, -18)
}

export function buildTroySlipway() {
  const b = new ArchitectureBuilder('od-troy-slip')
  beach(b)
  ramparts(b)
  galley(b)
  sail(b)
  return b.bricks
}
