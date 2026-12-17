import { ArchitectureBuilder } from '../lib/brickArchitecture'

/** A low tiled wayside shrine with one continuous, removable hipped cap.
 * Timber joints span the threshold lintels rather than narrowing them. */
export function buildEarthShrineRoof() {
  const b = new ArchitectureBuilder('xy-earthgod-roof')
  const support = { tag: 'roof' } as const
  // Reuse the cross-bond beneath the old cupola, including the narrower
  // eastern pair. It rests entirely on the same three lintels and walls.
  for (const z of [-7, 3]) {
    b.place('plate-4x10', 'black', 4, 7.2, z, 0, support)
    for (const x of [14, 16]) b.place('plate-2x4', 'black', x, 7.2, z, 1, support)
  }
  for (let x = 4; x < 18; x += 2) b.place('plate-2x8', 'gray', x, 7.6, -4, 1, support)
  for (const z of [-5, 4]) b.place('plate-1x4', 'black', 14, 7.6, z, 0, support)

  // Dark slate hides the long studs in the valleys. The shallow tiled
  // cheeks turn back toward the long ridge instead of rising into a tower.
  for (const [z, rotation] of [[-7, 0], [5, 2]] as const) {
    b.place('slope-2x2', 'black', 4, 7.6, z, rotation, support)
    for (const x of [6, 10]) b.place('slope-2x4', 'lego-72', x, 7.6, z, rotation, support)
    for (const x of [14, 16]) b.place('slope-2x2', x === 14 ? 'lego-72' : 'black', x, 7.6, z, rotation, support)
  }
  for (const [x, rotation] of [[4, 3], [16, 1]] as const) {
    for (const z of [-4, -2, 0, 2]) b.place('slope-2x2', 'lego-72', x, 8, z, rotation, support)
  }
  for (const [z, rotation] of [[-4, 0], [2, 2]] as const) {
    for (const x of [6, 10]) b.place('slope-2x4', 'lego-72', x, 8, z, rotation, support)
    b.place('slope-2x2', 'black', 14, 8, z, rotation, support)
  }
  for (const z of [-2, 0]) {
    b.place('brick-2x2', 'gray', 6, 8, z, 0, support)
    b.place('brick-2x8', 'black', 8, 8, z, 0, support)
  }
  for (const [x, rotation] of [[6, 3], [14, 1]] as const) {
    b.place('slope-2x2', 'lego-72', x, 9.2, -1, rotation, support)
  }
  for (const [z, rotation] of [[-2, 0], [0, 2]] as const) {
    b.place('slope-2x4', 'lego-72', 8, 9.2, z, rotation, support)
    b.place('slope-2x2', 'lego-72', 12, 9.2, z, rotation, support)
  }
  b.place('plate-2x6', 'black', 8, 10.4, -1, 0, support)
  b.place('slope-cheese-1x1', 'tan', 8, 10.8, -1, 3, support)
  b.place('slope-cheese-1x1', 'tan', 13, 10.8, 0, 1, support)
  return { bricks: b.bricks, roofBrickIds: b.getRoofBrickIds() }
}
