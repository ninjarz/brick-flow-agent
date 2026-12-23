import { ARCH_BRICK_H as H, ARCH_PLATE_H, ArchitectureBuilder } from '../lib/brickArchitecture'
import type { BrickColor, BuildPlan } from '../types/bricks'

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

/** An enclosed rock garden beyond the throne dais, not a second entrance.
 * Reach it through the original front gate, then use either rear gallery. */
export function mountCuiyunRainCourt(plan: BuildPlan, zh: boolean) {
  const b = new ArchitectureBuilder('xy-cuiyun-rain-court')
  const P = ARCH_PLATE_H
  const stone = 'lego-28'
  const basalt = 'lego-72'
  const stair = (x: number) => {
    // Threshold is flush with the existing dais; four shallow drops reach
    // the new floor. Nothing occupies the original y=2.0 dais or front gate.
    for (const z of [47, 48, 49, 50, 51]) {
      const height = z < 49 ? 2 : (52 - z) * P + P
      const base = z < 49 ? 0 : P
      let y = base
      while (height - y > 1.55) { b.place('brick-1x4', basalt, x, y, z); y += H }
      while (y < height - .001) {
        b.place('plate-1x4', height - y < .45 ? stone : basalt, x, y, z)
        y += P
      }
    }
  }
  // The grey terrace continues under the stairs. Broad, unroofed paths
  // run either side of a sunken-looking stone catchment.
  b.plateFloor(2, 26, 49, 65, 0, (x, z) => x < 8 || x >= 20 || z >= 61 ? stone : 'gray')
  stair(6)
  stair(18)

  // Continuous 8.4-stud shell blocks any approach from behind the mountain.
  // Broad ribs and unequal heights, not alternating contrasting stripes.
  for (let n = 0; n <= 6; n++) {
    // The long and short wall moulds do not share the same warm/basalt
    // slots. Pick their explicit equivalents instead of falling back to red.
    const shellColor = (length: number, warmFace: boolean): BrickColor => {
      if (warmFace) return length === 8 ? 'tan' : stone
      if (n < 2) return length === 8 ? basalt : 'black'
      return 'gray'
    }
    for (const x of [0, 26]) {
      const runs = n % 2 ? [4, 8, 4] : [8, 8]
      let z = 49
      for (const length of runs) {
        const mould = length === 8 ? 'brick-2x8' : 'brick-2x4'
        b.place(mould, shellColor(length, n >= 4 && z >= 57 && x === 0), x, n * H, z, 1)
        z += length
      }
    }
    const runs = n % 2 ? [4, 8, 8, 8] : [8, 8, 8, 4]
    let x = 0
    for (const length of runs) {
      const mould = length === 8 ? 'brick-2x8' : 'brick-2x4'
      b.place(mould, shellColor(length, n >= 4 && x <= 8), x, n * H, 65)
      x += length
    }
  }
  // Outside shoulders lean away from the yard so the interior remains
  // open to the sky. Sparse rock facets cast a softer edge at the ridge.
  for (const [x, z, n] of [[2, 67, 4], [6, 67, 6], [10, 67, 5], [18, 67, 3], [22, 67, 5], [24, 67, 4]]) {
    for (let layer = 0; layer < n; layer++) b.place('brick-2x2', layer < 2 ? 'gray' : stone, x, layer * H, z)
    b.place(n > 4 ? 'slope-2x2x3' : 'slope-2x2', x === 6 || x === 22 ? 'green' : 'gray', x, n * H, z, 2)
  }
  for (const [x, n] of [[2, 1], [4, 2], [6, 3], [8, 1], [18, 1], [20, 2], [22, 1]]) {
    for (let level = 0; level < n; level++) b.place('brick-2x2', level > 1 ? 'gray' : stone, x, 8.4 + level * H, 65)
    b.place('slope-2x2', x < 12 ? 'gray' : 'green', x, 8.4 + n * H, 65, 2)
  }

  // Dark carved trough and a low reveal edge. Don't read as a vivid
  // reflecting pool: a little blue in two channels is enough to cue water.
  b.plateFloor(9, 19, 55, 60, P, 'black')
  for (const x of [9, 13, 17]) {
    b.place('plate-1x4', stone, x, P, 54)
    b.place('plate-1x4', stone, x, P, 60)
  }
  b.place('plate-2x4', 'blue', 11, 2 * P, 56)
  b.place('plate-1x4', 'blue', 14, 2 * P, 58)
  for (const x of [4, 21]) {
    b.place('brick-1x4', basalt, x, P, 64)
    b.place('plate-1x4', 'brown', x, P + H, 64)
  }
  for (const x of [3, 24]) {
    b.place('brick-1x1', stone, x, P, 55)
    b.place('brick-round-1x1', 'yellow', x, P + H, 55)
    b.place('cone-1x1-stop', 'black', x, P + 2 * H, 55)
  }

  // Translate the rear buttresses and the original benches intact. The
  // extension is usable walking space reached on either side of the basin.
  for (const p of b.bricks) if (p.pose.zStud >= 65 || (p.pose.zStud === 64 && p.pose.yStud >= P)) p.pose.zStud += 12
  const ext = new ArchitectureBuilder('xy-rain-expanded')
  ext.plateFloor(2, 26, 65, 77, 0, (x) => x < 8 || x >= 20 ? stone : 'gray')
  for (const x of [0, 26]) for (let i = 0; i < 7; i++) {
    ext.place('brick-2x8', i === 0 ? basalt : 'gray', x, i * H, 65, 1)
    ext.place('brick-2x4', i === 0 ? 'black' : 'gray', x, i * H, 73, 1)
  }
  // Rock steps uphill behind the enclosed rear wall, never across the route.
  for (const [x, n, extra] of [[6, 6, 9], [10, 5, 4], [22, 5, 6]]) {
    const crown = b.bricks.find(p => p.pose.xStud === x && p.pose.zStud === 79 && Math.abs(p.pose.yStud - n * H) < .001)
    if (crown) crown.pose.yStud += extra * H
    for (let i = 0; i < extra; i++) ext.place('brick-2x2', i % 3 === 0 ? stone : 'gray', x, (n + i) * H, 79)
  }
  // A low weathered island beyond the old catchment splits the view,
  // while leaving the broad side walks open. Set the tallest moss tooth
  // off-centre; its shadow and two flat shelves give depth to the rear wall.
  for (const [x,z,n,facing] of [
    [10,65,1,3], [12,65,3,2], [12,67,4,1], [14,67,2,1],
    [13,69,3,0], [15,69,1,2],
    [2,63,3,1], [2,65,5,1], [2,67,4,2], [24,69,3,3], [24,71,4,3], [24,73,2,0],
  ] as const) {
    for (let i = 0; i < n; i++) ext.place('brick-2x2', i === 0 ? 'black' : (i + z) % 3 ? 'gray' : stone, x, P + i * H, z)
    ext.place(n > 3 ? 'slope-2x2x3' : 'slope-2x2',
      n === 3 ? 'green' : 'gray', x, P + n * H, z, facing)
  }
  // Downstream a flat reed shelf connects the two stones instead of
  // making the basin look like a row of isolated miniature towers.
  ext.place('plate-2x4', 'gray', 14, P, 65)
  ext.place('slope-2x2', 'green', 14, 2 * P, 65, 0)
  ext.place('slope-2x2', 'gray', 16, 2 * P, 65, 1)
  b.bricks.push(...ext.bricks)
  const id = 'struct-xy-cuiyun-rain-court'
  const name = zh ? '翠云山 · 承露庭' : 'Cuiyun Mountain · Rain Court'
  const description = zh ? '从洞中高台两侧穿过石穴，沿两条石道绕过接雨的岩槽。崖壁抱住一方天光，后山不另开门。'
    : 'Two stone openings beside the cave dais lead to a sky-lit rock garden. Walk either side of the rain basin; the mountain has no rear entrance.'
  const brickIds = b.bricks.map(brick => brick.id)
  plan.bricks.push(...b.bricks)
  plan.structures!.push({ id, name, description, brickIds })
  plan.steps.push({ id: 'step-' + id, title: name, description, brickIds })
}
