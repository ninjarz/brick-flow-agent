import { ArchitectureBuilder, slopeFacingRotation } from '../lib/brickArchitecture'
import type { PlacedBrick } from '../types/bricks'

/** Long, low rock beds replace the high repeating box walls. Yellow sandstone
 * at the waterline, grey above, with joins staggered for the upper courses.
 * The rock never drops below 3.6, even beside the narrowest landing. */
function bank(b: ArchitectureBuilder, x: number, z: number, runs: readonly number[], turn: 0 | 1) {
  for (const y of [0, 1.2, 2.4]) {
    let position = 0
    for (const n of y === 1.2 ? [...runs].reverse() : runs) {
      const id = n === 12 ? 'hogwarts-ldraw-6112' : n === 10 ? 'hogwarts-ldraw-6111' :
        n === 8 ? 'hogwarts-ldraw-3008' : `brick-1x${n}`
      const color = n === 10 ? 'lego-19' : n === 12 ? 'lego-72' : y === 0 ? 'lego-19' : 'lego-72'
      b.place(id, color, x + (turn ? 0 : position), y, z + (turn ? position : 0), turn)
      position += n
    }
  }
}

export const ODYSSEY_SIREN_MAST = { x: 15, y: .4, z: 4 } as const

export function erodeSirenReef(original: PlacedBrick[]) {
  // Keep the singers' meadow and flowers. The old blue walkable strip now
  // reads as the black ship's deck, on the same footprint and standing level.
  const retained = original.filter(p => p.brickId.includes('plate') && p.pose.zStud < 1)
  const b = new ArchitectureBuilder('od-siren-crown')
  for (const y of [0, 1.2, 2.4]) {
    for (const x of [2, 10, 18]) b.place('brick-2x8', y === 1.2 ? 'lego-72' : 'gray', x, y, -11)
  }
  // The former southern rock wall is the ship's gunwale, maintaining the
  // same collision boundary. Stagger the strakes; leave the approach clear.
  for (const y of [0, 1.2, 2.4]) {
    const x = y === 1.2 ? 6 : 10
    b.place(y === 1.2 ? 'brick-1x4' : 'hogwarts-ldraw-3008', 'black', 2, y, 6)
    b.place('hogwarts-ldraw-6112', y === 1.2 ? 'brown' : 'black', x, y, 6)
    b.place(y === 1.2 ? 'hogwarts-ldraw-3008' : 'brick-1x4', 'black', x + 12, y, 6)
  }
  for (const x of [2, 25]) bank(b, x, -9, [12, 3], 1)
  for (const x of [4, 16]) b.place('brick-2x8', 'gray', x, 3.6, -11)
  b.place('brick-2x4', 'lego-72', 6, 4.8, -11)
  b.place('brick-2x4', 'gray', 18, 4.8, -11)
  b.place('brick-2x4', 'gray', 6, 6, -11)
  b.place('hogwarts-ldraw-38317', 'lego-72', 5, 7.2, -11)
  b.place('slope-2x2x3', 'white', 9, 7.2, -11, slopeFacingRotation['+x'])
  b.place('hogwarts-ldraw-38317', 'lego-72', 18, 6, -11)
  b.place('slope-2x2', 'gray', 12, 3.6, -11, slopeFacingRotation['+x'])
  b.place('slope-2x2', 'white', 16, 4.8, -11, slopeFacingRotation['-x'])
  b.place('slope-2x2', 'gray', 22, 4.8, -11, slopeFacingRotation['+x'])
  for (const x of [4, 10]) b.place('slope-2x2', 'green', x, 4.8, -11, slopeFacingRotation['+z'])

  // Two tide lines, level with the existing water. Broken white ribs sit in
  // the grass between flowers; all remain outside the 4-stud sailing lane.
  for (const x of [3, 11]) b.place('plate-2x8', 'cyan', x, 0, -1)
  b.place('plate-2x6', 'blue', 19, 0, -1)
  for (const x of [3, 11]) b.place('plate-1x8', 'cyan', x, 0, 5)
  b.place('plate-1x6', 'blue', 19, 0, 5)
  for (const x of [5, 10, 19, 23]) b.place('round-1x1-plate', 'pearl-gold', x, 3.6, 6)

  // The furled sail leaves the singers visible over the deck. The mast is
  // on the north edge, beside rather than in the middle of the walking line.
  for (const [x, id, color] of [
    [3, 'plate-4x8', 'brown'], [11, 'plate-4x6', 'tan'], [17, 'plate-4x8', 'brown'],
  ] as const) b.place(id, color, x, 0, 1)
  const { x: mastX, y: deckY } = ODYSSEY_SIREN_MAST
  for (let i = 0; i < 5; i++) b.place('brick-round-1x1', i === 2 ? 'tan' : 'brown', mastX, deckY + i * 1.2, 1)
  b.place('plate-1x6', 'brown', mastX - 3, 6.4, 1)
  for (const x of [mastX - 3, mastX]) b.place('brick-1x3', 'white', x, 6.8, 1)
  for (const [x, z] of [[7, -6], [18, -4]]) {
    b.place('tile-1x4', 'white', x, .4, z)
    for (const dx of [0, 2]) b.place('tile-1x2', 'white', x + dx, .4, z + 1, 1)
  }
  return [...retained, ...b.bricks]
}

