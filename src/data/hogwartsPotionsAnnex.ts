import { ArchitectureBuilder, ARCH_PLATE_H as P, slopeFacingRotation } from '../lib/brickArchitecture'
import type { BrickColor } from '../types/bricks'

/** A below-eaves workroom, not a new story structure. The old north/east/
 * south shell surrounds the main room; only its west wall becomes a partition. */
export function buildPotionsAnnex() {
  const b = new ArchitectureBuilder('hp-potions-annex')
  const roof = { tag: 'roof' } as const
  const dark = (_: number, course: number): BrickColor =>
    course === 0 ? 'black' : course === 2 || course === 5 ? 'gray' : 'lego-72'
  const wall = { y0: 0, courses: 6, thickness: 1, color: dark } as const

  // The floor stays on the old classroom's .4 level throughout both rooms.
  for (let z = -7; z < 5; z += 2) b.place('plate-2x4', 'gray', -43, 0, z)
  b.place('plate-1x4', 'gray', -43, 0, 5)
  for (const z of [-11, -9]) b.place('plate-2x4', 'gray', -43, 0, z)
  b.place('plate-1x4', 'gray', -39, 0, -11, 1)
  b.place('plate-2x4', 'tan', -39, 0, -2, 1)

  b.wallSegment({ ...wall, axis: 'z', fixed: -44, from: -12, to: 7 })
  b.wallSegment({ ...wall, axis: 'x', fixed: -12, from: -43, to: -37 })
  b.wallSegment({ ...wall, axis: 'z', fixed: -38, from: -11, to: -7 })
  b.wallSegment({
    ...wall, axis: 'x', fixed: 6, from: -43, to: -39,
    openings: [{ from: -42, to: -40, yStart: 3.6, yEnd: 6, glazeColor: 'trans-green' }],
  })

  b.wallSegment({
    ...wall, axis: 'z', fixed: -39, from: -5, to: 7, thickness: 2,
    openings: [{ from: -2, to: 2, yStart: 0, yEnd: 7.2 }],
  })
  for (const x of [-39, -38]) b.place('hogwarts-ldraw-92950', 'lego-19', x, 7.2, -3, 1)

  // Slate roof panels span the wing and short return. A staggered ridge
  // bridges the seam; the tall vent sits on a broad, level masonry shoulder.
  // Lay the two offset slab courses in the existing Hogwarts moulds.
  // A generic odd-width deck would bring in a new 1×2 plate download.
  for (const z of [-7, -1]) b.place('plate-4x6', 'gray', -44, 7.2, z, 1, roof)
  b.place('plate-2x4', 'gray', -44, 7.2, 5, 0, roof)
  for (const z of [-7, -3, 1]) b.place('plate-1x4', 'gray', -40, 7.2, z, 1, roof)
  for (const z of [5, 6]) b.place('plate-1x1', 'gray', -40, 7.2, z, 0, roof)
  b.place('plate-2x4', 'gray', -43, 7.6, -7, 0, roof)
  for (const z of [-5, 1]) b.place('plate-4x6', 'gray', -43, 7.6, z, 1, roof)
  for (const z of [-7, -6]) b.place('plate-1x1', 'gray', -44, 7.6, z, 0, roof)
  for (const z of [-5, -1, 3]) b.place('plate-1x4', 'gray', -44, 7.6, z, 1, roof)

  b.place('plate-4x6', 'gray', -44, 7.2, -12, 0, roof)
  b.place('plate-1x4', 'gray', -38, 7.2, -12, 1, roof)
  b.place('plate-1x4', 'gray', -44, 7.2, -8, 0, roof)
  for (const x of [-40, -39, -38]) b.place('plate-1x1', 'gray', x, 7.2, -8, 0, roof)
  b.place('plate-4x6', 'gray', -43, 7.6, -11, 0, roof)
  b.place('plate-1x4', 'gray', -43, 7.6, -12, 0, roof)
  for (const x of [-39, -38]) b.place('plate-1x1', 'gray', x, 7.6, -12, 0, roof)
  b.place('plate-1x4', 'gray', -44, 7.6, -12, 1, roof)
  b.place('plate-1x1', 'gray', -44, 7.6, -8, 0, roof)
  for (const z of [-7, -3, 1, 5]) {
    const short = z === 5
    const part = short ? 'slope-2x2' : 'slope-2x4'
    b.place(part, 'lego-72', -44, 8, z, slopeFacingRotation['-x'], roof)
    b.place(part, z === 1 ? 'gray' : 'lego-72', -41, 8, z, slopeFacingRotation['+x'], roof)
    b.place(short ? 'brick-1x2' : 'brick-1x4', 'gray', -42, 8, z, 1, roof)
  }
  for (const x of [-44, -39]) {
    b.place('slope-2x4', 'lego-72', x, 8, -12, slopeFacingRotation[x < -42 ? '-x' : '+x'], roof)
    b.place('brick-1x2', 'gray', x, 8, -8, 0, roof)
  }
  for (const x of [-42, -41, -40]) b.place('brick-1x4', 'gray', x, 8, -12, 1, roof)
  b.place('brick-1x2', 'gray', -42, 8, -8, 0, roof)
  b.place('brick-1x1', 'gray', -40, 8, -8, 0, roof)
  b.place('plate-1x4', 'black', -42, 9.2, -9, 1, roof)
  for (let i = 0; i < 4; i++) {
    b.place('brick-2x2', i === 2 ? 'gray' : 'black', -42, 9.2 + i * 1.2, -12, 0, roof)
  }
  b.place('plate-2x2', 'lego-72', -42, 14, -12, 0, roof)
  for (const x of [-42, -41]) b.place('round-1x1-plate', 'green', x, 14 + P, -12, 0, roof)

  return { bricks: b.bricks, roofBrickIds: b.getRoofBrickIds() }
}
