import { ARCH_BRICK_H as H, ARCH_PLATE_H as P, ArchitectureBuilder } from '../lib/brickArchitecture'

export const CYCLOPS_COVE = {
  id: 'struct-cyclops-island',
  nameZh: '独眼巨人岛', nameEn: 'Island of the Cyclops',
  descriptionZh: '洞北是羊栏，南侧的火塘直通天窗。巨石移开后，向西沿沙滩到黑船，或上南崖眺望海湾。',
  descriptionEn: 'A sheepfold and a fire beneath a smoke hole flank the cavern. Once the boulder moves, head west to the black ship or climb the southern lookout.',
  bounds: { minX: -34, maxX: 1, minZ: -45, maxZ: -15 },
} as const

/** The two alcoves are reachable before the escape. After it the player can
 * climb the headland and still return to the ship during the 25-second wait. */
export const ODYSSEY_CYCLOPS_ROUTE = [
  { id: 'cave-arrival', x: -8, z: -32, nameZh: '巨人洞内', nameEn: 'Cavern' },
  { id: 'sheepfold', x: -8, z: -36, nameZh: '羊栏', nameEn: 'Sheepfold' },
  { id: 'fold-turn', x: -12, z: -36, nameZh: '羊栏西侧', nameEn: 'West pen' },
  { id: 'fireside', x: -12, z: -26, nameZh: '石灶旁', nameEn: 'Hearthside' },
  { id: 'hearth', x: -9, z: -26, nameZh: '天窗火塘', nameEn: 'Smoke hole' },
  { id: 'passage', x: -9, z: -32, nameZh: '出洞石道', nameEn: 'Exit path' },
  { id: 'boulder', x: -16, z: -32, nameZh: '封洞巨石', nameEn: 'Rolling stone' },
  { id: 'shore', x: -22, z: -32, nameZh: '洞外海滩', nameEn: 'Beach' },
  { id: 'cliff-foot', x: -22, z: -27, nameZh: '南崖石阶', nameEn: 'Cliff steps' },
  { id: 'lookout', x: -22, z: -20, y: 2, nameZh: '南崖眺台', nameEn: 'Cove overlook' },
  { id: 'jetty-turn', x: -22, z: -32, nameZh: '登船岔路', nameEn: 'Jetty turn' },
  { id: 'jetty', x: -31, z: -32, nameZh: '黑船栈桥', nameEn: 'Black ship jetty' },
] as const

const roof = { tag: 'roof' } as const

/** The core has no studs in the boulder's 2×4 socket, not even a base plate.
 * The arch must clear Polyphemus himself, not just a minifigure. */
function cavern(b: ArchitectureBuilder) {
  b.place('plate-8x16', 'gray', -15, 0, -41, 1)
  b.place('plate-4x10', 'gray', -7, 0, -41, 1)
  b.place('plate-4x6', 'gray', -7, 0, -31, 1)
  b.place('plate-6x12', 'gray', -15, 0, -25)

  // Weathered rock panels create deep recesses without building solid cuboids.
  for (const z of [-45, -19]) {
    b.place('hogwarts-ldraw-6082', 'lego-28', -17, 0, z, z === -45 ? 0 : 2)
    for (let layer = 0; layer < 9; layer++) {
      const color = layer === 2 || layer === 6 ? 'gray' : 'lego-72'
      for (const dz of [0, 2]) b.place('brick-2x8', color, -7, layer * H, z + dz)
      if (layer >= 6) b.place('brick-2x8', color, -16, layer * H, z + 1)
    }
  }
  for (const z of [-41, -31]) {
    b.place('hogwarts-ldraw-6082', 'lego-28', -3, 0, z, 1)
    for (const y of [7.2, 8.4, 9.6]) b.place('brick-2x8', 'lego-72', -2, y, z + 1, 1)
  }
  for (let layer = 0; layer < 9; layer++) {
    const color = layer === 2 || layer === 6 ? 'gray' : 'lego-28'
    const y = layer * H
    b.place('brick-2x4', color, -3, y, -21)
    if (layer < 8) {
      b.place('brick-2x4', color, -17, y, -41, 1)
      b.place('brick-2x3', layer === 2 ? 'gray' : 'lego-72', -17, y, -37, 1)
      b.place('brick-2x3', layer === 2 ? 'gray' : 'lego-72', -17, y, -30, 1)
      b.place('brick-2x8', layer === 2 ? 'gray' : 'lego-72', -17, y, -27, 1)
    }
  }
  for (const x of [-17, -16]) b.place('hogwarts-ldraw-92950', 'lego-70', x, 9.6, -35, 1)
  b.place('brick-2x4', 'gray', -17, 9.6, -41, 1)
  b.place('brick-2x2', 'gray', -17, 9.6, -37)
  b.place('brick-2x8', 'gray', -17, 9.6, -29, 1)
  b.place('brick-2x2', 'gray', -17, 9.6, -21)
}

