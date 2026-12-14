import { ARCH_BRICK_H as H, ARCH_PLATE_H as P, ArchitectureBuilder, slopeFacingRotation } from '../lib/brickArchitecture'

export const CIRCE_PALACE = {
  id: 'struct-aeaea',
  nameZh: '喀耳刻岛', nameEn: 'Island of Aeaea',
  descriptionZh: '从木码头向南入橡树林寻白花魔草，再向东穿过石柱廊进入药室。绕过猪圈，沿东阶登上海景露台。',
  descriptionEn: 'Go south from the pier to find white moly in the oak grove. Turn east through the colonnade into the potion room. Beyond the sty, climb the eastern stair to the sea terrace.',
  bounds: { minX: 26, maxX: 62, minZ: -43, maxZ: -15 },
} as const

/** The ground-level gallery and upper terrace are separate walkable layers.
 * Pin both, so an automatic route check cannot pass by walking under the deck. */
export const ODYSSEY_CIRCE_ROUTE = [
  { id: 'aeaea-pier', x: 36, y: P, z: -38, nameZh: '魔岛码头', nameEn: 'Aeaea pier' },
  { id: 'oak-path', x: 36, z: -27, nameZh: '橡树小径', nameEn: 'Oak path' },
  { id: 'moly', x: 37, y: P, z: -27, nameZh: '白花魔草', nameEn: 'White moly' },
  { id: 'forecourt', x: 42, z: -27, nameZh: '林间岔路', nameEn: 'Grove fork' },
  { id: 'palace-turn', x: 42, z: -35, nameZh: '石庭', nameEn: 'Stone court' },
  { id: 'portico', x: 44, z: -35, nameZh: '四柱门廊', nameEn: 'Tetrastyle portico' },
  { id: 'circe', x: 50, y: P, z: -35, nameZh: '魔药室', nameEn: 'Potion room' },
  { id: 'cup', x: 54, z: -35, nameZh: '金杯长案', nameEn: 'Goblet table' },
  { id: 'elpenor', x: 54, y: P, z: -31, nameZh: '东廊', nameEn: 'East gallery' },
  { id: 'courtyard', x: 52, z: -31, nameZh: '南门', nameEn: 'South gate' },
  { id: 'swine', x: 52, y: P, z: -24, nameZh: '猪圈', nameEn: 'Swine pen' },
  { id: 'coast', x: 52, z: -18, nameZh: '南岸步道', nameEn: 'Coast walk' },
  { id: 'terrace-foot', x: 58, z: -18, nameZh: '东阶', nameEn: 'East stair' },
  { id: 'terrace', x: 58, y: 6.8, z: -31, nameZh: '宫顶露台', nameEn: 'Roof terrace' },
  { id: 'seaward', x: 58, y: 6.8, z: -38, nameZh: '观海台', nameEn: 'Sea overlook' },
] as const

/** A projecting pier, not another walled court. Recessed rock curbs keep the
 * wet tiles outside the walkable island while leaving the central lane free. */
function shore(b: ArchitectureBuilder) {
  b.place('plate-6x8', 'blue', 26, 0, -43, 1)
  b.place('plate-4x6', 'cyan', 40, 0, -43, 1)
  b.place('plate-2x4', 'tan', 40, 0, -37)
  for (let z = -43; z < -35; z++) b.place('plate-1x8', z % 3 ? 'brown' : 'tan', 32, 0, z)
  b.place('plate-8x16', 'tan', 44, 0, -43)
  b.place('plate-2x8', 'tan', 60, 0, -43, 1)
  for (const z of [-35, -25]) b.place('plate-4x10', 'cyan', 26, 0, z, 1)
  for (const z of [-35, -27]) {
    b.place('plate-8x16', 'green', 30, 0, z)
    b.place('plate-8x16', 'tan', 46, 0, z)
  }
  for (const x of [30, 46]) {
    b.place('plate-4x10', 'tan', x, 0, -19)
    b.place('plate-4x6', 'tan', x + 10, 0, -19)
  }
  for (const y of [P, 1.6]) {
    for (const x of [32, 39]) b.place('hogwarts-ldraw-3008', 'lego-70', x, y, -43, 1)
    b.place('brick-1x6', 'brown', 33, y, -43)
    b.place('brick-1x2', 'gray', 30, y, -35)
    b.place('brick-1x4', 'gray', 40, y, -37)
    b.place('brick-1x6', 'gray', 43, y, -43, 1)
    b.place('hogwarts-ldraw-6112', 'lego-72', 30, y, -34, 1)
    b.place('brick-1x6', 'gray', 30, y, -22, 1)
    b.place('hogwarts-ldraw-6112', 'lego-72', 44, y, -43)
    b.place('brick-1x6', 'gray', 56, y, -43)
    for (const z of [-42, -30]) b.place('hogwarts-ldraw-6112', 'lego-72', 61, y, z, 1)
    b.place('brick-1x2', 'gray', 61, y, -18, 1)
    for (const x of [30, 42]) b.place('hogwarts-ldraw-6112', 'lego-72', x, y, -16)
    b.place('hogwarts-ldraw-3008', 'lego-71', 54, y, -16)
  }
  // Mooring posts and a pair of amber lanterns face the landing.
  for (const x of [32, 39]) {
    b.place('brick-round-1x1', 'brown', x, 2.8, -43)
    b.place('round-1x1-plate', 'tan', x, 4, -43)
    b.place('brick-round-1x1', 'trans-orange', x, 2.8, -36)
    b.place('cone-1x1-stop', 'lego-297', x, 4, -36)
  }
  for (const [x, z] of [[27, -39], [27, -28], [28, -20], [40, -41]]) b.place('tile-1x2', 'trans-cyan', x, P, z)
  for (const z of [-34, -25, -19]) b.place('hogwarts-ldraw-38317', 'lego-72', 28, P, z, 3)
}

