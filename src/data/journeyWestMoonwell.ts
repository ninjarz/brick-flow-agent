import { ArchitectureBuilder, ARCH_PLATE_H as P } from '../lib/brickArchitecture'
import type { BrickColor } from '../types/bricks'

// Bajie counts 27 reflections from the 28 stellar mansions. The dark
// square behind Yellow Robe is the only missing position.
const rows = ['cyan', 'trans-cyan', 'white', 'trans-cyan'] satisfies BrickColor[]
export const MOONWELL_FIRST_REFLECTIONS = [38, 39, 40].map(x => ({ x, z: 44, color: rows[0] }))

/** The low rims hold the shallow water without blocking the dry landing. */
export function dressMoonwell() {
  const b = new ArchitectureBuilder('xy-moonwell-reflection')
  for (const x of [36, 45]) b.place('plate-1x4', 'gray', x, P, 44, 1)
  for (const [row, color] of rows.entries()) {
    for (let column = 0; column < 7; column++) {
      if (row === 0 && column < 3) continue // Kept in the gallery’s original reflection slots.
      const missing = row === 0 && column === 6
      b.place(missing ? 'tile-1x1' : 'round-1x1-plate', missing ? 'black' : color, 38 + column, P, 44 + row)
    }
  }
  return b.bricks
}