/** Two crossing runs of large plates tie all four walls together, leaving
 * a 4×4 shaft in both layers immediately above the fire. The two rock faces
 * meet along the high northern ridge, descending to the broken southern rim. */
function basaltRoof(b: ArchitectureBuilder) {
  for (const z of [-45, -37]) b.place('plate-8x16', 'gray', -17, 10.8, z, 0, roof)
  for (const x of [-17, -9]) b.place('plate-4x8', 'lego-72', x, 10.8, -29, 0, roof)
  for (const x of [-17, -7]) b.place('plate-6x10', 'gray', x, 10.8, -25, 1, roof)
  for (const z of [-45, -37, -29]) b.place('plate-2x8', 'gray', -1, 10.8, z, 1, roof)
  b.place('plate-2x6', 'gray', -1, 10.8, -21, 1, roof)
  b.place('plate-2x4', 'lego-72', -11, 10.8, -25, 0, roof)
  b.place('plate-4x4', 'gray', -11, 10.8, -19, 0, roof)

  for (const x of [-17, -9]) b.place('plate-8x16', 'gray', x, 11.2, -43, 1, roof)
  for (const x of [-17, -7]) b.place('plate-6x12', 'gray', x, 11.2, -27, 1, roof)
  for (const z of [-27, -19]) b.place('plate-4x4', 'gray', -11, 11.2, z, 0, roof)
  for (const z of [-43, -35, -27]) b.place('plate-2x8', 'gray', -1, 11.2, z, 1, roof)
  b.place('plate-2x4', 'gray', -1, 11.2, -19, 1, roof)
  for (const x of [-17, -9]) b.place('plate-2x8', 'gray', x, 11.2, -45, 0, roof)
  b.place('plate-2x2', 'gray', -1, 11.2, -45, 0, roof)

  // A saddle between two non-mirrored stacks of basalt. Keep the vent open.
  b.place('hogwarts-ldraw-23996', 'lego-28', -16, 11.6, -44, 0, roof)
  b.place('hogwarts-ldraw-23996', 'lego-28', -8, 11.6, -44, 1, roof)
  b.place('hogwarts-ldraw-6082', 'lego-28', -13, 11.6, -36, 2, roof)
  for (const [x, z, turn] of [[-17, -36, 3], [-17, -32, 3], [-5, -32, 1], [-9, -30, 2], [-15, -28, 0], [-6, -22, 1]] as const) {
    b.place('hogwarts-ldraw-38317', 'lego-72', x, 11.6, z, turn, roof)
  }
  for (const [x, z, turn] of [[-3, -27, 1], [-16, -26, 2], [-12, -26, 2], [-8, -26, 2], [-16, -18, 2], [-7, -18, 2]] as const) {
    b.place('slope-2x4', 'lego-72', x, 11.6, z, turn, roof)
  }
  for (const z of [-24, -19]) b.place('brick-1x6', 'lego-72', -12, 11.6, z, 0, roof)
  for (const x of [-12, -7]) b.place('brick-1x4', 'lego-72', x, 11.6, -23, 1, roof)
}

function sheepfold(b: ArchitectureBuilder) {
  // Three black-faced sheep, each with split hooves under a curved fleece.
  for (const x of [-14, -10, -6]) {
    for (const dx of [0, 2]) b.place('plate-1x2', 'black', x + dx, P, -40, 1)
    b.place('brick-2x3', 'white', x, .8, -40)
    b.place('brick-curved-top-2x2', 'white', x, 2, -40)
    b.place('brick-1x2', 'black', x + 2, 2, -40, 1)
    b.place('plate-1x2', 'white', x + 2, 3.2, -40, 1)
  }
  for (const x of [-15, -9]) b.place('brick-1x6', 'brown', x, P, -38)
  for (const x of [-15, -10, -9, -4]) b.place('brick-round-1x1', 'brown', x, 1.6, -38)
  for (const x of [-15, -9]) b.place('plate-1x6', 'tan', x, 2.8, -38)
}