function oak(b: ArchitectureBuilder, x: number, z: number, levels: number) {
  const crown = P + H * levels
  for (let i = 0; i < levels; i++) b.place('brick-round-2x2-axle', 'brown', x + 2, P + H * i, z + 1)
  for (const dz of [0, 2]) b.place('plate-2x4', 'lego-330', x + 1, crown, z + dz)
  b.place('brick-2x4', 'green', x + 1, crown + P, z + 1)
  b.place('slope-2x2', 'green', x, crown + P, z + 3, slopeFacingRotation['+z'])
  b.place('slope-1x2', 'green', x + 4, crown + P, z - 1, slopeFacingRotation['+x'])
  for (const dx of [1, 3]) b.place('slope-2x2', 'green', x + dx, crown + P + H, z + 1, dx === 1 ? 3 : 1)
}

function grove(b: ArchitectureBuilder) {
  oak(b, 30, -34, 5)
  oak(b, 30, -27, 3)
  oak(b, 35, -24, 3)
  oak(b, 41, -24, 4)
  // Moly, the black-rooted white blossom, is the visual clue at Hermes's feet.
  b.place('plate-2x4', 'brown', 37, P, -31)
  for (const x of [37, 39]) {
    b.place('plate-round-2x2-axle', 'black', x, .8, -31)
    b.place('brick-round-1x1', 'green', x, 1.2, -30)
    b.place('plate-round-2x2-axle', 'white', x, 2.4, -31)
    b.place('round-1x1-plate', 'yellow', x, 2.8, -30)
  }
}

/** The western porch frames the entrance from the grove. Leave a second,
 * four-stud passage to the sty so followers need not double back. */
function colonnade(b: ArchitectureBuilder) {
  for (const z of [-42, -39, -33, -30]) {
    b.place('brick-2x2', 'tan', 44, P, z)
    for (const y of [1.6, 2.8, 4]) b.place('brick-round-2x2-axle-grille', 'white', 44, y, z)
    b.place('brick-2x2', 'white', 44, 5.2, z)
  }
  for (const x of [46, 50]) b.place('hogwarts-ldraw-60808', 'lego-19', x, P, -42)
  b.place('hogwarts-ldraw-59349', 'lego-19', 54, P, -42)
  for (const z of [-41, -35]) b.place('hogwarts-ldraw-59349', 'lego-19', 59, P, z, 1)
  b.place('hogwarts-ldraw-60808', 'lego-19', 46, P, -29)
  for (const x of [54, 57]) b.place('hogwarts-ldraw-2454b', 'lego-19', x, P, -30)
  b.place('hogwarts-ldraw-2454b', 'lego-19', 54, P, -41)

  b.place('hogwarts-ldraw-4282', 'lego-19', 44, 6.4, -43, 1)
  for (const z of [-43, -35]) {
    b.place('plate-2x8', 'blue', 44, 6.8, z, 1)
    b.place('plate-2x8', 'white', 44, 7.2, z, 1)
  }
  for (const z of [-42, -29]) b.place('hogwarts-ldraw-3008', 'lego-19', 46, 6.4, z)
  // The inner pair supports a through-arch; never place a decorative door
  // across it, even in the uncut third-person view.
  for (const z of [-38, -33]) b.place('hogwarts-ldraw-2453b', 'lego-19', 46, P, z)
  b.place('hogwarts-ldraw-92950', 'lego-19', 46, 6.4, -38, 1)
}

