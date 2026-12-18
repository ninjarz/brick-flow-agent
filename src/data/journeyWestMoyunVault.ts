import { ArchitectureBuilder, ARCH_BRICK_H as H, ARCH_PLATE_H as P } from '../lib/brickArchitecture'
import { mountMoyunWindCourt } from './journeyWestMoyunWindCourt'
import { getBrickBounds } from '../lib/planUtils'
import type { BuildPlan } from '../types/bricks'

// Re-dress only the nine rear wall pieces in a freshly built Long Road.
// Preserve IDs, step order, bounding box, the hearth and the lift-off cap.
function openPostern(plan: BuildPlan) {
  const group = plan.structures!.find(s => s.id === 'struct-moyun-cave')!
  const members = new Set(group.brickIds)
  const stones = plan.bricks.filter(part => {
    if (!members.has(part.id)) return false
    const box = getBrickBounds(part)!
    return box.minZ === -21 && box.maxZ === -19 && box.maxX > 22 && box.minY < 7.19
  })
  const b = new ArchitectureBuilder('postern')
  b.place('brick-2x2', 'black', 20, 0, -21)
  b.place('plate-2x2', 'gray', 22, 0, -21)
  b.place('plate-1x2', 'brown', 24, 0, -21, 1)
  for (let i = 0; i < 6; i++) b.place('brick-1x2', i === 3 ? 'trans-green' : 'black', 25, i * H, -21, 1)
  if (stones.length !== b.bricks.length) throw new Error('Moyun postern no longer matches rear wall')
  stones.forEach((part, i) => Object.assign(part, b.bricks[i], { id: part.id }))
}

export function extendMoyunVault(plan: BuildPlan, zh: boolean) {
  openPostern(plan)
  const b = new ArchitectureBuilder('xy-jade-vault')
  // A pinched gorge opens onto the bright floor of a collapsed lava tube.
  // Lanterns alternate with green seams; the south-facing seam marks home.
  b.plateFloor(22, 26, -40, -21, 0, (_, z) => z === -32 ? 'brown' : 'gray')
  for (const [z, height] of [[-40, 9], [-36, 5], [-32, 3], [-28, 8], [-24, 4]]) {
    for (let i = 0; i < height; i++) {
      b.place('brick-2x4', i === 3 ? 'gray' : i % 3 ? 'black' : 'gray', 26, H * i, z, 1)
    }
    b.place('slope-2x2x3', 'gray', 26, height * H, z, 1)
    b.place('slope-2x2', 'black', 26, height * H, z + 2, 2)
    if (height < 6) {
      b.place('brick-1x2', 'black', 25, P, z, 1)
      b.place('brick-round-1x1', z === -24 ? 'trans-green' : 'trans-orange', 25, P + H, z)
      b.place('round-1x1-plate', 'pearl-gold', 25, P + 2 * H, z)
    }
  }
  const passageBrickCount = b.bricks.length
  b.plateFloor(4, 26, -54, -42, 0, (x, z) => z === -50 && x < 22 ? 'brown' : 'gray')
  b.plateFloor(22, 26, -42, -40, 0, 'brown')

  // Broken basalt ribs. The west mouth is a second way out, not scenery.
  function rib(x: number, z: number, courses: number, vertical = false) {
    for (let i = 0; i < courses; i++) {
      const tone = i === 3 || (i + x + z) % 4 === 0 ? 'gray' : 'black'
      b.place('brick-2x4', tone, x, i * H, z, vertical ? 1 : 0)
    }
    b.place('slope-2x2x3', 'black', x, courses * H, z, vertical ? 3 : 1)
    b.place('slope-2x2', 'gray', x + (vertical ? 0 : 2), courses * H, z + (vertical ? 2 : 0), 2)
  }
  ;[6, 9, 14, 11, 7, 10].forEach((height, i) => rib(2 + i * 4, -56, height))
  ;[9, 5, 7, 4, 6].forEach((height, i) => rib(2 + i * 4, -42, height))
  ;[8, 12, 9, 6].forEach((height, i) => rib(26, -56 + i * 4, height, true))
  b.place('slope-2x2x3', 'gray', 2, 0, -54, 3)
  rib(2, -46, 5, true)

  // Paired colonnades frame two opposing stone canopies. A shaft of
  // daylight falls on the low bronze basin; paths pass on either side.
  for (const x of [8, 18]) {
    for (const z of [-54, -44]) {
      for (let i = 0; i < 7; i++) {
        b.place('brick-2x2', i === 4 ? 'brown' : i === 5 ? 'trans-cyan' : 'black', x, P + i * H, z)
      }
    }
    for (const dx of [-2, 0, 2]) {
      b.place('plate-2x10', 'gray', x + dx, 8.8, -53, 1, { tag: 'roof' })
    }
    for (const z of [-54, -44]) {
      b.place('brick-2x4', 'black', x - 1, 9.2, z, 0, { tag: 'roof' })
      b.place('slope-2x2', 'gray', x - 1, 10.4, z, 3, { tag: 'roof' })
      b.place('slope-2x2x3', 'gray', x + 1, 10.4, z, 1, { tag: 'roof' })
    }
  }
  b.place('plate-4x4', 'gray', 12, P, -50)
  b.place('plate-2x2', 'cyan', 13, 2 * P, -49)
  for (const x of [12, 15]) {
    b.place('brick-1x4', 'brown', x, 2 * P, -50, 1)
    for (const z of [-50, -47]) b.place('round-1x1-plate', 'pearl-gold', x, 2, z)
  }
  for (const z of [-50, -47]) b.place('brick-1x2', 'black', 13, 2 * P, z)
  b.place('brick-round-2x2-axle', 'trans-cyan', 13, 3 * P, -49)
  // The guest leaves a cup on the west ledge. From the opposite
  // gallery the amber beacon reads differently from the green entrance.
  for (const z of [-53, -51]) b.place('brick-1x1', 'brown', 4, P, z)
  b.place('plate-1x4', 'brown', 4, P + H, -54, 1)
  b.place('hogwarts-ldraw-2343', 'lego-297', 4, 2, -51)
  b.place('brick-round-1x1', 'trans-green', 4, 2, -53)
  b.place('round-1x1-plate', 'pearl-gold', 4, 3.2, -53)
  for (let i = 0; i < 3; i++) b.place('brick-2x2', 'black', 2, i * H, -52)
  b.place('brick-round-2x2-axle', 'trans-orange', 2, 3 * H, -52)
  b.place('slope-2x2', 'black', 2, 4 * H, -52, 3)
  const name = zh ? '摩云洞 · 玉髓天井' : 'Moyun Cave · Jade Skylight'
  const description = zh ? '沿火塘右侧的青灯进石廊，绕过玉池，从西侧石隙出山。' : 'Follow the green lamp by the hearth, circle the jade basin and leave through the western cleft.'
  const brickIds = b.bricks.map(part => part.id)
  plan.bricks.push(...b.bricks)
  // Give the open approach its own group so the editor's rectangular
  // actor cutaway cannot treat the full L-shaped approach as an interior.
  plan.structures!.push(
    { id: 'struct-xy-jade-passage', name: zh ? '摩云洞 · 玄岩石廊' : 'Moyun Cave · Basalt Passage', description, brickIds: brickIds.slice(0, passageBrickCount) },
    { id: 'struct-xy-jade-vault', name, description, brickIds: brickIds.slice(passageBrickCount), roofBrickIds: b.getRoofBrickIds() },
  )
  plan.steps.push({ id: 'step-xy-jade-vault', title: name, description, brickIds })
  mountMoyunWindCourt(plan, zh)
}