function hearth(b: ArchitectureBuilder) {
  for (const z of [-24, -20]) b.place('brick-1x6', 'lego-72', -12, P, z)
  for (const x of [-12, -7]) b.place('brick-1x3', 'lego-72', x, P, -23, 1)
  for (const z of [-23, -21]) b.place('brick-1x4', 'brown', -11, P, z)
  b.place('plate-1x4', 'red', -11, P, -22)
  for (const x of [-10, -9]) {
    b.place('brick-1x1', 'trans-orange', x, .8, -22)
    b.place('cone-1x1-stop', 'trans-yellow', x, 2, -22)
  }
  for (const x of [-11, -8]) b.place('slope-cheese-1x1', 'trans-orange', x, .8, -22)
  // Milk churns and the drinking cup stand on the low stone shelf by the fire.
  b.place('brick-2x4', 'tan', -6, P, -23, 1)
  for (const z of [-23, -21]) {
    b.place('brick-round-2x2-axle', 'brown', -6, 1.6, z)
    b.place('plate-round-2x2-axle', 'white', -6, 2.8, z)
  }
  b.place('brick-2x2', 'tan', -15, P, -24)
  b.place('hogwarts-ldraw-2343', 'lego-297', -14, 1.6, -24)
}

/** The black ship lies parallel to the beach, its red sail band visible over
 * the low western edge. Only the pier reaches out into the water. */
function anchorage(b: ArchitectureBuilder) {
  b.place('plate-8x16', 'blue', -34, 0, -45, 1)
  b.place('plate-6x8', 'blue', -34, 0, -29)
  b.place('plate-4x8', 'cyan', -34, 0, -23)
  b.place('plate-4x8', 'blue', -34, 0, -19)
  for (const x of [-33, -31]) {
    b.place('brick-2x8', 'black', x, P, -43, 1)
    b.place('plate-2x8', 'brown', x, 1.6, -43, 1)
    b.place('slope-2x2', 'black', x, 2, -43, 2)
    b.place('slope-2x2', 'black', x, 2, -37)
  }
  for (const x of [-33, -30]) b.place('brick-1x4', 'black', x, 2, -41, 1)
  for (const y of [2, 3.2, 4.4]) b.place('brick-round-2x2-axle', 'brown', -32, y, -40)
  b.place('plate-2x6', 'brown', -34, 5.6, -40)
  for (const y of [6, 7.2, 8.4, 9.6]) b.place('brick-1x6', y === 7.2 ? 'red' : 'white', -34, y, -40)
  b.place('plate-1x6', 'brown', -34, 10.8, -40)
  b.place('brick-1x1', 'brown', -31, 11.2, -40)
  b.place('plate-1x3', 'red', -33, 12.4, -40)

  // Continuous curbs close the wet edge; pilots walk on real crossed boards.
  for (const y of [P, 1.6]) {
    for (const z of [-35, -30]) b.place('hogwarts-ldraw-3008', 'lego-70', -34, y, z)
    b.place('brick-1x4', 'brown', -34, y, -34, 1)
    for (const z of [-45, -29]) b.place('hogwarts-ldraw-3008', 'lego-72', -27, y, z, 1)
    b.place('brick-1x2', 'gray', -27, y, -37, 1)
    b.place('brick-1x3', 'gray', -27, y, -21, 1)
  }
  for (let x = -33; x < -25; x++) b.place('plate-1x4', x % 2 ? 'brown' : 'tan', x, P, -34, 1)
  for (const x of [-34, -28]) {
    for (const z of [-35, -30]) {
      b.place('brick-round-1x1', 'brown', x, 2.8, z)
      b.place('round-1x1-plate', 'tan', x, 4, z)
    }
  }
  b.place('hogwarts-ldraw-38317', 'lego-72', -34, P, -23, 2)
  for (const [x, z] of [[-33, -28], [-31, -26], [-30, -29]]) b.place('tile-1x2', 'trans-cyan', x, P, z)
}

