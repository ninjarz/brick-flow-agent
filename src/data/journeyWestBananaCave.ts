import { ARCH_BRICK_H as H, ARCH_PLATE_H, type ArchitectureBuilder } from '../lib/brickArchitecture'

// A low saddle lines up with the timber gate (x=10..14). The two summits
// lie on a diagonal, with a narrow gully winding down to the north door.
// One cell = 2×2 studs, one level = one course, rows run north to south.
const ridge = [
  [1, 1, 2, 1, 1, 0, 0, 1, 3, 2, 1, 1, 0, 0],
  [1, 2, 3, 3, 1, 0, 1, 2, 4, 5, 3, 1, 0, 0],
  [1, 3, 4, 3, 2, 1, 1, 3, 6, 8, 5, 3, 1, 0],
  [0, 2, 4, 4, 3, 1, 2, 4, 6, 9, 7, 4, 2, 1],
  [0, 1, 3, 5, 4, 2, 2, 3, 5, 7, 6, 4, 3, 1],
  [0, 2, 4, 6, 6, 4, 2, 1, 3, 5, 5, 4, 2, 1],
  [1, 3, 5, 7, 8, 6, 3, 1, 2, 3, 3, 2, 1, 0],
  [2, 4, 5, 8, 11, 9, 4, 2, 1, 1, 2, 1, 0, 0],
  [1, 3, 5, 9, 13, 10, 6, 3, 2, 1, 1, 0, 0, 0],
  [0, 2, 4, 7, 10, 8, 7, 5, 3, 2, 2, 1, 0, 0],
  [0, 1, 3, 5, 7, 6, 6, 5, 4, 4, 3, 2, 1, 0],
  [0, 0, 2, 3, 4, 4, 3, 4, 5, 6, 5, 3, 2, 1],
  [0, 0, 2, 2, 2, 2, 1, 2, 4, 5, 4, 2, 1, 0],
  [0, 1, 1, 1, 1, 0, 0, 1, 2, 3, 2, 1, 1, 0],
  [0, 1, 2, 1, 0, 0, 0, 1, 1, 2, 1, 0, 1, 0],
]

const roof = { tag: 'roof' } as const

