import { ArchitectureBuilder, slopeFacingRotation } from '../lib/brickArchitecture'
import type { PlacedBrick } from '../types/bricks'

/** The crew must be able to cross the whole stage, stop beside the bag and
 * go round the mast without standing on the sea or climbing a gunwale. */
export const ODYSSEY_BLACK_SHIP_ROUTE = [
  { id: 'stern', x: -53, y: .4, z: -1 },
  { id: 'watch', x: -45, y: .4, z: -1 },
  { id: 'foredeck', x: -41, y: .4, z: -1 },
  { id: 'wind-bag', x: -41, y: .4, z: -2 },
  { id: 'beak', x: -37, y: .4, z: -2 },
  { id: 'leeward', x: -37, y: .4, z: 2 },
  { id: 'return', x: -53, y: .4, z: 2 },
] as const

/** Keep the existing planking, six mast courses and exact arrival positions.
 * A low sheer lets the camera see the crew. Only the two endposts curl up;
 * even the lowest strake is too high to walk or jump off the ship. */
export function rigOdysseyBlackShip(original: PlacedBrick[]) {
  const deck = original.filter(({ brickId, pose }) =>
    (brickId.startsWith('plate-') && pose.yStud === 0) ||
    (brickId === 'brick-2x2' && pose.xStud === -46 && pose.zStud === -6))
  const b = new ArchitectureBuilder('od-hull')
  // Each tie course spans the joint below. The outer wale projects one
  // stud into the water, stopping short of the bow and stern shoulders.
  for (const y of [0, 2.4]) {
    for (const z of [-7, 4]) {
      for (const x of [-55, -45]) b.place('hogwarts-ldraw-6111', 'lego-0', x, y, z)
    }
    for (const x of [-55, -36]) b.place('hogwarts-ldraw-6111', 'lego-0', x, y, -6, 1)
  }
  for (const z of [-7, 4]) {
    b.place('brick-1x3', 'black', -54, 1.2, z)
    b.place('hogwarts-ldraw-6112', 'lego-70', -51, 1.2, z)
    b.place('brick-1x3', 'black', -39, 1.2, z)
    for (const x of [-53, -45]) b.place('plate-2x8', 'brown', x, 3.6, z === 4 ? 4 : -8)
    for (const x of [-55, -37]) b.place('brick-1x2', 'black', x, 3.6, z)
  }
  for (const x of [-55, -36]) {
    b.place('hogwarts-ldraw-6112', 'lego-70', x, 1.2, -7, 1)
    for (const z of [-6, 2]) b.place('brick-1x2', 'black', x, 3.6, z, 1)
  }
  // Broken foam at the waterline runs outside the collision boundary. The
  // wake spreads from the bronze beak towards the stern, not across the deck.
  for (const z of [-8, 5]) {
    b.place('plate-1x10', 'blue', -55, 0, z)
    b.place('plate-1x6', 'cyan', -45, 0, z)
    b.place('plate-1x4', 'blue', -39, 0, z)
    for (const x of [-53, -41]) b.place('tile-1x2', 'white', x, .4, z)
  }
  for (const x of [-56, -35]) {
    b.place('plate-1x10', 'cyan', x, 0, -6, 1)
    for (const z of [-5, 1]) b.place('tile-1x2', 'white', x, .4, z, 1)
  }
  // Foreshortened black ribs and four bronze rowlocks on each side.
  for (const z of [-8, 4]) {
    for (const x of [-51, -47, -43, -39]) {
      b.place('plate-1x2', 'black', x, 4, z, 1)
      b.place('round-1x1-plate', 'pearl-gold', x, 4.4, z === 4 ? 5 : -8)
    }
  }
  // The high recurved stern faces the broad bronze beak across open planks.
  for (const x of [-56, -36]) {
    b.place('brick-2x4', 'black', x, 3.6, -3, 1)
    b.place('brick-2x4', 'brown', x, 4.8, -3, 1)
    for (const z of [-3, 0]) b.place('slope-1x2', 'black', x, 6, z, z === -3 ? 0 : 2)
  }
  b.place('brick-2x2', 'black', -56, 6, -2)
  b.place('brick-2x3', 'black', -56, 7.2, -2)
  b.place('slope-2x2', 'yellow', -55, 8.4, -2, slopeFacingRotation['+x'])
  b.place('slope-2x2', 'yellow', -36, 6, -2, slopeFacingRotation['+x'])

  // Repeat Troy's sun-in-blue-lozenge on a much wider, billowing sail.
  // The canvas folds a stud towards the viewer then back to the top yard.
  b.place('hogwarts-ldraw-2445', 'lego-72', -51, 7.6, -6)
  for (const y of [8, 14]) {
    b.place('brick-2x8', 'white', -51, y, -6)
    b.place('brick-2x4', 'white', -43, y, -6)
  }
  for (const y of [9.2, 12.8]) {
    for (const x of [-50, -44]) b.place('brick-2x4', 'white', x, y, -5)
    b.place('brick-2x2', 'blue', -46, y, -5)
  }
  for (const y of [10.4, 11.6]) {
    for (const x of [-50, -43]) b.place('brick-2x3', 'white', x, y, -5)
    for (const x of [-47, -44]) b.place('brick-1x2', 'blue', x, y, -5, 1)
    b.place('brick-2x2', 'yellow', -46, y, -5)
  }
  b.place('hogwarts-ldraw-2445', 'lego-72', -51, 15.2, -6)
  b.place('brick-round-1x1', 'brown', -46, 15.6, -5)
  b.place('plate-1x4', 'red', -49, 16.8, -5)
  b.place('plate-1x3', 'red', -50, 17.2, -5)
  b.place('round-1x1-plate', 'pearl-gold', -46, 17.2, -5)

  // The same two-stud bag socket now reads as ribbed leather tied with a
  // yellow cord. All detail stays above the old footprint, away from M4.
  b.place('brick-round-2x2-axle-grille', 'brown', -42, .4, -5)
  b.place('plate-round-2x2-axle', 'yellow', -42, 1.6, -5)
  b.place('brick-round-2x2-axle', 'brown', -42, 2, -5)
  b.place('plate-round-2x2-axle', 'tan', -42, 3.2, -5)
  b.place('brick-round-1x1', 'brown', -41, 3.6, -5)
  b.place('round-1x1-plate', 'pearl-gold', -41, 4.8, -5)
  return [...deck, ...b.bricks]
}