export function frameHeliosPasture(original: PlacedBrick[]) {
  // Keep the original dock, cattle, olive trees and full-height portico.
  // Low rock banks expose the herd instead of forming a prison courtyard.
  const retained = original.filter(p => !p.brickId.startsWith('brick-1x') &&
    !(p.brickId === 'cone-2x2' && p.pose.xStud === -43))
  const b = new ArchitectureBuilder('od-helios')
  for (const z of [14, 35]) bank(b, -58, z, [12, 8, 6], 0)
  for (const x of [-58, -33]) bank(b, x, 15, [8, 12], 1)
  for (const [x, z, length] of [[-57, 14, 6], [-41, 14, 4], [-50, 35, 6], [-39, 35, 4]]) {
    b.place(`brick-1x${length}`, 'green', x, 3.6, z)
    b.place('brick-1x2', 'gray', x + 1, 4.8, z)
    b.place('slope-cheese-1x1', 'green', x + 3, 4.8, z)
  }
  for (const [x, z] of [[-58, 24], [-58, 28], [-33, 17], [-33, 30]]) {
    b.place('brick-1x4', 'lego-330', x, 3.6, z, 1)
    b.place('slope-cheese-1x1', 'green', x, 4.8, z + 1)
  }
  // Stone shepherd's lane marks the fork without displacing the dock or
  // lifting the floor under the two columns. A gold rising sun fills the gable.
  b.place('plate-1x6', 'brown', -57, 0, 15, 1)
  b.place('plate-1x6', 'tan', -54, 0, 21)
  b.place('plate-2x4', 'tan', -48, 0, 19)
  b.place('plate-1x3', 'tan', -50, 0, 18, 1)
  b.place('plate-2x6', 'green', -57, 0, 22, 1)
  b.place('plate-2x6', 'green', -55, 0, 22, 1)
  b.place('plate-2x4', 'green', -57, 0, 28)
  for (const x of [-56, -54]) b.place('slope-2x2', 'green', x, .4, 27, slopeFacingRotation['-z'])
  for (const x of [-46, -40]) {
    b.place('slope-2x2', 'white', x, 6.4, 16, slopeFacingRotation[x === -46 ? '-x' : '+x'])
  }
  b.place('brick-2x4', 'yellow', -44, 7.6, 16)
  b.place('brick-2x2', 'orange', -43, 8.8, 16)
  for (const x of [-44, -41]) b.place('brick-1x2', 'yellow', x, 8.8, 16, 1)
  b.place('brick-curved-top-2x2', 'yellow', -43, 10, 16)
  return [...retained, ...b.bricks]
}