export function buildCuiyunRidge(b: ArchitectureBuilder, base: number) {
  // One continuous stone skin. Short keys under the joints brace four
  // adjoining panels at once, clear of the pillars and the stalactites.
  for (let z = 19; z < 49; z += 6) {
    for (const x of [4, 16]) b.place('plate-6x8', 'gray', x, base, z, 0, roof)
    for (const x of [0, 12, 24]) b.place('plate-4x6', 'lego-72', x, base, z, 1, roof)
  }
  for (const z of [23, 29, 35, 41]) {
    for (const x of [3, 11, 15, 23]) {
      if (z === 41 && x === 11) continue // Hanging rock over the dais
      b.place('plate-2x4', 'gray', x, base - ARCH_PLATE_H, z, 1, roof)
    }
  }
  const rim = base + ARCH_PLATE_H
  ridge.forEach((row, j) => {
    const z = 19 + 2 * j
    // The steep facets face the clefts, not a repeating compass pattern.
    // All slopes terminate their column; a brick never rests on a bevel.
    const solid = row.map((height, i) => {
      if (!height) return 0
      const neighbours = [ridge[j - 1]?.[i] ?? 0, row[i + 1] ?? 0, ridge[j + 1]?.[i] ?? 0, row[i - 1] ?? 0]
      const low = Math.min(...neighbours)
      const facing = neighbours.indexOf(low) as 0 | 1 | 2 | 3
      if (low >= height) return height
      const steep = height - low >= 3
      const bottom = height - (steep ? 3 : 1)
      const moss = height <= 2 && (i < 5 ? j >= 3 && j < 9 : j <= 3 || j >= 10)
      const color = moss ? 'green' : height < 6 && !steep ? 'lego-72' : 'gray'
      b.place(steep ? 'slope-2x2x3' : 'slope-2x2', color, i * 2, rim + bottom * H, z, facing, roof)
      return bottom
    })

    // Join adjacent columns into eight- and four-stud runs under the skin.
    for (let level = 0; level < Math.max(...solid); level++) {
      for (let i = 0; i < solid.length;) {
        if (solid[i] <= level) { i++; continue }
        const count = solid[i + 1] > level ? (solid[i + 2] > level && solid[i + 3] > level ? 4 : 2) : 1
        const stone = level >= 4 ? 'gray' : count === 4 ? 'lego-72' : 'lego-28'
        b.place(`brick-2x${count * 2}`, stone, 2 * i, rim + level * H, z, 0, roof)
        i += count
      }
    }
  })

  // A pair of wind-bent pines on opposite ledges. Branches are connected
  // across the leaning trunks and lift off with the crags.
  for (const [x, z, height] of [[25, 20, 2], [3, 43, 3]]) {
    for (let i = 0; i < height; i++) b.place('brick-round-1x1', 'lego-70', x, rim + H * i, z, 0, roof)
    const fork = rim + H * height
    b.place('plate-2x3', 'dark-green', x - 1, fork, z - 1, 0, roof)
    b.place('plate-2x3', 'dark-green', x - 2, fork + ARCH_PLATE_H, z, 0, roof)
    b.place('slope-1x2', 'lego-330', x - 2, fork + 2 * ARCH_PLATE_H, z, 0, roof)
    b.place('brick-round-1x1', 'lego-70', x, fork + 2 * ARCH_PLATE_H, z, 0, roof)
    b.place('plate-2x3', 'dark-green', x - 1, fork + 2 * ARCH_PLATE_H + H, z, 0, roof)
    b.place('slope-1x2', 'lego-330', x, fork + 3 * ARCH_PLATE_H + H, z, 2, roof)
  }
}

// The outer skin recedes unevenly behind paired stone shoulders. Keep the
// full-height, continuous inner wall, and leave the moving gate independent.
export function buildCuiyunMouth(b: ArchitectureBuilder) {
  for (let level = 0; level < 9; level++) {
    const y = level * H
    for (const [x, lip] of [[0, 3], [4, 6], [16, 5], [20, 2], [24, 4]]) {
      if (level < lip || level === 8) {
        b.place('brick-2x4', level < lip - 3 ? 'black' : level === 8 || level < 2 ? 'lego-28' : 'gray', x, y, 19)
      } else {
        b.place('brick-1x4', 'lego-72', x, y, 20)
        if (level === lip) {
          b.place('slope-1x2', 'lego-28', x, y, 19)
          b.place('slope-1x2', 'gray', x + 2, y, 19, 2)
        }
      }
    }
    if (level < 6) {
      for (const x of [8, 14]) {
        if (level === 3 || level === 4) {
          b.place('brick-1x2', 'black', x, y, 20)
          // A pair of red lanterns flank the doors and stay when they open.
          b.place('brick-1x1', 'lego-320', x === 8 ? 9 : 14, y, 19)
          b.place('brick-round-1x1', level === 3 ? 'red' : 'lego-70', x === 8 ? 8 : 15, y, 19)
        } else {
          const trim = level === 0 || level === 5 ? 'tan' : 'lego-28'
          b.place('brick-2x2', trim, x, y, 19)
        }
      }
    } else if (level === 7) {
      b.place('brick-1x6', 'lego-72', 8, y, 20)
      b.place('brick-1x2', 'lego-72', 14, y, 20)
      b.place('brick-1x2', 'lego-72', 8, y, 19)
      for (let x = 10; x < 14; x++) b.place('brick-1x1', 'lego-320', x, y, 19)
      b.place('brick-1x2', 'lego-72', 14, y, 19)
    } else {
      b.place('brick-2x8', level === 6 ? 'tan' : 'lego-72', 8, y, 19)
    }
  }
}