function headland(b: ArchitectureBuilder) {
  // The giant's order ends at y=0. A shallow hollow keeps that exact mark
  // walkable instead of covering it with a floor at y=0.4.
  b.place('plate-4x8', 'tan', -26, 0, -41)
  b.place('plate-2x8', 'tan', -26, 0, -37)
  b.place('plate-1x8', 'tan', -26, 0, -35)
  for (const x of [-26, -20]) b.place('plate-2x4', 'tan', x, 0, -34, 1)
  for (const z of [-30, -26, -22]) b.place('plate-4x8', 'tan', -26, 0, z)
  b.place('plate-1x8', 'tan', -26, 0, -18)
  // Recess the threshold one extra stud inland so the player can touch
  // down before stepping back onto sand in either direction.
  for (const z of [-41, -30, -23]) {
    b.place('plate-1x6', 'tan', -18, 0, z, 1)
    if (z !== -23) b.place('plate-1x1', 'tan', -18, 0, z + 6)
  }
  // The first faces shelter the bay; the lower southern rim leaves a view.
  for (const z of [-45, -43]) {
    for (let i = 0; i < (z === -45 ? 5 : 4); i++) {
      b.place('brick-2x8', i === 3 ? 'gray' : 'lego-72', -26, i * H, z)
      b.place('brick-1x2', 'lego-72', -18, i * H, z, 1)
    }
  }
  b.place('hogwarts-ldraw-38317', 'lego-72', -22, 6, -45)
  for (const x of [-26, -22]) b.place('slope-2x4', 'green', x, 4.8, -43, 2)
  // A recessed berth under the lookout. Its two removable rails keep the
  // coast closed to pedestrians whenever the galley is not alongside.
  for (let i = 0; i < 4; i++) b.place('brick-1x2', 'lego-72', -18, i * H, -17, 1)
  for (const y of [2, 3.2]) b.place('brick-1x4', 'lego-72', -22, y, -19)
  b.place('plate-1x4', 'tan', -22, 4.4, -19)
  // Two shoulders between the cave mouth and the coast.
  for (const z of [-41, -28]) {
    b.place('hogwarts-ldraw-38317', 'lego-72', -19, P, z, 3)
    b.place('slope-2x2', 'gray', z === -41 ? -22 : -26, P, z, 3)
  }
  // Layer the mouth asymmetrically without narrowing the giant's four-stud
  // threshold or bridging the removable boulder. These fins stop before the
  // lookout stairs and are still visible with the stone roof cut away.
  for (const y of [P, 1.6, 2.8]) b.place('brick-2x2', 'gray', -19, y, -37)
  b.place('slope-2x2x3', 'gray', -19, 4, -37, 3)
  b.place('slope-2x2', 'green', -21, P, -37, 3)
  b.place('brick-2x2', 'gray', -19, P, -24)
  b.place('slope-2x2x3', 'gray', -19, 1.6, -24, 3)
  b.place('slope-2x2', 'green', -19, P, -22, 2)
  // Four 0.4-stud risers to a full-width stone overlook.
  b.stairs({ x0: -24, z0: -26, width: 4, steps: 4, y0: P, climbDirection: '+z', color: 'gray', stepTrimColor: 'tan' })
  for (const z of [-22, -20]) b.place('brick-2x4', 'gray', -24, P, z)
  b.place('brick-2x2', 'gray', -26, P, -20)
  b.place('brick-1x2', 'gray', -18, P, -20, 1)
  b.place('brick-2x2', 'gray', -20, P, -20)
  b.place('plate-4x4', 'tan', -24, 1.6, -22)
  b.place('plate-2x2', 'tan', -26, 1.6, -20)
  b.place('plate-2x2', 'tan', -20, 1.6, -20)
  b.place('plate-1x2', 'tan', -18, 1.6, -20, 1)
}

export const COVE_RAIL = 'od-cove-rail'

export function buildCyclopsCove() {
  const b = new ArchitectureBuilder('od-cove')
  cavern(b)
  basaltRoof(b)
  sheepfold(b)
  hearth(b)
  headland(b)
  anchorage(b)
  const rail = new ArchitectureBuilder(COVE_RAIL)
  for (const y of [2, 3.2]) rail.place('brick-1x4', 'brown', -26, y, -19)
  return { bricks: [...b.bricks, ...rail.bricks], roofBrickIds: b.getRoofBrickIds() }
}