export function carveOgygia(original: PlacedBrick[]) {
  // Preserve the cliff, shore and trees. Split the meadow plate under the
  // stepping stone so the tan crossing can be flush with the surrounding floor.
  const retained = original.filter(p => !p.brickId.startsWith('brick-1x') && p.brickId !== 'plate-1x1'
    && !(p.brickId === 'plate-4x6' && p.pose.xStud === -19 && p.pose.yStud === 0 && p.pose.zStud === 21))
  const b = new ArchitectureBuilder('od-ogygia-spring')
  for (const z of [16, 33]) bank(b, -26, z, [12, 6], 0)
  bank(b, -26, 17, [12, 4], 1)
  for (const z of [17, 23]) b.place('plate-1x6', 'green', -9, 0, z, 1)
  for (const [x, z] of [[-22, 16], [-16, 16], [-16, 33], [-12, 33]]) {
    b.place('brick-1x4', 'lego-330', x, 3.6, z)
    b.place('slope-cheese-1x1', 'green', x + 1, 4.8, z)
  }
  b.place('plate-2x4', 'cyan', -16, .4, 17, 1)
  // Passage to the grotto: two studs clear at Z[21,23], all at y=.4.
  b.place('plate-2x2', 'tan', -16, 0, 21)
  b.place('plate-2x3', 'cyan', -16, .4, 23, 1)
  b.place('plate-2x2', 'blue', -18, .4, 24)
  b.place('plate-2x2', 'blue', -18, .4, 17)
  // Two sandstone folds frame a full-height, west-facing grotto, not a
  // false door. Its overhang cuts away locally, never at the raft landing.
  for (const z of [18, 25]) {
    for (const y of [.4, 1.6, 2.8, 4, 5.2]) {
      b.place('brick-2x4', y === 2.8 ? 'tan' : 'gray', -13, y, z)
    }
  }
  const roof = { tag: 'roof' } as const
  b.place('plate-6x10', 'gray', -14, 6.4, 17, 1, roof)
  b.place('plate-4x8', 'lego-72', -13, 6.8, 18, 1, roof)
  b.place('hogwarts-ldraw-38317', 'lego-72', -13, 7.2, 18, 0, roof)
  b.place('slope-2x4', 'green', -13, 7.2, 20, slopeFacingRotation['+z'], roof)
  b.place('slope-2x2', 'green', -13, 7.2, 23, slopeFacingRotation['-x'], roof)
  b.place('slope-2x2x3', 'gray', -11, 7.2, 23, slopeFacingRotation['+z'], roof)
  b.place('plate-1x4', 'green', -14, 6.8, 21, 1, roof)
  // Keep the brown boardwalk lip and the same footprint, with no step at
  // the raft socket. The shore still stops at z=29.
  b.place('plate-2x3', 'tan', -24, 0, 25, 1)
  b.place('plate-1x4', 'brown', -24, 0, 28)
  for (const x of [-25, -20]) b.place('plate-1x8', 'cyan', x, 0, 25, 1)
  b.place('plate-2x3', 'tan', -22, 0, 25, 1)
  // Fill the remaining footprint of the split meadow plate.
  b.place('plate-2x4', 'green', -19, 0, 21, 1)
  b.place('plate-1x4', 'green', -17, 0, 21, 1)
  b.place('plate-2x2', 'green', -16, 0, 23)
  b.place('plate-1x4', 'green', -14, 0, 21, 1)
  return { bricks: [...retained, ...b.bricks], roofBrickIds: b.getRoofBrickIds() }
}

export function launchOgygiaRaft(original: PlacedBrick[]) {
  const b = new ArchitectureBuilder('od-raft-sail')
  // Keep the mast and trim at the sides of a two-stud, flush boarding
  // lane down the middle (x=-23 to -21). The deck stays four studs wide.
  const kept = original.filter(p => p.brickId !== 'hogwarts-ldraw-30136')
  b.place('brick-1x1', 'brown', -24, .4, 29)
  b.place('plate-1x1', 'brown', -21, .4, 29)
  b.place('brick-1x2', 'white', -24, 6.8, 29)
  b.place('brick-1x3', 'white', -24, 8, 29)
  b.place('plate-1x3', 'red', -24, 9.2, 29)
  return [...kept, ...b.bricks]
}