const roof = { tag: 'roof' } as const

function tiledRoof(b: ArchitectureBuilder) {
  b.place('plate-8x16', 'white', 42, 7.6, -43, 1, roof)
  for (const z of [-43, -35]) b.place('plate-4x8', 'white', 50, 7.6, z, 1, roof)
  for (const z of [-43, -33]) b.place('plate-6x12', 'blue', 42, 8, z, 0, roof)
  for (const x of [42, 48]) b.place('plate-4x6', 'blue', x, 8, -37, 0, roof)
  for (let tier = 0; tier < 4; tier++) {
    const y = 8.4 + tier * H
    for (const x of [42, 46, 50]) {
      b.place('slope-2x4', 'red', x, y, -43 + 2 * tier, slopeFacingRotation['-z'], roof)
      b.place('slope-2x4', 'red', x, y, -29 - 2 * tier, slopeFacingRotation['+z'], roof)
    }
    for (let z = -41 + 2 * tier; z < -29 - 2 * tier; z += 2) {
      b.place('brick-2x8', 'tan', 42, y, z, 0, roof)
      b.place('brick-2x4', 'tan', 50, y, z, 0, roof)
    }
  }
}

/** The sleeping gallery is below a permanent east roof-walk, not part of the
 * removable gable. Five two-stud treads lead up from the sheltered south lane. */
function terrace(b: ArchitectureBuilder) {
  b.place('plate-6x12', 'tan', 54, 6.4, -41, 1)
  for (const y of [6.8, 8]) {
    for (const x of [54, 59]) b.place('hogwarts-ldraw-6112', 'lego-72', x, y, -41, 1)
    b.place('brick-1x4', 'white', 55, y, -41)
  }
  for (let step = 0; step < 5; step++) {
    for (let layer = 0; layer <= step; layer++) {
      b.place('brick-2x4', layer === step ? 'white' : 'tan', 56, P + H * layer, -21 - step * 2)
    }
  }
}

/** The working end of the room lies on the north wall, leaving the center
 * free for Circe, the returning scouts and the hero's escort. */
function potionRoom(b: ArchitectureBuilder) {
  for (const x of [47, 53]) {
    b.place('brick-2x4', 'brown', x, P, -40)
    b.place('plate-2x4', 'tan', x, 1.6, -40)
  }
  b.place('brick-round-2x2-axle', 'black', 48, 2, -40)
  b.place('plate-round-2x2-axle', 'trans-cyan', 48, 3.2, -40)
  b.place('hogwarts-ldraw-2343', 'lego-297', 50, 2, -39)
  for (const [i, color] of (['trans-orange', 'trans-blue', 'trans-cyan'] as const).entries()) {
    const x = 53 + i
    b.place('brick-round-1x1', color, x, 2, -40)
    b.place('cone-1x1-stop', color, x, 3.2, -40)
    b.place('round-1x1-plate', 'pearl-gold', x, 4.4, -40)
  }
  b.place('brick-2x4', 'brown', 57, P, -37, 1)
  b.place('plate-2x4', 'tan', 57, 1.6, -37, 1)
  for (const z of [-37, -35]) b.place('hogwarts-ldraw-2343', 'lego-297', 57, 2, z)
}

function sty(b: ArchitectureBuilder) {
  for (const x of [48, 55]) {
    for (const z of [-27, -21]) b.place('brick-round-1x1', 'brown', x, P, z)
    b.place('plate-1x8', 'brown', x, 1.6, -27, 1)
    for (const z of [-27, -21]) b.place('round-1x1-plate', 'tan', x, 2, z)
  }
  // Twin gates line up with the portico; food and fresh water sit to one side.
  for (const x of [49, 53]) {
    for (const z of [-27, -21]) b.place('brick-1x2', 'brown', x, P, z)
  }
  b.place('brick-2x4', 'brown', 45, P, -26, 1)
  b.place('plate-2x4', 'cyan', 45, 1.6, -26, 1)
  for (const z of [-26, -23]) b.place('plate-1x2', 'tan', 45, 2, z)
}

export function buildCircePalace() {
  const b = new ArchitectureBuilder('od-circe')
  shore(b)
  grove(b)
  colonnade(b)
  tiledRoof(b)
  terrace(b)
  potionRoom(b)
  sty(b)
  return { bricks: b.bricks, roofBrickIds: b.getRoofBrickIds() }
}
